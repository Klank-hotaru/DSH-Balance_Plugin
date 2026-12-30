/**
 * Host-only official DeepSeek balance lookup.
 * The API key never reaches the client: this module resolves it through DSH and
 * returns only a sanitized balance snapshot or an explicit status.
 */
import {
  BALANCE_URL,
  CREDENTIAL_STATUS,
  resolveOfficialCredential,
} from './deepseek-credential.js';

/** Deadline for one official balance request. */
export const BALANCE_TIMEOUT_MS = 10_000;

/** Authenticated Web route the settings page calls for balance data. */
export const BALANCE_ROUTE = '/api/dsh-balance-usage/balance';

/** Result states produced by the balance lookup. */
export const BALANCE_STATUS = Object.freeze({
  OK: 'ok',
  NETWORK_ERROR: 'network-error',
  SERVER_ERROR: 'server-error',
  INVALID_RESPONSE: 'invalid-response',
});

const MONEY_PATTERN = /^-?\d+(?:\.\d+)?$/u;
const CURRENCY_PATTERN = /^[A-Za-z]{3}$/u;

/**
 * Whether a value is an exact decimal amount string returned by the API.
 * @param {unknown} value - candidate amount.
 * @returns {boolean} true when the value can be displayed without float conversion.
 */
function isMoneyString(value) {
  return typeof value === 'string' && MONEY_PATTERN.test(value);
}

/**
 * Validate and normalize one currency entry, preserving returned precision.
 * @param {unknown} value - raw `balance_infos` entry.
 * @returns {object | undefined} normalized currency entry, or undefined when malformed.
 */
function normalizeBalanceInfo(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const {
    currency,
    total_balance: total,
    granted_balance: granted,
    topped_up_balance: toppedUp,
  } = value;
  if (typeof currency !== 'string' || !CURRENCY_PATTERN.test(currency)) return undefined;
  if (!isMoneyString(total) || !isMoneyString(granted) || !isMoneyString(toppedUp)) {
    return undefined;
  }
  return {
    currency: currency.toUpperCase(),
    totalBalance: total,
    grantedBalance: granted,
    toppedUpBalance: toppedUp,
  };
}

/**
 * Validate the official balance response and detach the fields the UI needs.
 * @param {unknown} payload - parsed JSON response.
 * @returns {{ isAvailable: boolean, balances: object[] } | undefined} normalized data.
 */
export function normalizeBalanceResponse(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
  const { is_available: isAvailable, balance_infos: balanceInfos } = payload;
  if (typeof isAvailable !== 'boolean' || !Array.isArray(balanceInfos)) return undefined;
  const balances = [];
  for (const info of balanceInfos) {
    const normalized = normalizeBalanceInfo(info);
    if (normalized === undefined) return undefined;
    balances.push(normalized);
  }
  return { isAvailable, balances };
}

/**
 * Fetch the official balance using the existing DSH-managed API key.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {AbortSignal} [signal] - optional cancellation for the lookup.
 * @returns {Promise<object>} sanitized balance result or an explicit failure status.
 */
export async function fetchOfficialBalance(ctx, signal) {
  let credential;
  try {
    credential = await resolveOfficialCredential(ctx, signal);
  } catch {
    return { status: CREDENTIAL_STATUS.UNAVAILABLE };
  }
  if (credential.status !== CREDENTIAL_STATUS.CONFIGURED) {
    return { status: credential.status };
  }

  const timeout = AbortSignal.timeout(BALANCE_TIMEOUT_MS);
  const requestSignal = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
  let response;
  try {
    response = await fetch(BALANCE_URL, {
      method: 'GET',
      headers: {
        ...credential.authorization.headers,
        accept: 'application/json',
      },
      redirect: 'error',
      signal: requestSignal,
    });
  } catch {
    return { status: BALANCE_STATUS.NETWORK_ERROR };
  }

  if (response.status === 401 || response.status === 403) {
    return { status: CREDENTIAL_STATUS.INVALID };
  }
  if (!response.ok) {
    return { status: BALANCE_STATUS.SERVER_ERROR };
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return {
      status: requestSignal.aborted
        ? BALANCE_STATUS.NETWORK_ERROR
        : BALANCE_STATUS.INVALID_RESPONSE,
    };
  }
  const normalized = normalizeBalanceResponse(payload);
  if (normalized === undefined) {
    return { status: BALANCE_STATUS.INVALID_RESPONSE };
  }
  return {
    status: BALANCE_STATUS.OK,
    isAvailable: normalized.isAvailable,
    balances: normalized.balances,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Answer one JSON response without caching sensitive balance data.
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
 * Create the authenticated Web route handler for the balance endpoint.
 * @param {{ getBalance: (signal?: AbortSignal) => Promise<object> }} service - Host service.
 * @returns {Function} route handler receiving the HTTP request and response.
 */
export function createBalanceRouteHandler(service) {
  return async (req, res) => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET');
      sendJson(res, 405, { status: 'method-not-allowed' });
      return;
    }
    let result;
    try {
      result = await service.getBalance();
    } catch {
      sendJson(res, 500, { status: CREDENTIAL_STATUS.UNAVAILABLE });
      return;
    }
    sendJson(res, 200, result);
  };
}
