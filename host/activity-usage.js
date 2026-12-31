/**
 * On-demand Token activity: read every current logical session, fold each
 * session's own provider-reported usage, and group final charges by the
 * calendar day in the requesting browser's time zone.
 */

import {
  collectOwnTokenUsageCharges,
  tokenTotal,
} from './token-usage.js';

/** Authenticated Web route the settings page calls for daily activity. */
export const ACTIVITY_ROUTE = '/api/dsh-balance-usage/activity';

const SESSION_NOT_FOUND = 'SESSION_QUERY_SESSION_NOT_FOUND';
const MAX_DATE_TIME = 8_640_000_000_000_000;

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
 * Validate an IANA time zone name accepted by the runtime's Intl formatter.
 * @param {unknown} timeZone - candidate time zone.
 * @returns {boolean} true when usable.
 */
export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string'
    || timeZone === ''
    || timeZone.length > 100
    || timeZone.startsWith('+')
    || timeZone.startsWith('-')) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Create a Gregorian YYYY-MM-DD formatter for one IANA time zone.
 * @param {string} timeZone - validated IANA time zone name.
 * @returns {Intl.DateTimeFormat} date-key formatter.
 */
function createDayFormatter(timeZone) {
  if (!isValidTimeZone(timeZone)) throw new RangeError('invalid time zone');
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

/**
 * Format an event timestamp as a local calendar date in the requested zone.
 * @param {Intl.DateTimeFormat} formatter - date-key formatter.
 * @param {number} time - epoch milliseconds from the session event.
 * @returns {string} YYYY-MM-DD date key.
 */
function dayKey(formatter, time) {
  if (!Number.isFinite(time) || time < 0 || time > MAX_DATE_TIME) {
    throw new Error('invalid token usage time');
  }
  const parts = formatter.formatToParts(new Date(time));
  const values = {};
  for (const part of parts) {
    if (part.type === 'year' || part.type === 'month' || part.type === 'day') {
      values[part.type] = part.value;
    }
  }
  if (typeof values.year !== 'string' || !/^\d{4}$/u.test(values.year)) {
    throw new Error('token usage time is out of supported range');
  }
  return `${values.year}-${values.month}-${values.day}`;
}

/**
 * List all current logical sessions and aggregate their own daily tokens.
 * Deleted sessions reported as missing after listing are skipped.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {string} timeZone - browser IANA time zone.
 * @param {AbortSignal} [signal] - optional cancellation.
 * @returns {Promise<object>} daily totals or an explicit unavailable status.
 */
export async function listActivityUsage(ctx, timeZone, signal) {
  const query = ctx.get('sessionQuery');
  if (query === undefined) return { status: 'unavailable' };
  const formatter = createDayFormatter(timeZone);
  const records = await query.listSessions(signal);
  const daily = new Map();
  for (const record of records) {
    signal?.throwIfAborted();
    const sessionId = record?.header?.id;
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new Error('invalid session record');
    }
    let observation;
    try {
      const options = signal === undefined
        ? { projectionMode: 'none' }
        : { projectionMode: 'none', signal };
      observation = await query.observeSession(sessionId, options);
    } catch (error) {
      if (hasCode(error, SESSION_NOT_FOUND)) continue;
      throw error;
    }
    try {
      const charges = collectOwnTokenUsageCharges(
        observation.events,
        observation.inheritedEventCount,
      );
      for (const charge of charges) {
        const tokens = tokenTotal(charge.usage);
        if (tokens === 0) continue;
        const date = dayKey(formatter, charge.time);
        const next = (daily.get(date) ?? 0) + tokens;
        if (!Number.isSafeInteger(next)) {
          throw new Error('activity total exceeds safe range');
        }
        daily.set(date, next);
      }
    } finally {
      observation[Symbol.dispose]();
    }
  }
  const days = [...daily.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([date, tokens]) => ({ date, tokens }));
  return {
    status: 'ok',
    timeZone,
    days,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Answer one JSON response without caching activity data.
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
 * Create the authenticated Web route handler for daily Token activity.
 * @param {{ getActivity: (timeZone: string, signal?: AbortSignal) => Promise<object> }} service
 * Host service.
 * @returns {Function} route handler receiving the HTTP request and response.
 */
export function createActivityRouteHandler(service) {
  return async (req, res) => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET');
      sendJson(res, 405, { status: 'method-not-allowed' });
      return;
    }
    let timeZone;
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      timeZone = url.searchParams.get('tz');
    } catch {
      timeZone = null;
    }
    if (!isValidTimeZone(timeZone)) {
      sendJson(res, 400, { status: 'invalid-request' });
      return;
    }
    let result;
    try {
      result = await service.getActivity(timeZone);
    } catch {
      sendJson(res, 500, { status: 'unavailable' });
      return;
    }
    sendJson(res, 200, result);
  };
}
