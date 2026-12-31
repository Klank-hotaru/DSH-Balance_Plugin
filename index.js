/** Host half of the plugin; the Client module owns the settings page entry. */
import {
  ACTIVITY_ROUTE,
  createActivityRouteHandler,
  listActivityUsage,
} from './host/activity-usage.js';
import {
  BALANCE_ROUTE,
  createBalanceRouteHandler,
  fetchOfficialBalance,
} from './host/deepseek-balance.js';
import { resolveOfficialCredential } from './host/deepseek-credential.js';
import {
  WORKSPACES_ROUTE,
  createWorkspacesRouteHandler,
  listWorkspaceUsage,
} from './host/workspace-usage.js';

/**
 * Create the Host service behind the settings page.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @returns {{
 *   credentialStatus: (signal?: AbortSignal) => Promise<string>,
 *   getBalance: (signal?: AbortSignal) => Promise<object>,
 *   listWorkspaces: (signal?: AbortSignal) => Promise<object>,
 *   getActivity: (timeZone: string, signal?: AbortSignal) => Promise<object>,
 * }} Host service.
 */
export function createBalanceUsageService(ctx) {
  return {
    async credentialStatus(signal) {
      const { status } = await resolveOfficialCredential(ctx, signal);
      return status;
    },
    async getBalance(signal) {
      return fetchOfficialBalance(ctx, signal);
    },
    async listWorkspaces(signal) {
      return listWorkspaceUsage(ctx, signal);
    },
    async getActivity(timeZone, signal) {
      return listActivityUsage(ctx, timeZone, signal);
    },
  };
}

/**
 * Register the Host service; credential values stay inside the Host.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 */
export function apply(ctx) {
  const service = createBalanceUsageService(ctx);
  ctx.provide('balanceUsage', service);
  ctx.inject(['webServer'], (webCtx) => {
    const webServer = webCtx.get('webServer');
    if (webServer === undefined) return;
    webCtx.effect(
      () => webServer.register({
        kind: 'exact',
        path: BALANCE_ROUTE,
        auth: 'required',
        handler: createBalanceRouteHandler(service),
      }),
      'balance-usage: balance route',
    );
    webCtx.effect(
      () => webServer.register({
        kind: 'exact',
        path: WORKSPACES_ROUTE,
        auth: 'required',
        handler: createWorkspacesRouteHandler(service),
      }),
      'balance-usage: workspaces route',
    );
    webCtx.effect(
      () => webServer.register({
        kind: 'exact',
        path: ACTIVITY_ROUTE,
        auth: 'required',
        handler: createActivityRouteHandler(service),
      }),
      'balance-usage: activity route',
    );
  });
}
