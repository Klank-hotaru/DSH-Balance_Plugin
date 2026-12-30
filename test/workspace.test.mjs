import assert from 'node:assert/strict';
import test from 'node:test';

import {
  WORKSPACES_ROUTE,
  createWorkspacesRouteHandler,
  listWorkspaceUsage,
} from '../host/workspace-usage.js';

function usage(uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens) {
  return { uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens };
}

function createWorkspace(id, title, environmentId, sessionIds) {
  return {
    id,
    title,
    defaultEnvironmentId: environmentId,
    sessionIds,
  };
}

function createProjection(usageBySession) {
  const calls = [];
  return {
    calls,
    getProjections(data, keys) {
      calls.push({ data, keys });
      const value = usageBySession[data.sessionId];
      if (value === undefined) return { values: {}, meta: {}, asOfSeq: 0 };
      return {
        values: { tokenUsage: value },
        meta: {
          tokenUsage: { seq: 1, stateVersion: 3, registered: true, error: false },
        },
        asOfSeq: 1,
      };
    },
  };
}

function createContext({
  workspaces = [],
  mainDirectories = {},
  observations = {},
  projections,
  disposed = [],
  observeCalls = [],
}) {
  const registry = {
    list() {
      return workspaces;
    },
    environments: {
      mainDirectory(environmentId) {
        return mainDirectories[environmentId];
      },
    },
  };
  const query = {
    async observeSession(sessionId, options) {
      observeCalls.push({ sessionId, options });
      const spec = observations[sessionId];
      if (spec === undefined) {
        const error = new Error(`session not found: ${sessionId}`);
        error.code = 'SESSION_QUERY_SESSION_NOT_FOUND';
        throw error;
      }
      if (spec instanceof Error) throw spec;
      return {
        header: spec.header ?? { id: sessionId, isSeeded: false },
        inheritedEventCount: spec.inheritedEventCount ?? 0,
        events: spec.events ?? [],
        data: spec.data ?? { sessionId },
        [Symbol.dispose]() {
          disposed.push(sessionId);
        },
      };
    },
  };
  return {
    observeCalls,
    ctx: {
      get(name) {
        if (name === 'workspaceRegistry') return registry;
        if (name === 'sessionQuery') return query;
        if (name === 'sessionProjections') return projections;
        return undefined;
      },
    },
  };
}

test('lists workspaces in registry order with cumulative tokenUsage totals', async () => {
  const disposed = [];
  const projections = createProjection({
    s1: usage(10, 20, 30, 40),
    s2: usage(1, 2, 3, 4),
    s3: usage(5, 0, 0, 5),
  });
  const { ctx, observeCalls } = createContext({
    workspaces: [
      createWorkspace('w1', 'alpha', 'e1', ['s1', 's2']),
      createWorkspace('w2', 'alpha', 'e2', ['s3']),
      createWorkspace('w3', 'empty', 'e3', []),
    ],
    mainDirectories: {
      e1: 'C:\\code\\alpha',
      e2: 'C:\\code\\alpha-copy',
      e3: 'C:\\code\\empty',
    },
    observations: {
      s1: { data: { sessionId: 's1' } },
      s2: { data: { sessionId: 's2' } },
      s3: { data: { sessionId: 's3' } },
    },
    projections,
    disposed,
  });
  const controller = new AbortController();

  const result = await listWorkspaceUsage(ctx, controller.signal);

  assert.equal(result.status, 'ok');
  assert.match(result.updatedAt, /^\d{4}-\d{2}-\d{2}T/u);
  assert.deepEqual(result.workspaces, [
    { id: 'w1', title: 'alpha', mainDirectory: 'C:\\code\\alpha', tokens: 110 },
    { id: 'w2', title: 'alpha', mainDirectory: 'C:\\code\\alpha-copy', tokens: 10 },
    { id: 'w3', title: 'empty', mainDirectory: 'C:\\code\\empty', tokens: 0 },
  ]);
  assert.deepEqual(observeCalls.map((call) => call.sessionId), ['s1', 's2', 's3']);
  for (const call of observeCalls) {
    assert.equal(call.options.projectionMode, 'none');
    assert.equal(call.options.signal, controller.signal);
  }
  assert.deepEqual(disposed, ['s1', 's2', 's3']);
  assert.equal(projections.calls.length, 3);
  assert.deepEqual(projections.calls[0].keys, ['tokenUsage']);
});

test('excludes fork-inherited usage by folding only own events', async () => {
  const disposed = [];
  const projections = createProjection({
    child: usage(999, 999, 999, 999),
  });
  const events = [
    {
      seq: 0,
      type: 'assistant/message',
      data: {
        turn: 1,
        step: 1,
        usage: { inputTokens: 100, outputTokens: 50 },
      },
    },
    {
      seq: 1,
      type: 'assistant/message',
      data: {
        turn: 2,
        step: 1,
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 2,
          cacheWriteTokens: 1,
        },
      },
    },
  ];
  const { ctx, observeCalls } = createContext({
    workspaces: [createWorkspace('w1', 'fork', 'e1', ['child'])],
    mainDirectories: { e1: 'C:\\code\\fork' },
    observations: {
      child: {
        header: { id: 'child', isSeeded: true },
        inheritedEventCount: 1,
        events,
        data: { sessionId: 'child' },
      },
    },
    projections,
    disposed,
  });

  const result = await listWorkspaceUsage(ctx);

  assert.deepEqual(result.workspaces, [{
    id: 'w1',
    title: 'fork',
    mainDirectory: 'C:\\code\\fork',
    tokens: 18,
  }]);
  assert.equal(projections.calls.length, 0);
  assert.equal(observeCalls[0].options.projectionMode, 'none');
  assert.equal(observeCalls[0].options.signal, undefined);
  assert.deepEqual(disposed, ['child']);
});

test('folds own retry replacement rules when the projection is absent', async () => {
  const events = [
    {
      seq: 0,
      type: 'assistant/attempt',
      data: {
        turn: 1,
        step: 1,
        stream: [{
          type: 'chunk',
          time: 0,
          chunk: {
            type: 'usage',
            usage: { inputTokens: 100, outputTokens: 10 },
          },
        }],
      },
    },
    {
      seq: 1,
      type: 'assistant/message',
      data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 20 } },
    },
    { seq: 2, type: 'llm/retry-started', data: { turn: 1, step: 1 } },
    {
      seq: 3,
      type: 'assistant/attempt',
      data: {
        turn: 1,
        step: 1,
        stream: [{
          type: 'chunk',
          time: 1,
          chunk: {
            type: 'usage',
            usage: { inputTokens: 50, outputTokens: 5 },
          },
        }],
      },
    },
    {
      seq: 4,
      type: 'assistant/message',
      data: { turn: 1, step: 1, usage: { inputTokens: 50, outputTokens: 8 } },
    },
  ];
  const { ctx } = createContext({
    workspaces: [createWorkspace('w1', 'retry', 'e1', ['s1'])],
    mainDirectories: { e1: 'C:\\code\\retry' },
    observations: { s1: { events, data: { sessionId: 's1' } } },
  });

  const result = await listWorkspaceUsage(ctx);

  assert.equal(result.workspaces[0].tokens, 178);
});

test('counts a finished attempt separately from a later final message', async () => {
  const events = [
    {
      seq: 0,
      type: 'assistant/attempt',
      data: {
        turn: 1,
        step: 1,
        stream: [
          {
            type: 'chunk',
            time: 0,
            chunk: {
              type: 'usage',
              usage: { inputTokens: 100, outputTokens: 10 },
            },
          },
          {
            type: 'chunk',
            time: 1,
            chunk: { type: 'finish', reason: { kind: 'stop' } },
          },
        ],
      },
    },
    {
      seq: 1,
      type: 'assistant/message',
      data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 20 } },
    },
  ];
  const { ctx } = createContext({
    workspaces: [createWorkspace('w1', 'finished', 'e1', ['s1'])],
    mainDirectories: { e1: 'C:\\code\\finished' },
    observations: { s1: { events, data: { sessionId: 's1' } } },
  });

  const result = await listWorkspaceUsage(ctx);

  assert.equal(result.workspaces[0].tokens, 230);
});

test('marks only a failed workspace unavailable and skips missing sessions', async () => {
  const disposed = [];
  const broken = new Error('session read failed');
  const projections = createProjection({
    good: usage(1, 2, 3, 4),
  });
  const { ctx } = createContext({
    workspaces: [
      createWorkspace('w1', 'broken', 'e1', ['broken']),
      createWorkspace('w2', 'partial', 'e2', ['gone', 'good']),
    ],
    mainDirectories: {
      e1: 'C:\\code\\broken',
      e2: 'C:\\code\\partial',
    },
    observations: {
      broken,
      good: { data: { sessionId: 'good' } },
    },
    projections,
    disposed,
  });

  const result = await listWorkspaceUsage(ctx);

  assert.deepEqual(result.workspaces, [
    { id: 'w1', title: 'broken', mainDirectory: 'C:\\code\\broken', tokens: null },
    { id: 'w2', title: 'partial', mainDirectory: 'C:\\code\\partial', tokens: 10 },
  ]);
  assert.deepEqual(disposed, ['good']);
});

test('returns unavailable when workspace services are missing', async () => {
  const emptyContext = {
    get() {
      return undefined;
    },
  };
  assert.deepEqual(await listWorkspaceUsage(emptyContext), { status: 'unavailable' });

  const registryOnly = {
    get(name) {
      if (name !== 'workspaceRegistry') return undefined;
      return {
        list() {
          return [];
        },
        environments: {
          mainDirectory() {
            return '';
          },
        },
      };
    },
  };
  assert.deepEqual(await listWorkspaceUsage(registryOnly), { status: 'unavailable' });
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

test('workspace route serves GET JSON with no-store and rejects other methods', async () => {
  const handler = createWorkspacesRouteHandler({
    async listWorkspaces() {
      return { status: 'ok', workspaces: [] };
    },
  });
  const res = createResponseRecorder();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(JSON.parse(res.body), { status: 'ok', workspaces: [] });

  let called = false;
  const postHandler = createWorkspacesRouteHandler({
    async listWorkspaces() {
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

test('workspace route hides unexpected service failures', async () => {
  const handler = createWorkspacesRouteHandler({
    async listWorkspaces() {
      throw new Error('secret workspace path');
    },
  });
  const res = createResponseRecorder();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(JSON.parse(res.body), { status: 'unavailable' });
  assert.equal(res.body.includes('secret'), false);
});

test('workspace route constant matches the client endpoint', () => {
  assert.equal(WORKSPACES_ROUTE, '/api/dsh-balance-usage/workspaces');
});
