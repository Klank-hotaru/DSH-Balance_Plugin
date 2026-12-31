import assert from 'node:assert/strict';
import test from 'node:test';

import { apply, createBalanceUsageService } from '../index.js';
import {
  BALANCE_URL,
  CONSUMER,
  CREDENTIAL_STATUS,
  resolveOfficialCredential,
} from '../host/deepseek-credential.js';

const SECRET = 'sk-test-secret-must-not-leak';

function createContext(deepseekAuth) {
  const accessed = [];
  return {
    accessed,
    get(name) {
      accessed.push(name);
      if (name === 'deepseekAuth') return deepseekAuth;
      if (name === 'deepseekAccount') {
        throw new Error('account credentials must not be read');
      }
      return undefined;
    },
  };
}

test('authorizes only the official API-key balance request', async () => {
  let captured;
  const authorization = {
    kind: 'api-key',
    endpoint: BALANCE_URL,
    headers: { authorization: `Bearer ${SECRET}` },
  };
  const ctx = createContext({
    async authorize(request, signal) {
      captured = { request, signal };
      return authorization;
    },
  });
  const controller = new AbortController();

  const result = await resolveOfficialCredential(ctx, controller.signal);

  assert.deepEqual(ctx.accessed, ['deepseekAuth']);
  assert.equal(result.status, CREDENTIAL_STATUS.CONFIGURED);
  assert.equal(result.authorization, authorization);
  assert.equal(captured.signal, controller.signal);
  assert.deepEqual(captured.request, {
    consumer: CONSUMER,
    accepts: ['api-key'],
    billing: 'api-key',
    destination: { url: 'https://api.deepseek.com/user/balance' },
    apiKeyHeaders: ['authorization'],
  });
});

test('reports a missing key when DSH resolves no credential', async () => {
  const ctx = createContext({
    async authorize() {
      return undefined;
    },
  });

  assert.deepEqual(await resolveOfficialCredential(ctx), { status: 'missing' });
});

test('reports an invalid key without copying the secret into the result', async () => {
  const ctx = createContext({
    async authorize() {
      const error = new Error(`invalid key ${SECRET}`);
      error.code = 'INVALID_CREDENTIAL';
      throw error;
    },
  });

  const result = await resolveOfficialCredential(ctx);

  assert.deepEqual(result, { status: 'invalid' });
  assert.equal(JSON.stringify(result).includes(SECRET), false);
});

test('reports unavailable for a missing service, unresolved route, or wrong kind', async () => {
  const missingService = await resolveOfficialCredential(createContext(undefined));
  assert.deepEqual(missingService, { status: 'unavailable' });

  const unresolved = createContext({
    async authorize() {
      const error = new Error('route settings failed');
      error.code = 'UNRESOLVED_CONNECTION';
      throw error;
    },
  });
  assert.deepEqual(await resolveOfficialCredential(unresolved), { status: 'unavailable' });

  const wrongKind = createContext({
    async authorize() {
      return { kind: 'account', endpoint: BALANCE_URL, headers: {} };
    },
  });
  assert.deepEqual(await resolveOfficialCredential(wrongKind), { status: 'unavailable' });
});

test('propagates unexpected lookup failures', async () => {
  const failure = new Error('credential store unavailable');
  const ctx = createContext({
    async authorize() {
      throw failure;
    },
  });

  await assert.rejects(resolveOfficialCredential(ctx), (error) => error === failure);
});

test('Host service returns only a sanitized credential status', async () => {
  const configured = createContext({
    async authorize() {
      return {
        kind: 'api-key',
        endpoint: BALANCE_URL,
        headers: { authorization: `Bearer ${SECRET}` },
      };
    },
  });
  const service = createBalanceUsageService(configured);

  const status = await service.credentialStatus();

  assert.deepEqual(
    Object.keys(service),
    ['credentialStatus', 'getBalance', 'listWorkspaces', 'getActivity'],
  );
  assert.equal(status, 'configured');
  assert.equal(JSON.stringify(status).includes(SECRET), false);

  const missing = createBalanceUsageService(createContext({
    async authorize() {
      return undefined;
    },
  }));
  assert.equal(await missing.credentialStatus(), 'missing');
});

test('Host entry provides the balanceUsage service', () => {
  let provided;
  const ctx = {
    get() {
      return undefined;
    },
    inject() {},
    provide(name, value) {
      provided = { name, value };
      return () => {};
    },
  };

  apply(ctx);

  assert.equal(provided.name, 'balanceUsage');
  assert.equal(typeof provided.value.credentialStatus, 'function');
  assert.equal(typeof provided.value.getBalance, 'function');
  assert.equal(typeof provided.value.listWorkspaces, 'function');
});
