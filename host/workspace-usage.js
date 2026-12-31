/**
 * Host-only workspace usage: membership and order come from the DSH workspace
 * registry. Token totals read the DSH tokenUsage projection; fork children
 * fold only their own events so inherited history is not counted twice.
 */

import {
  foldOwnTokenUsage,
  normalizeProjectedUsage,
  tokenTotal,
} from './token-usage.js';

/** Authenticated Web route the settings page calls for workspace data. */
export const WORKSPACES_ROUTE = '/api/dsh-balance-usage/workspaces';

const TOKEN_USAGE_KEY = 'tokenUsage';
const SESSION_NOT_FOUND = 'SESSION_QUERY_SESSION_NOT_FOUND';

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
