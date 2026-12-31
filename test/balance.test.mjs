import assert from 'node:assert/strict';
import test from 'node:test';

import { apply } from '../index.js';
import { ACTIVITY_ROUTE } from '../host/activity-usage.js';
import {
  BALANCE_ROUTE,
  BALANCE_STATUS,
  createBalanceRouteHandler,
  fetchOfficialBalance,
  normalizeBalanceResponse,
} from '../host/deepseek-balance.js';
import { CREDENTIAL_STATUS } from '../host/deepseek-credential.js';
import { WORKSPACES_ROUTE } from '../host/workspace-usage.js';

const SECRET = 'sk-test-secret-must-not-leak';
const BALANCE_ENDPOINT = 'https://api.deepseek.com/user/balance';

function createContext(authorize) {
  return {
    get(name) {
      if (name === 'deepseekAuth') return { authorize };
      return undefined;
    },
  };
}

function configuredContext() {
  return createContext(async () => ({
    kind: 'api-key',
    endpoint: BALANCE_ENDPOINT,
    headers: { authorization: `Bearer ${SECRET}` },
  }));
}

function createResponse({ ok = true, status = 200, payload, jsonError } = {}) {
  return {
    ok,
    status,
    async json() {
      if (jsonError !== undefined) throw jsonError;
      return payload;
    },
  };
}

async function withFetch(impl, run) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test('fetches the official balance and preserves each currency amount string', async () => {
  const calls = [];
  const payload = {
    is_available: true,
    balance_infos: [
      {
        currency: 'CNY',
        total_balance: '23.41',
        granted_balance: '3.00',
        topped_up_balance: '20.41',
      },
      {
        currency: 'USD',
        total_balance: '12345678901234567890.123456789',
        granted_balance: '0.00',
        topped_up_balance: '12345678901234567890.123456789',
      },
    ],
  };

  const result = await withFetch(async (url, init) => {
    calls.push({ url, init });
    return createResponse({ payload });
  }, () => fetchOfficialBalance(configuredContext()));

  assert.equal(result.status, BALANCE_STATUS.OK);
  assert.equal(result.isAvailable, true);
  assert.deepEqual(result.balances, [
    {
      currency: 'CNY',
      totalBalance: '23.41',
      grantedBalance: '3.00',
      toppedUpBalance: '20.41',
    },
    {
      currency: 'USD',
      totalBalance: '12345678901234567890.123456789',
      grantedBalance: '0.00',
      toppedUpBalance: '12345678901234567890.123456789',
    },
  ]);
  assert.match(result.updatedAt, /^\d{4}-\d{2}-\d{2}T/u);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, BALANCE_ENDPOINT);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.headers.authorization, `Bearer ${SECRET}`);
  assert.equal(calls[0].init.headers.accept, 'application/json');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(JSON.stringify(result).includes(SECRET), false);
});

test('does not call the network without a usable official API key', async () => {
  let calls = 0;
  await withFetch(async () => {
    calls += 1;
    return createResponse({ payload: {} });
  }, async () => {
    const missing = await fetchOfficialBalance(createContext(async () => undefined));
    assert.deepEqual(missing, { status: CREDENTIAL_STATUS.MISSING });

    const invalidContext = createContext(async () => {
      const error = new Error('invalid key');
      error.code = 'INVALID_CREDENTIAL';
      throw error;
    });
    const invalid = await fetchOfficialBalance(invalidContext);
    assert.deepEqual(invalid, { status: CREDENTIAL_STATUS.INVALID });

    const unresolvedContext = createContext(async () => {
      const error = new Error('route settings failed');
      error.code = 'UNRESOLVED_CONNECTION';
      throw error;
    });
    const unresolved = await fetchOfficialBalance(unresolvedContext);
    assert.deepEqual(unresolved, { status: CREDENTIAL_STATUS.UNAVAILABLE });

    const missingService = await fetchOfficialBalance({
      get() {
        return undefined;
      },
    });
    assert.deepEqual(missingService, { status: CREDENTIAL_STATUS.UNAVAILABLE });

    const failingContext = createContext(async () => {
      throw new Error(`credential store failed ${SECRET}`);
    });
    const failed = await fetchOfficialBalance(failingContext);
    assert.deepEqual(failed, { status: CREDENTIAL_STATUS.UNAVAILABLE });
    assert.equal(JSON.stringify(failed).includes(SECRET), false);
  });
  assert.equal(calls, 0);
});

test('maps unauthorized responses to invalid credentials without reading the body', async () => {
  let jsonCalled = false;
  const result = await withFetch(async () => ({
    ok: false,
    status: 401,
    async json() {
      jsonCalled = true;
      return { error: SECRET };
    },
  }), () => fetchOfficialBalance(configuredContext()));

  assert.deepEqual(result, { status: CREDENTIAL_STATUS.INVALID });
  assert.equal(jsonCalled, false);
  assert.equal(JSON.stringify(result).includes(SECRET), false);
});

test('maps server and network failures without leaking request data', async () => {
  const server = await withFetch(async () => createResponse({
    ok: false,
    status: 500,
    payload: { error: SECRET },
  }), () => fetchOfficialBalance(configuredContext()));
  assert.deepEqual(server, { status: BALANCE_STATUS.SERVER_ERROR });
  assert.equal(JSON.stringify(server).includes(SECRET), false);

  const network = await withFetch(async () => {
    throw new Error(`offline ${SECRET}`);
  }, () => fetchOfficialBalance(configuredContext()));
  assert.deepEqual(network, { status: BALANCE_STATUS.NETWORK_ERROR });
  assert.equal(JSON.stringify(network).includes(SECRET), false);
});

test('maps an aborted request to a network failure', async () => {
  const controller = new AbortController();
  controller.abort();
  let requestAborted = false;
  const result = await withFetch(async (url, init) => {
    requestAborted = init.signal.aborted;
    throw init.signal.reason;
  }, () => fetchOfficialBalance(configuredContext(), controller.signal));

  assert.equal(requestAborted, true);
  assert.deepEqual(result, { status: BALANCE_STATUS.NETWORK_ERROR });
});

test('rejects malformed responses and invalid JSON', async () => {
  const malformed = await withFetch(async () => createResponse({
    payload: { is_available: 'yes', balance_infos: [] },
  }), () => fetchOfficialBalance(configuredContext()));
  assert.deepEqual(malformed, { status: BALANCE_STATUS.INVALID_RESPONSE });

  const invalidJson = await withFetch(async () => createResponse({
    jsonError: new Error('not json'),
  }), () => fetchOfficialBalance(configuredContext()));
  assert.deepEqual(invalidJson, { status: BALANCE_STATUS.INVALID_RESPONSE });
});

test('normalizes valid responses and rejects malformed balance entries', () => {
  const normalized = normalizeBalanceResponse({
    is_available: false,
    balance_infos: [{
      currency: 'cny',
      total_balance: '1.2300',
      granted_balance: '0.00',
      topped_up_balance: '1.2300',
      ignored: true,
    }],
  });
  assert.deepEqual(normalized, {
    isAvailable: false,
    balances: [{
      currency: 'CNY',
      totalBalance: '1.2300',
      grantedBalance: '0.00',
      toppedUpBalance: '1.2300',
    }],
  });
  assert.deepEqual(normalizeBalanceResponse({ is_available: true, balance_infos: [] }), {
    isAvailable: true,
    balances: [],
  });

  const valid = {
    currency: 'CNY',
    total_balance: '1.00',
    granted_balance: '0.00',
    topped_up_balance: '1.00',
  };
  const invalidPayloads = [
    null,
    [],
    {},
    { is_available: true },
    { is_available: 'true', balance_infos: [] },
    { is_available: true, balance_infos: {} },
    { is_available: true, balance_infos: [null] },
    { is_available: true, balance_infos: [{ ...valid, currency: 'CN' }] },
    { is_available: true, balance_infos: [{ ...valid, total_balance: '1e3' }] },
    { is_available: true, balance_infos: [{ ...valid, granted_balance: 1 }] },
    { is_available: true, balance_infos: [{ ...valid, topped_up_balance: '1.2.3' }] },
  ];
  for (const payload of invalidPayloads) {
    assert.equal(normalizeBalanceResponse(payload), undefined);
  }
});

function createResponseRecorder() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body) {
      this.body = body;
    },
  };
}

test('route handler serves GET JSON with no-store and rejects other methods', async () => {
  const handler = createBalanceRouteHandler({
    async getBalance() {
      return { status: 'ok' };
    },
  });
  const res = createResponseRecorder();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(JSON.parse(res.body), { status: 'ok' });

  let called = false;
  const postHandler = createBalanceRouteHandler({
    async getBalance() {
      called = true;
      return {};
    },
  });
  const postRes = createResponseRecorder();
  await postHandler({ method: 'POST' }, postRes);
  assert.equal(postRes.statusCode, 405);
  assert.equal(postRes.headers.allow, 'GET');
  assert.equal(called, false);
});

test('route handler hides unexpected service failures', async () => {
  const handler = createBalanceRouteHandler({
    async getBalance() {
      throw new Error(`secret ${SECRET}`);
    },
  });
  const res = createResponseRecorder();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(JSON.parse(res.body), { status: 'unavailable' });
  assert.equal(res.body.includes(SECRET), false);
});

test('never logs or returns the API key when lookup or route fails', async () => {
  const original = {};
  const messages = [];
  for (const name of ['log', 'info', 'warn', 'error']) {
    original[name] = console[name];
    console[name] = (...args) => {
      messages.push(args.join(' '));
    };
  }
  try {
    const credentialFailure = createContext(async () => {
      throw new Error(`credential lookup ${SECRET}`);
    });
    const unavailable = await fetchOfficialBalance(credentialFailure);
    assert.deepEqual(unavailable, { status: CREDENTIAL_STATUS.UNAVAILABLE });

    const upstreamFailure = await withFetch(async () => createResponse({
      ok: false,
      status: 503,
      payload: { error: SECRET },
    }), () => fetchOfficialBalance(configuredContext()));
    assert.deepEqual(upstreamFailure, { status: BALANCE_STATUS.SERVER_ERROR });

    const handler = createBalanceRouteHandler({
      async getBalance() {
        throw new Error(`route failure ${SECRET}`);
      },
    });
    const res = createResponseRecorder();
    await handler({ method: 'GET' }, res);
    assert.equal(res.body.includes(SECRET), false);
    assert.deepEqual(JSON.parse(res.body), { status: 'unavailable' });

    assert.equal(messages.length, 0);
    assert.equal(JSON.stringify([unavailable, upstreamFailure]).includes(SECRET), false);
  } finally {
    for (const name of Object.keys(original)) console[name] = original[name];
  }
});

test('Host entry registers the balance service and a protected Web route', () => {
  const provided = [];
  const routes = [];
  const webCtx = {
    get(name) {
      if (name !== 'webServer') return undefined;
      return {
        register(route) {
          routes.push(route);
          return () => {};
        },
      };
    },
    effect(setup) {
      return setup();
    },
  };
  let injectedServices;
  const ctx = {
    get() {
      return undefined;
    },
    provide(name, value) {
      provided.push({ name, value });
    },
    inject(services, callback) {
      injectedServices = services;
      callback(webCtx);
    },
  };

  apply(ctx);

  assert.deepEqual(injectedServices, ['webServer']);
  const service = provided.find((entry) => entry.name === 'balanceUsage');
  assert.ok(service);
  assert.equal(typeof service.value.credentialStatus, 'function');
  assert.equal(typeof service.value.getBalance, 'function');
  assert.equal(typeof service.value.listWorkspaces, 'function');
  assert.equal(typeof service.value.getActivity, 'function');
  assert.equal(routes.length, 3);
  assert.equal(routes[0].kind, 'exact');
  assert.equal(routes[0].path, BALANCE_ROUTE);
  assert.equal(routes[0].auth, 'required');
  assert.equal(typeof routes[0].handler, 'function');
  assert.equal(routes[1].kind, 'exact');
  assert.equal(routes[1].path, WORKSPACES_ROUTE);
  assert.equal(routes[1].auth, 'required');
  assert.equal(typeof routes[1].handler, 'function');
  assert.equal(routes[2].kind, 'exact');
  assert.equal(routes[2].path, ACTIVITY_ROUTE);
  assert.equal(routes[2].auth, 'required');
  assert.equal(typeof routes[2].handler, 'function');
});
