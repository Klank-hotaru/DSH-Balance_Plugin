/** Host half of the plugin; the Client module owns the settings page entry. */
import { resolveOfficialCredential } from './host/deepseek-credential.js';

/**
 * Create the Host service that exposes sanitized official API-key status.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @returns {{ credentialStatus: (signal?: AbortSignal) => Promise<string> }} Host service.
 */
export function createBalanceUsageService(ctx) {
  return {
    async credentialStatus(signal) {
      const { status } = await resolveOfficialCredential(ctx, signal);
      return status;
    },
  };
}

/**
 * Register the Host service; credential values stay inside the Host.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 */
export function apply(ctx) {
  ctx.provide('balanceUsage', createBalanceUsageService(ctx));
}
