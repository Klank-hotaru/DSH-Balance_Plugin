/**
 * Host-only workspace usage: membership and order come from the DSH workspace
 * registry. Token totals read the DSH tokenUsage projection; fork children
 * fold only their own events so inherited history is not counted twice.
 */

/** Authenticated Web route the settings page calls for workspace data. */
export const WORKSPACES_ROUTE = '/api/dsh-balance-usage/workspaces';

const TOKEN_USAGE_KEY = 'tokenUsage';
const SESSION_NOT_FOUND = 'SESSION_QUERY_SESSION_NOT_FOUND';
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
function emptyUsage() {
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
function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Validate the tokenUsage projection view.
 * @param {unknown} value - projected view value.
 * @returns {object} normalized four-bucket usage.
 */
function normalizeProjectedUsage(value) {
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
 * Replace one attempt's previous buckets in a running total.
 * @param {object} totals - current totals.
 * @param {object | undefined} previous - replaced buckets, when any.
 * @param {object} next - new buckets for this attempt.
 * @returns {object} updated totals.
 */
function addReplacing(totals, previous, next) {
  const result = {};
  for (const key of BUCKET_KEYS) {
    const value = totals[key] - (previous?.[key] ?? 0) + next[key];
    if (!isCount(value)) throw new Error('token usage fold became invalid');
    result[key] = value;
  }
  return result;
}

/**
 * Fold only a session's own events with DSH's tokenUsage replacement rules.
 * @param {unknown} events - session events in ascending sequence order.
 * @param {number} inheritedEventCount - inherited prefix length to exclude.
 * @returns {object} four-bucket usage for the session's own calls.
 */
function foldOwnTokenUsage(events, inheritedEventCount) {
  if (!Array.isArray(events) || !isCount(inheritedEventCount)) {
    throw new Error('invalid session event history');
  }
  let totals = emptyUsage();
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
      ? last.buckets
      : undefined;
    const finished = event.type === 'assistant/attempt'
      && lastAssistantStreamChunk(event.data?.stream, 'finish') !== undefined;
    const nextLast = finished ? null : { turn, step, buckets };
    if (previous !== undefined && bucketsEqual(previous, buckets)) {
      last = nextLast;
      continue;
    }
    totals = addReplacing(totals, previous, buckets);
    last = nextLast;
  }
  return totals;
}

/**
 * Sum the four disjoint provider-reported usage buckets exactly.
 * @param {object} usage - normalized usage buckets.
 * @returns {number} safe integer total.
 */
function tokenTotal(usage) {
  let total = 0;
  for (const key of BUCKET_KEYS) {
    total += usage[key];
    if (!Number.isSafeInteger(total)) throw new Error('token total exceeds safe range');
  }
  return total;
}

/**
 * Whether an error carries the given stable code.
 * @param {unknown} error - thrown value.
 * @param {string} code - expected error code.
 * @returns {boolean} true when the code matches.
 */
function hasCode(error, code) {
  return error !== null && typeof error === 'object' && error.code === code;
}

/**
 * Read one session's own token total without making it live.
 * @param {object} query - DSH sessionQuery service.
 * @param {string} sessionId - workspace member session id.
 * @param {AbortSignal | undefined} signal - optional cancellation.
 * @param {object | undefined} projections - DSH sessionProjections service.
 * @returns {Promise<object | undefined>} usage buckets, or undefined when the
 * session no longer exists.
 */
async function readSessionTokens(query, sessionId, signal, projections) {
  let observation;
  try {
    const options = signal === undefined
      ? { projectionMode: 'none' }
      : { projectionMode: 'none', signal };
    observation = await query.observeSession(sessionId, options);
  } catch (error) {
    if (hasCode(error, SESSION_NOT_FOUND)) return undefined;
    throw error;
  }
  try {
    const seeded = observation.header?.isSeeded === true;
    if (!seeded && projections !== undefined) {
      const snapshot = projections.getProjections(observation.data, [TOKEN_USAGE_KEY]);
      const meta = snapshot?.meta?.[TOKEN_USAGE_KEY];
      if (snapshot?.error !== undefined || meta?.error === true) {
        throw new Error('token usage projection failed');
      }
      const projected = snapshot?.values?.[TOKEN_USAGE_KEY];
      if (meta?.registered === true && projected !== undefined) {
        return normalizeProjectedUsage(projected);
      }
    }
    // DSH's tokenUsage view covers the complete log, including a fork's
    // inherited prefix, so seeded sessions always fold only their own events.
    return foldOwnTokenUsage(observation.events, observation.inheritedEventCount);
  } finally {
    observation[Symbol.dispose]();
  }
}

/**
 * List every DSH workspace in registry order with its cumulative own tokens.
 * Membership is exactly `workspace.sessionIds`: archived and hidden members
 * stay counted, while unassigned sessions and removed workspaces never enter
 * the result. Deleted members reported as missing by sessionQuery are skipped.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {AbortSignal} [signal] - optional cancellation.
 * @returns {Promise<object>} workspace rows or an explicit unavailable status.
 */
export async function listWorkspaceUsage(ctx, signal) {
  const registry = ctx.get('workspaceRegistry');
  const query = ctx.get('sessionQuery');
  if (registry === undefined || query === undefined) {
    return { status: 'unavailable' };
  }
  const projections = ctx.get('sessionProjections');
  const workspaces = registry.list();
  const rows = [];
  for (const workspace of workspaces) {
    signal?.throwIfAborted();
    let mainDirectory = '';
    let tokens = null;
    try {
      mainDirectory = registry.environments.mainDirectory(workspace.defaultEnvironmentId);
      let total = 0;
      for (const sessionId of workspace.sessionIds) {
        signal?.throwIfAborted();
        const usage = await readSessionTokens(query, sessionId, signal, projections);
        if (usage === undefined) continue;
        const next = total + tokenTotal(usage);
        if (!Number.isSafeInteger(next)) {
          throw new Error('workspace total exceeds safe range');
        }
        total = next;
      }
      tokens = total;
    } catch (error) {
      if (signal?.aborted === true) throw error;
      tokens = null;
    }
    rows.push({
      id: workspace.id,
      title: workspace.title,
      mainDirectory,
      tokens,
    });
  }
  return {
    status: 'ok',
    workspaces: rows,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Answer one JSON response without caching workspace data.
 * @param {import('node:http').ServerResponse} res - response owner.
 * @param {number} statusCode - HTTP status.
 * @param {object} value - JSON payload.
 */
function sendJson(res, statusCode, value) {
  res.statusCode = statusCode;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(value));
}

/**
 * Create the authenticated Web route handler for workspace usage.
 * @param {{ listWorkspaces: (signal?: AbortSignal) => Promise<object> }} service - Host service.
 * @returns {Function} route handler receiving the HTTP request and response.
 */
export function createWorkspacesRouteHandler(service) {
  return async (req, res) => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET');
      sendJson(res, 405, { status: 'method-not-allowed' });
      return;
    }
    let result;
    try {
      result = await service.listWorkspaces();
    } catch {
      sendJson(res, 500, { status: 'unavailable' });
      return;
    }
    sendJson(res, 200, result);
  };
}
