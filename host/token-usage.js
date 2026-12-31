/**
 * Shared Token usage rules: DSH reports provider usage on assistant events,
 * attempts may replace earlier samples, and Fork children inherit a prefix
 * that must not be counted a second time.
 */

const BUCKET_KEYS = Object.freeze([
  'uncachedInputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
]);

/**
 * Create an empty four-bucket token usage value.
 * @returns {object} zeroed usage buckets.
 */
export function emptyUsage() {
  return {
    uncachedInputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
}

/**
 * Whether a value is a non-negative safe integer token count.
 * @param {unknown} value - candidate count.
 * @returns {boolean} true when usable as an exact count.
 */
export function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Validate the tokenUsage projection view.
 * @param {unknown} value - projected view value.
 * @returns {object} normalized four-bucket usage.
 */
export function normalizeProjectedUsage(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('invalid token usage projection');
  }
  const usage = {
    uncachedInputTokens: value.uncachedInputTokens,
    outputTokens: value.outputTokens,
    cacheReadTokens: value.cacheReadTokens,
    cacheWriteTokens: value.cacheWriteTokens,
  };
  for (const key of BUCKET_KEYS) {
    if (!isCount(usage[key])) throw new Error('invalid token usage projection');
  }
  return usage;
}

/**
 * Convert provider-reported usage to the projection's disjoint buckets.
 * @param {unknown} usage - provider TokenUsage value.
 * @returns {object} four-bucket usage.
 */
function bucketsFromProviderUsage(usage) {
  if (usage === null || typeof usage !== 'object' || Array.isArray(usage)) {
    throw new Error('invalid token usage sample');
  }
  const cacheReadTokens = usage.cacheReadTokens ?? 0;
  const cacheWriteTokens = usage.cacheWriteTokens ?? 0;
  if (!isCount(usage.inputTokens)
    || !isCount(usage.outputTokens)
    || !isCount(cacheReadTokens)
    || !isCount(cacheWriteTokens)) {
    throw new Error('invalid token usage sample');
  }
  return {
    uncachedInputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
  };
}

/**
 * Find the last raw stream chunk of one type, mirroring DSH's usage fold.
 * @param {unknown} stream - compact assistant stream records.
 * @param {string} type - raw chunk type.
 * @returns {object | undefined} matching chunk, when present.
 */
function lastAssistantStreamChunk(stream, type) {
  if (!Array.isArray(stream)) return undefined;
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index];
    if (record?.type === 'chunk' && record.chunk?.type === type) return record.chunk;
  }
  return undefined;
}

/**
 * The provider usage one assistant settlement reports, when present.
 * @param {object} event - session event.
 * @returns {unknown} provider TokenUsage value, or undefined.
 */
function usageSample(event) {
  if (event.type === 'assistant/message' && event.data?.usage !== undefined) {
    return event.data.usage;
  }
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') {
    return undefined;
  }
  return lastAssistantStreamChunk(event.data?.stream, 'usage')?.usage;
}

/**
 * Whether two bucket values hold the same counts.
 * @param {object} left - first buckets.
 * @param {object} right - second buckets.
 * @returns {boolean} true when equal.
 */
function bucketsEqual(left, right) {
  return BUCKET_KEYS.every((key) => left[key] === right[key]);
}

/**
 * Collect the final own-usage charges for a session.
 *
 * Each charge keeps the time of the event that produced its current bucket
 * values. A later sample for the same attempt replaces both the buckets and
 * the charge time, so retries that settle on another day return the usage to
 * that later day. Inherited Fork history is excluded before folding.
 * @param {unknown} events - session events in ascending sequence order.
 * @param {number} inheritedEventCount - inherited prefix length to exclude.
 * @returns {Array<{ time: number, usage: object }>} final charges.
 */
export function collectOwnTokenUsageCharges(events, inheritedEventCount) {
  if (!Array.isArray(events) || !isCount(inheritedEventCount)) {
    throw new Error('invalid session event history');
  }
  const charges = [];
  let last = null;
  for (const event of events) {
    if (typeof event?.seq === 'number' && event.seq < inheritedEventCount) continue;
    if (event?.type === 'llm/retry-started') {
      const sameAttempt = last !== null
        && last.turn === event.data?.turn
        && last.step === event.data?.step;
      if (sameAttempt) last = null;
      continue;
    }
    if (event?.type !== 'assistant/message' && event?.type !== 'assistant/attempt') continue;
    const sample = usageSample(event);
    if (sample === undefined) continue;
    const turn = event.data?.turn;
    const step = event.data?.step;
    if (!Number.isSafeInteger(turn) || !Number.isSafeInteger(step)) {
      throw new Error('invalid token usage event');
    }
    const buckets = bucketsFromProviderUsage(sample);
    const previous = last !== null && last.turn === turn && last.step === step
      ? charges[last.chargeIndex]
      : undefined;
    const finished = event.type === 'assistant/attempt'
      && lastAssistantStreamChunk(event.data?.stream, 'finish') !== undefined;
    if (previous !== undefined && bucketsEqual(previous.usage, buckets)) {
      last = finished ? null : last;
      continue;
    }
    let chargeIndex;
    if (previous !== undefined) {
      previous.usage = buckets;
      previous.time = event.time;
      chargeIndex = last.chargeIndex;
    } else {
      charges.push({ time: event.time, usage: buckets });
      chargeIndex = charges.length - 1;
    }
    last = finished ? null : { turn, step, chargeIndex };
  }
  return charges;
}

/**
 * Fold only a session's own events with DSH's tokenUsage replacement rules.
 * @param {unknown} events - session events in ascending sequence order.
 * @param {number} inheritedEventCount - inherited prefix length to exclude.
 * @returns {object} four-bucket usage for the session's own calls.
 */
export function foldOwnTokenUsage(events, inheritedEventCount) {
  const totals = emptyUsage();
  for (const charge of collectOwnTokenUsageCharges(events, inheritedEventCount)) {
    for (const key of BUCKET_KEYS) {
      const value = totals[key] + charge.usage[key];
      if (!isCount(value)) throw new Error('token usage fold became invalid');
      totals[key] = value;
    }
  }
  return totals;
}

/**
 * Sum the four disjoint provider-reported usage buckets exactly.
 * @param {object} usage - normalized usage buckets.
 * @returns {number} safe integer total.
 */
export function tokenTotal(usage) {
  let total = 0;
  for (const key of BUCKET_KEYS) {
    total += usage[key];
    if (!Number.isSafeInteger(total)) throw new Error('token total exceeds safe range');
  }
  return total;
}
