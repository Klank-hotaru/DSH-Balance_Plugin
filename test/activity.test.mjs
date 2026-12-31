import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ACTIVITY_ROUTE,
  createActivityRouteHandler,
  isValidTimeZone,
  listActivityUsage,
} from '../host/activity-usage.js';

function usage(inputTokens, outputTokens, cacheReadTokens = 0, cacheWriteTokens = 0) {
  return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens };
}

function message(seq, time, usageValue, turn = 1, step = 1) {
  return {
    seq,
    time,
    type: 'assistant/message',
    data: { turn, step, usage: usageValue },
  };
}

function createContext(sessions, options = {}) {
  const listed = options.listed ?? sessions.map((session) => ({ header: { id: session.id } }));
  const observed = [];
  const disposed = [];
  const query = {
    async listSessions() {
      return listed;
    },
    async observeSession(sessionId, observationOptions) {
      observed.push({ sessionId, options: observationOptions });
      const session = sessions.find((entry) => entry.id === sessionId);
      if (session === undefined) {
        const error = new Error('session disappeared');
        error.code = 'SESSION_QUERY_SESSION_NOT_FOUND';
        throw error;
      }
      if (session.error !== undefined) throw session.error;
      return {
        header: { id: sessionId, isSeeded: session.isSeeded === true },
        inheritedEventCount: session.inheritedEventCount ?? 0,
        events: session.events,
        [Symbol.dispose]() {
          disposed.push(sessionId);
        },
      };
    },
  };
  return {
    ctx: {
      get(name) {
        if (name === 'sessionQuery') return query;
        return undefined;
      },
    },
    observed,
    disposed,
  };
}

test('groups all logical sessions by browser day without double-counting forks', async () => {
  const { ctx, observed, disposed } = createContext([
    {
      id: 's1',
      events: [
        message(0, Date.parse('2026-01-01T15:59:00.000Z'), usage(4, 2)),
        message(1, Date.parse('2026-01-01T16:00:00.000Z'), usage(3, 1), 2),
      ],
    },
    {
      id: 's2',
      inheritedEventCount: 1,
      events: [
        message(0, Date.parse('2026-01-01T10:00:00.000Z'), usage(100, 100)),
        message(1, Date.parse('2026-01-02T10:00:00.000Z'), usage(5, 0)),
      ],
    },
  ], {
    listed: [
      { header: { id: 's1' } },
      { header: { id: 's2' } },
      { header: { id: 'removed' } },
    ],
  });
  const controller = new AbortController();

  const shanghai = await listActivityUsage(ctx, 'Asia/Shanghai', controller.signal);
  assert.equal(shanghai.status, 'ok');
  assert.equal(shanghai.timeZone, 'Asia/Shanghai');
  assert.match(shanghai.updatedAt, /^\d{4}-\d{2}-\d{2}T/u);
  assert.deepEqual(shanghai.days, [
    { date: '2026-01-01', tokens: 6 },
    { date: '2026-01-02', tokens: 9 },
  ]);
  assert.deepEqual(observed.map((entry) => entry.sessionId), ['s1', 's2', 'removed']);
  for (const entry of observed) {
    assert.equal(entry.options.projectionMode, 'none');
    assert.equal(entry.options.signal, controller.signal);
  }
  assert.deepEqual(disposed, ['s1', 's2']);

  const utc = await listActivityUsage(ctx, 'UTC');
  assert.deepEqual(utc.days, [
    { date: '2026-01-01', tokens: 10 },
    { date: '2026-01-02', tokens: 5 },
  ]);
});

test('keeps final retry charges on their settlement day and equals the cumulative fold', async () => {
  const { ctx } = createContext([{
    id: 'retry',
    events: [
      message(0, Date.parse('2026-02-01T10:00:00.000Z'), usage(10, 0)),
      message(1, Date.parse('2026-02-02T10:00:00.000Z'), usage(20, 5)),
      message(2, Date.parse('2026-02-03T10:00:00.000Z'), usage(20, 5)),
      message(3, Date.parse('2026-02-04T10:00:00.000Z'), usage(7, 0), 2),
      {
        seq: 4,
        time: Date.parse('2026-02-04T11:00:00.000Z'),
        type: 'llm/retry-started',
        data: { turn: 2, step: 1 },
      },
      message(5, Date.parse('2026-02-05T10:00:00.000Z'), usage(3, 0), 2),
      {
        seq: 6,
        time: Date.parse('2026-02-05T12:00:00.000Z'),
        type: 'assistant/attempt',
        data: {
          turn: 3,
          step: 1,
          stream: [{
            type: 'chunk',
            chunk: { type: 'usage', usage: usage(4, 0) },
          }, {
            type: 'chunk',
            chunk: { type: 'finish', reason: { kind: 'stop' } },
          }],
        },
      },
      message(7, Date.parse('2026-02-06T10:00:00.000Z'), usage(4, 0), 3),
    ],
  }]);

  const result = await listActivityUsage(ctx, 'UTC');

  assert.deepEqual(result.days, [
    { date: '2026-02-02', tokens: 25 },
    { date: '2026-02-04', tokens: 7 },
    { date: '2026-02-05', tokens: 7 },
    { date: '2026-02-06', tokens: 4 },
  ]);
  assert.equal(result.days.reduce((total, day) => total + day.tokens, 0), 43);
});

test('groups dates in the requested IANA zone across a daylight-saving change', async () => {
  const { ctx } = createContext([{
    id: 'dst',
    events: [
      message(0, Date.parse('2026-03-08T04:30:00.000Z'), usage(1, 0)),
      message(1, Date.parse('2026-03-08T12:00:00.000Z'), usage(2, 0), 2),
      message(2, Date.parse('2026-03-09T04:30:00.000Z'), usage(3, 0), 3),
    ],
  }]);

  const result = await listActivityUsage(ctx, 'America/New_York');

  assert.deepEqual(result.days, [
    { date: '2026-03-07', tokens: 1 },
    { date: '2026-03-08', tokens: 2 },
    { date: '2026-03-09', tokens: 3 },
  ]);
});

test('returns unavailable without sessionQuery and rejects invalid time zones', async () => {
  const missing = {
    get() {
      return undefined;
    },
  };
  assert.deepEqual(await listActivityUsage(missing, 'UTC'), { status: 'unavailable' });

  const { ctx } = createContext([]);
  await assert.rejects(
    () => listActivityUsage(ctx, 'Not/A_Zone'),
    /invalid time zone/u,
  );
  assert.equal(isValidTimeZone('Asia/Shanghai'), true);
  assert.equal(isValidTimeZone('UTC'), true);
  assert.equal(isValidTimeZone('+08:00'), false);
  assert.equal(isValidTimeZone('-05:30'), false);
  assert.equal(isValidTimeZone(''), false);
  assert.equal(isValidTimeZone('x'.repeat(101)), false);
  assert.equal(isValidTimeZone('Invalid/Zone'), false);
});

test('propagates an unexpected session read failure', async () => {
  const failure = new Error('session storage offline');
  const { ctx, disposed } = createContext([{
    id: 'broken',
    error: failure,
    events: [],
  }]);

  await assert.rejects(() => listActivityUsage(ctx, 'UTC'), failure);
  assert.deepEqual(disposed, []);
});

test('rejects event times that cannot form a four-digit calendar date', async () => {
  const maximum = createContext([{
    id: 'maximum',
    events: [message(0, 253402300799999, usage(1, 0))],
  }]);
  assert.deepEqual((await listActivityUsage(maximum.ctx, 'UTC')).days, [
    { date: '9999-12-31', tokens: 1 },
  ]);

  for (const time of [253402300800000, 9_000_000_000_000_000]) {
    const { ctx, disposed } = createContext([{
      id: 'out-of-range',
      events: [message(0, time, usage(1, 0))],
    }]);
    await assert.rejects(() => listActivityUsage(ctx, 'UTC'), /token usage time/u);
    assert.deepEqual(disposed, ['out-of-range']);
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

test('activity route serves GET JSON for a valid time zone and validates input', async () => {
  const calls = [];
  const handler = createActivityRouteHandler({
    async getActivity(timeZone) {
      calls.push(timeZone);
      return { status: 'ok', timeZone, days: [] };
    },
  });
  const res = createResponseRecorder();
  await handler({
    method: 'GET',
    url: '/api/dsh-balance-usage/activity?tz=Asia%2FShanghai',
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(calls, ['Asia/Shanghai']);
  assert.deepEqual(JSON.parse(res.body), {
    status: 'ok',
    timeZone: 'Asia/Shanghai',
    days: [],
  });

  for (const url of [
    '/api/dsh-balance-usage/activity',
    '/api/dsh-balance-usage/activity?tz=Invalid%2FZone',
  ]) {
    const badRes = createResponseRecorder();
    await handler({ method: 'GET', url }, badRes);
    assert.equal(badRes.statusCode, 400);
    assert.deepEqual(JSON.parse(badRes.body), { status: 'invalid-request' });
  }
  assert.equal(calls.length, 1);

  const postRes = createResponseRecorder();
  await handler({
    method: 'POST',
    url: '/api/dsh-balance-usage/activity?tz=UTC',
  }, postRes);
  assert.equal(postRes.statusCode, 405);
  assert.equal(postRes.headers.allow, 'GET');
  assert.equal(calls.length, 1);
});

test('activity route hides service failures and has a stable endpoint', async () => {
  const handler = createActivityRouteHandler({
    async getActivity() {
      throw new Error('secret session content');
    },
  });
  const res = createResponseRecorder();
  await handler({
    method: 'GET',
    url: '/api/dsh-balance-usage/activity?tz=UTC',
  }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(JSON.parse(res.body), { status: 'unavailable' });
  assert.equal(res.body.includes('secret'), false);
  assert.equal(ACTIVITY_ROUTE, '/api/dsh-balance-usage/activity');
});
