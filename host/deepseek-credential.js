/**
 * Host-only resolution of the official DeepSeek API key used for balance lookups.
 * DSH owns the credential store, environment fallback, and key validation; this
 * module only requests an API-key authorization bound to the official deployment.
 */

/** Official balance endpoint; the absolute URL keeps the key bound to this origin. */
export const BALANCE_URL = 'https://api.deepseek.com/user/balance';

/** Consumer name prefixed to DSH credential diagnostics; the key is never included. */
export const CONSUMER = 'dsh-balance-usage';

/** Credential resolution states safe to share with Host callers. */
export const CREDENTIAL_STATUS = Object.freeze({
  CONFIGURED: 'configured',
  MISSING: 'missing',
  INVALID: 'invalid',
  UNAVAILABLE: 'unavailable',
});

const INVALID_CREDENTIAL_CODE = 'INVALID_CREDENTIAL';
const UNRESOLVED_CONNECTION_CODE = 'UNRESOLVED_CONNECTION';

/**
 * Whether a failure is a DeepSeekAuthError with the given code.
 * @param {unknown} error - failure raised by DSH.
 * @param {string} code - expected DeepSeekAuthError code.
 * @returns {boolean} true when the code matches.
 */
function hasAuthCode(error, code) {
  return error !== null && typeof error === 'object' && error.code === code;
}

/**
 * Resolve the existing DSH-managed official DeepSeek API key for the balance endpoint.
 * Only API-key billing is requested, so the account sign-in can never satisfy this
 * lookup. DSH reads the configured official route reference from the credentials
 * store, launch environment, or fallback `DEEPSEEK_API_KEY`, and validates the key.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {AbortSignal} [signal] - cancellation for the credential lookup.
 * @returns {Promise<object>} Host-only status; `configured` carries authorization
 * headers containing the secret, which must never cross to a client or enter a log.
 */
export async function resolveOfficialCredential(ctx, signal) {
  const deepseekAuth = ctx.get('deepseekAuth');
  if (deepseekAuth === undefined) return { status: CREDENTIAL_STATUS.UNAVAILABLE };

  try {
    const authorization = await deepseekAuth.authorize({
      consumer: CONSUMER,
      accepts: ['api-key'],
      billing: 'api-key',
      destination: { url: BALANCE_URL },
      apiKeyHeaders: ['authorization'],
    }, signal);
    if (authorization === undefined) return { status: CREDENTIAL_STATUS.MISSING };
    if (authorization.kind !== 'api-key' || authorization.endpoint !== BALANCE_URL) {
      return { status: CREDENTIAL_STATUS.UNAVAILABLE };
    }
    return { status: CREDENTIAL_STATUS.CONFIGURED, authorization };
  } catch (error) {
    if (hasAuthCode(error, INVALID_CREDENTIAL_CODE)) {
      return { status: CREDENTIAL_STATUS.INVALID };
    }
    if (hasAuthCode(error, UNRESOLVED_CONNECTION_CODE)) {
      return { status: CREDENTIAL_STATUS.UNAVAILABLE };
    }
    throw error;
  }
}
