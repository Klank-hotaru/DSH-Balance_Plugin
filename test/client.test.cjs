'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function loadDefinition(documentLanguage = null) {
  let definition;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value;
        },
      },
    },
    fetch: (...args) => globalThis.fetch(...args),
    AbortController: globalThis.AbortController,
    AbortSignal: globalThis.AbortSignal,
  };
  if (documentLanguage !== null) {
    sandbox.document = { documentElement: { lang: documentLanguage } };
  }
  const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });
  assert.ok(definition, 'client module must register itself');
  return definition;
}

function createPlugin(documentLanguage = null) {
  const definition = loadDefinition(documentLanguage);
  const effects = [];
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children };
    },
    useEffect(callback) {
      effects.push(callback);
    },
    useRef(initial) {
      return { current: initial };
    },
  };
  const plugin = definition.factory((name) => {
    assert.equal(name, 'react');
    return React;
  });
  return { definition, plugin, effects };
}

function createRuntime(plugin) {
  const registrations = [];
  const injectedSlots = [];
  const effects = [];
  const dictionaries = new Map();
  let activeLocale = 'zh';
  const locale = {
    register(namespace, dicts) {
      dictionaries.set(namespace, dicts);
      return () => {
        dictionaries.delete(namespace);
      };
    },
    bind(namespace) {
      return (key, params) => {
        let text = dictionaries.get(namespace)?.[activeLocale]?.[key] ?? key;
        if (params !== undefined) {
          for (const [name, value] of Object.entries(params)) {
            text = text.split(`{${name}}`).join(String(value));
          }
        }
        return text;
      };
    },
  };
  const ctx = {
    effect(setup, label) {
      const dispose = setup();
      effects.push({ dispose, label });
      return dispose;
    },
    locale,
    slots: {
      inject(slot, setup) {
        const dispose = setup();
        injectedSlots.push(slot);
        return dispose;
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };
  plugin.apply(ctx);
  return {
    registrations,
    injectedSlots,
    dictionaries,
    effects,
    locale,
    setLocale(value) {
      activeLocale = value;
    },
    find(slot) {
      return registrations.find((item) => item.options.name === slot);
    },
  };
}

function collectText(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node !== null && typeof node === 'object' && Array.isArray(node.children)) {
    return node.children.map(collectText).join(' ');
  }
  return '';
}

function findNodes(node, type, matches = []) {
  if (Array.isArray(node)) {
    for (const item of node) findNodes(item, type, matches);
    return matches;
  }
  if (node !== null && typeof node === 'object') {
    if (node.type === type) matches.push(node);
    if (Array.isArray(node.children)) {
      for (const child of node.children) findNodes(child, type, matches);
    }
  }
  return matches;
}

function renderSection(runtime, section, state, props = {}) {
  const { workspaceState, ...rest } = props;
  const effectiveWorkspaceState = workspaceState ?? { phase: 'loading' };
  return section.component({
    t: runtime.locale.bind('balanceUsage'),
    useBalance: (selector) => selector(state),
    useWorkspaces: (selector) => selector(effectiveWorkspaceState),
    loadBalance: async () => {},
    loadWorkspaces: async () => {},
    ...rest,
  });
}

function balancePayload(currency, totalBalance, grantedBalance, toppedUpBalance) {
  return {
    status: 'ok',
    isAvailable: true,
    balances: [{
      currency,
      totalBalance,
      grantedBalance,
      toppedUpBalance,
    }],
    updatedAt: '2026-12-30T02:30:00.000Z',
  };
}

function workspacePayload(workspaces) {
  return {
    status: 'ok',
    updatedAt: '2026-12-30T02:30:00.000Z',
    workspaces,
  };
}

test('client registers one settings section and its matching icon', () => {
  const { definition, plugin } = createPlugin();
  assert.equal(definition.id, manifest.name);
  assert.equal(plugin.inject.join(','), 'slots,locale');

  const runtime = createRuntime(plugin);
  assert.equal(
    runtime.injectedSlots.join(','),
    'settings.section,settings.section.icon',
  );
  assert.equal(runtime.effects.length, 1);
  assert.equal(runtime.registrations.length, 2);

  const section = runtime.find('settings.section');
  const icon = runtime.find('settings.section.icon');
  assert.ok(section);
  assert.ok(icon);
  assert.equal(section.options.id, 'balance-usage');
  assert.equal(icon.options.id, section.options.id);
  assert.equal(section.options.order, 30);
  assert.equal(section.options.locale, 'balanceUsage');
  assert.equal(typeof section.options.label, 'function');
  assert.equal(section.options.label(), 'API 余额与用量');
  assert.equal(typeof section.component, 'function');
  assert.equal(typeof icon.component, 'function');
  const injected = section.options.inject();
  assert.equal(typeof injected.loadWorkspaces, 'function');
  assert.equal(typeof injected.hooks.workspaces.getSnapshot, 'function');
  assert.equal(typeof injected.hooks.workspaces.subscribe, 'function');
});

test('section label and page copy follow the active locale', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const dictionaries = runtime.dictionaries.get('balanceUsage');

  assert.ok(dictionaries);
  assert.equal(
    Object.keys(dictionaries.zh).sort().join(','),
    Object.keys(dictionaries.en).sort().join(','),
  );

  const zhPage = renderSection(runtime, section, { phase: 'loading' });
  assert.equal(zhPage.children[0].children[0].children[0], 'API 余额与用量');
  const zhText = collectText(zhPage);
  assert.match(zhText, /API 余额/);
  assert.match(zhText, /正在读取 API 余额/);
  assert.match(zhText, /正在读取工作区用量/);
  assert.match(zhText, /加载中…/);

  runtime.setLocale('en');
  assert.equal(section.options.label(), 'API balance & usage');
  const enPage = renderSection(runtime, section, { phase: 'loading' });
  assert.equal(enPage.children[0].children[0].children[0], 'API balance and usage');
  const enText = collectText(enPage);
  assert.match(enText, /Loading API balance/);
  assert.match(enText, /Loading workspace usage/);
  assert.match(enText, /Loading…/);
});

test('renders every currency with total, breakdown, availability, and update time', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const state = {
    phase: 'ready',
    data: {
      status: 'ok',
      isAvailable: true,
      balances: [
        {
          currency: 'CNY',
          totalBalance: '23.41',
          grantedBalance: '3.00',
          toppedUpBalance: '20.41',
        },
        {
          currency: 'USD',
          totalBalance: '1234.5678',
          grantedBalance: '0.00',
          toppedUpBalance: '1234.5678',
        },
      ],
      updatedAt: '2026-12-30T02:30:00.000Z',
    },
  };

  const text = collectText(renderSection(runtime, section, state));
  const balanceSection = renderSection(runtime, section, state).children[1];
  const statusRegion = balanceSection.children[1];

  assert.equal(statusRegion.props.role, 'status');
  assert.equal(statusRegion.props['aria-live'], 'polite');
  assert.match(text, /¥23\.41/);
  assert.match(text, /\$1,234\.5678/);
  assert.match(text, /CNY/);
  assert.match(text, /USD/);
  assert.match(text, /赠金 ¥3\.00 · 充值 ¥20\.41/);
  assert.match(text, /赠金 \$0\.00 · 充值 \$1,234\.5678/);
  assert.match(text, /当前可用/);
  assert.match(text, /更新于 \d{1,2}:\d{2}/);
  assert.equal(text.includes('1257.9778'), false);
});

test('formats amounts with the document locale decimal separator', () => {
  const { plugin } = createPlugin('de-DE');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const state = {
    phase: 'ready',
    data: {
      status: 'ok',
      isAvailable: true,
      balances: [{
        currency: 'EUR',
        totalBalance: '1234.56',
        grantedBalance: '0.00',
        toppedUpBalance: '1234.56',
      }],
      updatedAt: '2026-12-30T02:30:00.000Z',
    },
  };

  const text = collectText(renderSection(runtime, section, state));

  assert.match(text, /€1\.234,56/);
});

test('shows loading, insufficient, and empty balance states without fake zero values', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');

  const loadingText = collectText(renderSection(runtime, section, { phase: 'loading' }));
  assert.match(loadingText, /正在读取 API 余额/);
  assert.equal(/[¥$€£₩]/.test(loadingText), false);

  const emptyState = {
    phase: 'ready',
    data: {
      status: 'ok',
      isAvailable: false,
      balances: [],
      updatedAt: '2026-12-30T02:30:00.000Z',
    },
  };

  const emptyText = collectText(renderSection(runtime, section, emptyState));
  assert.match(emptyText, /当前余额不足以继续调用 API/);
  assert.match(emptyText, /暂无余额信息/);
  assert.equal(emptyText.includes('当前可用'), false);
});

test('shows distinct balance failure states with a keyboard-accessible retry', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const cases = [
    ['missing', /未配置 DeepSeek API Key/, /DSH 的模型设置/],
    ['invalid', /DeepSeek API Key 无效/, /DSH 的模型设置/],
    ['unavailable', /暂时无法解析 DeepSeek API Key/, /凭据服务暂不可用/],
    ['network-error', /无法连接 DeepSeek 余额服务/, /网络连接/],
    ['server-error', /DeepSeek 余额服务暂时不可用/, /余额服务返回了错误/],
    ['invalid-response', /DeepSeek 余额响应格式错误/, /无法识别的数据/],
    ['something-new', /暂时无法读取 API 余额/, /请稍后重试/],
  ];

  for (const [reason, title, detail] of cases) {
    let loads = 0;
    const page = renderSection(runtime, section, { phase: 'error', reason }, {
      loadBalance: async () => {
        loads += 1;
      },
    });
    const text = collectText(page);
    assert.match(text, title, reason);
    assert.match(text, detail, reason);
    assert.equal(/[¥$€£₩]/.test(text), false, reason);
    const button = findNodes(page, 'button')
      .find((node) => collectText(node) === '重试');
    const statusRegion = findNodes(page, 'div')
      .find((node) => node.props.role === 'status');
    assert.ok(button, reason);
    assert.ok(statusRegion, reason);
    assert.equal(statusRegion.props.tabIndex, -1, reason);
    assert.equal(button.props.type, 'button', reason);
    assert.equal(button.children[0], '重试', reason);
    let focusCalls = 0;
    statusRegion.props.ref.current = {
      focus() {
        focusCalls += 1;
      },
    };
    button.props.onClick();
    assert.equal(loads, 1, reason);
    assert.equal(focusCalls, 1, reason);
  }

  runtime.setLocale('en');
  const enText = collectText(renderSection(runtime, section, {
    phase: 'error',
    reason: 'missing',
  }));
  assert.match(enText, /DeepSeek API key not configured/);
  assert.match(enText, /DSH model settings/);
  assert.match(enText, /Retry/);
});

test('page mounts with parallel loads and disables refresh while busy', () => {
  const { plugin, effects } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const balanceSignals = [];
  const workspaceSignals = [];
  const page = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'loading' },
    loadBalance: async (signal) => {
      balanceSignals.push(signal);
    },
    loadWorkspaces: async (signal) => {
      workspaceSignals.push(signal);
    },
  });

  assert.equal(effects.length, 1);
  const cleanup = effects[0]();
  assert.equal(balanceSignals.length, 1);
  assert.equal(workspaceSignals.length, 1);
  assert.ok(balanceSignals[0] instanceof AbortSignal);
  assert.equal(balanceSignals[0], workspaceSignals[0]);
  assert.equal(balanceSignals[0].aborted, false);
  cleanup();
  assert.equal(balanceSignals[0].aborted, true);

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '加载中…');
  assert.ok(refresh);
  assert.equal(refresh.props.type, 'button');
  assert.equal(refresh.props['aria-disabled'], true);
});

test('refresh reloads balance and workspaces together', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const balanceSignals = [];
  const workspaceSignals = [];
  const page = renderSection(runtime, section, {
    phase: 'ready',
    data: balancePayload('CNY', '23.41', '3.00', '20.41'),
  }, {
    workspaceState: {
      phase: 'ready',
      data: workspacePayload([]),
    },
    loadBalance: async (signal) => {
      balanceSignals.push(signal);
    },
    loadWorkspaces: async (signal) => {
      workspaceSignals.push(signal);
    },
  });

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '刷新');
  assert.ok(refresh);
  assert.equal(refresh.props['aria-disabled'], false);
  refresh.props.onClick();
  assert.equal(balanceSignals.length, 1);
  assert.equal(workspaceSignals.length, 1);
});

test('refresh is ignored while a load is already running', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  let balanceLoads = 0;
  let workspaceLoads = 0;
  const page = renderSection(runtime, section, {
    phase: 'ready',
    data: balancePayload('CNY', '23.41', '3.00', '20.41'),
    refreshing: true,
  }, {
    workspaceState: {
      phase: 'ready',
      data: workspacePayload([]),
    },
    loadBalance: async () => {
      balanceLoads += 1;
    },
    loadWorkspaces: async () => {
      workspaceLoads += 1;
    },
  });

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '刷新中…');
  assert.ok(refresh);
  assert.equal(refresh.props['aria-disabled'], true);
  refresh.props.onClick();
  assert.equal(balanceLoads, 0);
  assert.equal(workspaceLoads, 0);
});

test('keeps the last snapshot visible with refreshing and stale notices', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const balanceData = balancePayload('CNY', '23.41', '3.00', '20.41');
  const workspaceData = workspacePayload([{
    id: 'w1',
    title: 'alpha',
    mainDirectory: '/repo/alpha',
    tokens: 42,
  }]);
  const refreshingPage = renderSection(runtime, section, {
    phase: 'ready',
    data: balanceData,
    refreshing: true,
  }, {
    workspaceState: {
      phase: 'ready',
      data: workspaceData,
      refreshing: true,
    },
  });
  const refreshingText = collectText(refreshingPage);
  assert.match(refreshingText, /¥23\.41/);
  assert.match(refreshingText, /正在刷新余额/);
  assert.match(refreshingText, /alpha/);
  assert.match(refreshingText, /正在刷新工作区用量/);

  const stalePage = renderSection(runtime, section, {
    phase: 'ready',
    data: balanceData,
    reason: 'network-error',
  }, {
    workspaceState: {
      phase: 'ready',
      data: workspaceData,
      reason: 'server-error',
    },
  });
  const staleText = collectText(stalePage);
  assert.match(staleText, /¥23\.41/);
  assert.match(staleText, /当前显示最近一次成功读取的数据/);
  assert.match(staleText, /无法连接 DeepSeek 余额服务/);
  assert.match(staleText, /alpha/);
  assert.match(staleText, /当前显示最近一次成功读取的工作区用量/);
  assert.match(staleText, /暂时无法读取工作区用量/);
  assert.ok(findNodes(stalePage, 'button')
    .some((node) => collectText(node) === '重试'));
});

test('renders balance and workspace failures independently', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceData = workspacePayload([
    {
      id: 'w1',
      title: 'healthy',
      mainDirectory: '/repo/healthy',
      tokens: 42,
    },
    {
      id: 'w2',
      title: 'broken',
      mainDirectory: '/repo/broken',
      tokens: null,
    },
  ]);
  const balanceFailedPage = renderSection(runtime, section, {
    phase: 'error',
    reason: 'missing',
  }, {
    workspaceState: { phase: 'ready', data: workspaceData },
  });
  const balanceFailedText = collectText(balanceFailedPage);
  assert.match(balanceFailedText, /未配置 DeepSeek API Key/);
  assert.match(balanceFailedText, /healthy/);
  assert.match(balanceFailedText, /42 tokens/);
  assert.match(balanceFailedText, /broken/);
  assert.match(balanceFailedText, /暂不可用/);
  assert.equal(balanceFailedText.includes('0 tokens'), false);
  assert.equal(balanceFailedText.includes('正在读取工作区用量'), false);

  const workspaceFailedPage = renderSection(runtime, section, {
    phase: 'ready',
    data: balancePayload('CNY', '23.41', '3.00', '20.41'),
  }, {
    workspaceState: { phase: 'error', reason: 'unavailable' },
  });
  const workspaceFailedText = collectText(workspaceFailedPage);
  assert.match(workspaceFailedText, /¥23\.41/);
  assert.match(workspaceFailedText, /暂时无法读取工作区用量/);
  assert.equal(workspaceFailedText.includes('healthy'), false);
});

test('renders workspaces in order with exact tokens and duplicate-title paths', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const page = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: {
      phase: 'ready',
      data: {
        status: 'ok',
        updatedAt: '2026-12-30T02:30:00.000Z',
        workspaces: [
          {
            id: 'w1',
            title: 'my-project',
            mainDirectory: 'C:\\code\\my-project',
            tokens: 12345678,
          },
          {
            id: 'w2',
            title: 'docs',
            mainDirectory: 'C:\\code\\docs-a',
            tokens: 0,
          },
          {
            id: 'w3',
            title: 'docs',
            mainDirectory: 'C:\\code\\docs-b',
            tokens: 3100000,
          },
        ],
      },
    },
  });
  const text = collectText(page);
  assert.match(text, /12,345,678 tokens/);
  assert.match(text, /3,100,000 tokens/);
  assert.match(text, /0 tokens/);
  assert.match(text, /C:\\code\\docs-a/);
  assert.match(text, /C:\\code\\docs-b/);
  assert.equal(text.includes('C:\\code\\my-project'), false);
  assert.match(text, /更新于 \d{1,2}:\d{2}/);

  const rows = findNodes(page, 'li');
  assert.equal(rows.length, 3);
  const statusRegions = findNodes(page, 'div')
    .filter((node) => node.props.role === 'status');
  assert.ok(statusRegions.length >= 2);
  for (const region of statusRegions) {
    assert.equal(findNodes(region, 'li').length, 0);
  }
  assert.match(collectText(rows[0]), /^my-project\s+12,345,678 tokens$/);
  assert.match(collectText(rows[1]), /^docs C:\\code\\docs-a 0 tokens$/);
  assert.match(collectText(rows[2]), /^docs C:\\code\\docs-b 3,100,000 tokens$/);
});

test('shows workspace loading, empty, unavailable, and error states', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const ready = (data) => ({ phase: 'ready', data });
  const base = {
    status: 'ok',
    updatedAt: '2026-12-30T02:30:00.000Z',
  };

  const loadingText = collectText(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'loading' },
  }));
  assert.match(loadingText, /正在读取工作区用量/);
  assert.equal(loadingText.includes('0 tokens'), false);

  const emptyText = collectText(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready({ ...base, workspaces: [] }),
  }));
  assert.match(emptyText, /尚无工作区/);

  const unavailableText = collectText(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready({
      ...base,
      workspaces: [{
        id: 'w1',
        title: 'broken',
        mainDirectory: 'C:\\code\\broken',
        tokens: null,
      }],
    }),
  }));
  assert.match(unavailableText, /broken/);
  assert.match(unavailableText, /暂不可用/);
  assert.equal(unavailableText.includes('0 tokens'), false);

  const errorText = collectText(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'error', reason: 'unavailable' },
  }));
  assert.match(errorText, /暂时无法读取工作区用量/);
  assert.match(errorText, /工作区数据暂不可用/);

  runtime.setLocale('en');
  const enText = collectText(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready({ ...base, workspaces: [] }),
  }));
  assert.match(enText, /No workspaces yet/);
  assert.match(enText, /Updated at/);
});

test('formats workspace token totals with the document locale grouping', () => {
  const { plugin } = createPlugin('de-DE');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const text = collectText(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: {
      phase: 'ready',
      data: {
        status: 'ok',
        updatedAt: '2026-12-30T02:30:00.000Z',
        workspaces: [{
          id: 'w1',
          title: 'Projekt',
          mainDirectory: '/repo/projekt',
          tokens: 12345678,
        }],
      },
    },
  }));

  assert.match(text, /12\.345\.678 tokens/);
});

test('store coalesces concurrent balance loads and rereads after completion', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  assert.equal(typeof injected.loadBalance, 'function');
  assert.equal(typeof injected.hooks.balance.getSnapshot, 'function');
  assert.equal(typeof injected.hooks.balance.subscribe, 'function');

  const originalFetch = globalThis.fetch;
  const calls = [];
  let releaseFirst;
  globalThis.fetch = (url, init) => {
    calls.push({ url, init });
    if (calls.length === 1) {
      return new Promise((resolve) => {
        releaseFirst = resolve;
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => balancePayload('CNY', '23.41', '3.00', '20.41'),
    });
  };
  try {
    const firstLoad = injected.loadBalance();
    const secondLoad = injected.loadBalance();
    assert.equal(secondLoad, firstLoad);
    assert.equal(calls.length, 1);
    assert.equal(injected.hooks.balance.getSnapshot().phase, 'loading');
    releaseFirst({
      ok: true,
      status: 200,
      json: async () => balancePayload('USD', '10.50', '1.00', '9.50'),
    });
    await Promise.all([firstLoad, secondLoad]);

    const state = injected.hooks.balance.getSnapshot();
    assert.equal(state.phase, 'ready');
    assert.equal(state.data.balances[0].currency, 'USD');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/dsh-balance-usage/balance');
    assert.equal(calls[0].init.credentials, 'same-origin');
    assert.equal(calls[0].init.cache, 'no-store');
    assert.equal(calls[0].init.headers.accept, 'application/json');
    assert.deepEqual(Object.keys(calls[0].init.headers), ['accept']);

    await injected.loadBalance();
    const reread = injected.hooks.balance.getSnapshot();
    assert.equal(reread.phase, 'ready');
    assert.equal(reread.data.balances[0].currency, 'CNY');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('store keeps the last successful snapshot while refreshing and after failure', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let releaseRefresh;
  globalThis.fetch = () => {
    calls += 1;
    if (calls === 1) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => balancePayload('USD', '10.50', '1.00', '9.50'),
      });
    }
    if (calls === 2) {
      return new Promise((resolve) => {
        releaseRefresh = resolve;
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => balancePayload('CNY', '23.41', '3.00', '20.41'),
    });
  };
  try {
    await injected.loadBalance();
    const pending = injected.loadBalance();
    const refreshing = injected.hooks.balance.getSnapshot();
    assert.equal(refreshing.phase, 'ready');
    assert.equal(refreshing.refreshing, true);
    assert.equal(refreshing.data.balances[0].currency, 'USD');

    releaseRefresh({
      ok: true,
      status: 200,
      json: async () => ({ status: 'network-error' }),
    });
    await pending;
    const stale = injected.hooks.balance.getSnapshot();
    assert.equal(stale.phase, 'ready');
    assert.equal(stale.reason, 'network-error');
    assert.equal(stale.data.balances[0].currency, 'USD');
    assert.equal(stale.refreshing, undefined);

    const retry = injected.loadBalance();
    const retrying = injected.hooks.balance.getSnapshot();
    assert.equal(retrying.refreshing, true);
    assert.equal(retrying.reason, undefined);
    await retry;
    const fresh = injected.hooks.balance.getSnapshot();
    assert.equal(fresh.phase, 'ready');
    assert.equal(fresh.reason, undefined);
    assert.equal(fresh.data.balances[0].currency, 'CNY');
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('store ignores a late response after its load signal is aborted', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  const originalFetch = globalThis.fetch;
  let release;
  globalThis.fetch = () => new Promise((resolve) => {
    release = resolve;
  });
  const controller = new AbortController();
  try {
    const pending = injected.loadBalance(controller.signal);
    controller.abort();
    release({
      ok: true,
      status: 200,
      json: async () => balancePayload('USD', '10.50', '1.00', '9.50'),
    });
    await pending;
    const state = injected.hooks.balance.getSnapshot();
    assert.equal(state.phase, 'loading');
    assert.equal(state.data, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('store starts a fresh request when the previous signal was aborted', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  const originalFetch = globalThis.fetch;
  let releaseFirst;
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    if (calls === 1) {
      return new Promise((resolve) => {
        releaseFirst = resolve;
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => balancePayload('CNY', '23.41', '3.00', '20.41'),
    });
  };
  const first = new AbortController();
  const second = new AbortController();
  try {
    const oldLoad = injected.loadBalance(first.signal);
    first.abort();
    const newLoad = injected.loadBalance(second.signal);
    assert.notEqual(newLoad, oldLoad);
    await newLoad;
    assert.equal(injected.hooks.balance.getSnapshot().data.balances[0].currency, 'CNY');
    assert.equal(calls, 2);

    releaseFirst({
      ok: true,
      status: 200,
      json: async () => balancePayload('USD', '10.50', '1.00', '9.50'),
    });
    await oldLoad;
    assert.equal(injected.hooks.balance.getSnapshot().data.balances[0].currency, 'CNY');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('store maps route failures and malformed payloads to explicit reasons', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  const originalFetch = globalThis.fetch;
  const scenarios = [
    ['missing', { ok: true, status: 200, payload: { status: 'missing' } }],
    ['invalid', { ok: true, status: 200, payload: { status: 'invalid' } }],
    ['network-error', { ok: true, status: 200, payload: { status: 'network-error' } }],
    ['server-error', { ok: false, status: 500, payload: { status: 'server-error' } }],
    ['invalid-response', { ok: true, status: 200, payload: { status: 'invalid-response' } }],
    ['unavailable', { ok: false, status: 500, payload: { status: 'unavailable' } }],
    ['server-error', { ok: false, status: 502, jsonError: new Error('bad gateway') }],
    ['invalid-response', { ok: true, status: 200, jsonError: new Error('bad json') }],
    ['invalid-response', { ok: true, status: 200, payload: null }],
    ['invalid-response', { ok: true, status: 200, payload: [] }],
    ['invalid-response', { ok: true, status: 200, payload: { status: 'ok' } }],
    [
      'invalid-response',
      {
        ok: true,
        status: 200,
        payload: {
          status: 'ok',
          isAvailable: true,
          balances: [{ currency: 'CNY' }],
          updatedAt: '2026-12-30T02:30:00.000Z',
        },
      },
    ],
    [
      'invalid-response',
      {
        ok: true,
        status: 200,
        payload: {
          status: 'ok',
          isAvailable: true,
          balances: [{
            currency: 'CNY',
            totalBalance: 'abc',
            grantedBalance: '0.00',
            toppedUpBalance: '1.00',
          }],
          updatedAt: '2026-12-30T02:30:00.000Z',
        },
      },
    ],
    [
      'invalid-response',
      {
        ok: true,
        status: 200,
        payload: {
          status: 'ok',
          isAvailable: true,
          balances: [{
            currency: 'CNY',
            totalBalance: '1.00',
            grantedBalance: '0.00',
            toppedUpBalance: '1.00',
          }],
          updatedAt: 'not-a-date',
        },
      },
    ],
  ];

  try {
    for (const [reason, scenario] of scenarios) {
      globalThis.fetch = async () => ({
        ok: scenario.ok,
        status: scenario.status,
        async json() {
          if (scenario.jsonError !== undefined) throw scenario.jsonError;
          return scenario.payload;
        },
      });
      await injected.loadBalance();
      const state = injected.hooks.balance.getSnapshot();
      assert.equal(state.phase, 'error', reason);
      assert.equal(state.reason, reason);
    }

    globalThis.fetch = async () => {
      throw new Error('offline');
    };
    await injected.loadBalance();
    const offline = injected.hooks.balance.getSnapshot();
    assert.equal(offline.phase, 'error');
    assert.equal(offline.reason, 'network-error');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('store shows loading when retrying without a previous snapshot', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  const originalFetch = globalThis.fetch;
  let release;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 'network-error' }),
      };
    }
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  try {
    await injected.loadBalance();
    const failed = injected.hooks.balance.getSnapshot();
    assert.equal(failed.phase, 'error');
    assert.equal(failed.reason, 'network-error');
    const pending = injected.loadBalance();
    assert.equal(injected.hooks.balance.getSnapshot().phase, 'loading');
    release({
      ok: true,
      status: 200,
      json: async () => ({ status: 'invalid' }),
    });
    await pending;
    const retried = injected.hooks.balance.getSnapshot();
    assert.equal(retried.phase, 'error');
    assert.equal(retried.reason, 'invalid');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('store loads workspaces and keeps the last snapshot on refresh failure', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  assert.equal(typeof injected.loadWorkspaces, 'function');
  assert.equal(typeof injected.hooks.workspaces.getSnapshot, 'function');
  const originalFetch = globalThis.fetch;
  const calls = [];
  let mode = 'invalid';
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (mode === 'invalid') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 'ok',
          updatedAt: 'not-a-date',
          workspaces: [{ id: 'w1' }],
        }),
      };
    }
    if (mode === 'failure') {
      return {
        ok: false,
        status: 500,
        async json() {
          throw new Error('not json');
        },
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => workspacePayload([{
        id: 'w1',
        title: 'alpha',
        mainDirectory: '/repo/alpha',
        tokens: 42,
      }]),
    };
  };

  try {
    await injected.loadWorkspaces();
    const invalid = injected.hooks.workspaces.getSnapshot();
    assert.equal(invalid.phase, 'error');
    assert.equal(invalid.reason, 'invalid-response');
    assert.equal(calls[0].url, '/api/dsh-balance-usage/workspaces');
    assert.equal(calls[0].init.credentials, 'same-origin');
    assert.equal(calls[0].init.cache, 'no-store');
    assert.equal(calls[0].init.headers.accept, 'application/json');
    assert.deepEqual(Object.keys(calls[0].init.headers), ['accept']);

    mode = 'success';
    await injected.loadWorkspaces();
    const state = injected.hooks.workspaces.getSnapshot();
    assert.equal(state.phase, 'ready');
    assert.equal(state.data.workspaces[0].tokens, 42);

    mode = 'failure';
    await injected.loadWorkspaces();
    const failed = injected.hooks.workspaces.getSnapshot();
    assert.equal(failed.phase, 'ready');
    assert.equal(failed.reason, 'server-error');
    assert.equal(failed.data.workspaces[0].tokens, 42);
    assert.equal(failed.refreshing, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('store failures stay isolated between balance and workspaces', async () => {
  const originalFetch = globalThis.fetch;
  const run = async (failUrl) => {
    const { plugin } = createPlugin();
    const runtime = createRuntime(plugin);
    const section = runtime.find('settings.section');
    const injected = section.options.inject();
    globalThis.fetch = async (url) => {
      if (url === failUrl) {
        if (url.endsWith('/balance')) throw new Error('balance offline');
        return {
          ok: false,
          status: 500,
          async json() {
            throw new Error('workspace down');
          },
        };
      }
      if (url.endsWith('/balance')) {
        return {
          ok: true,
          status: 200,
          json: async () => balancePayload('CNY', '23.41', '3.00', '20.41'),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => workspacePayload([{
          id: 'w1',
          title: 'alpha',
          mainDirectory: '/repo/alpha',
          tokens: 42,
        }]),
      };
    };
    await Promise.all([injected.loadBalance(), injected.loadWorkspaces()]);
    globalThis.fetch = originalFetch;
    return injected;
  };

  try {
    const balanceFailed = await run('/api/dsh-balance-usage/balance');
    const failedBalance = balanceFailed.hooks.balance.getSnapshot();
    assert.equal(failedBalance.phase, 'error');
    assert.equal(failedBalance.reason, 'network-error');
    const workspaceState = balanceFailed.hooks.workspaces.getSnapshot();
    assert.equal(workspaceState.phase, 'ready');
    assert.equal(workspaceState.data.workspaces[0].tokens, 42);

    const workspaceFailed = await run('/api/dsh-balance-usage/workspaces');
    const balanceState = workspaceFailed.hooks.balance.getSnapshot();
    assert.equal(balanceState.phase, 'ready');
    assert.equal(balanceState.data.balances[0].totalBalance, '23.41');
    const failedWorkspace = workspaceFailed.hooks.workspaces.getSnapshot();
    assert.equal(failedWorkspace.phase, 'error');
    assert.equal(failedWorkspace.reason, 'server-error');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('navigation icon is decorative and uses the requested size', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const icon = runtime.find('settings.section.icon');
  const tree = icon.component({ size: 16, active: true });

  assert.equal(tree.type, 'svg');
  assert.equal(tree.props.width, 16);
  assert.equal(tree.props.height, 16);
  assert.equal(tree.props.viewBox, '0 0 36 36');
  assert.equal(tree.props['aria-hidden'], true);
  assert.equal(tree.props.focusable, false);
  assert.equal(tree.children.length, 2);
});

test('page uses host theme tokens and native control interaction states', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const page = renderSection(runtime, section, {
    phase: 'ready',
    data: balancePayload('CNY', '23.41', '3.00', '20.41'),
  }, {
    workspaceState: {
      phase: 'ready',
      data: workspacePayload([{
        id: 'w1',
        title: 'alpha',
        mainDirectory: '/repo/alpha',
        tokens: 42,
      }]),
    },
  });

  const styleNodes = findNodes(page, 'style');
  assert.equal(styleNodes.length, 1);
  const css = styleNodes[0].props.dangerouslySetInnerHTML.__html;
  for (const token of [
    '--dsw-alias-label-primary',
    '--dsw-alias-label-secondary',
    '--dsw-alias-label-tertiary',
    '--dsw-alias-border-l2',
    '--dsw-alias-border-l3',
    '--dsw-alias-settings-card-fill',
    '--dsw-alias-settings-card-stroke',
    '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
    '--dsw-alias-state-business-primary',
    '--dsw-alias-interactive-bg-hover',
    '--dsw-alias-interactive-bg-active',
    '--dsw-radius-sm',
    '--dsw-radius-xl',
    '--dsw-focus-ring-width',
    '--dsh-hairline-width',
  ]) {
    assert.ok(css.includes(token), token);
  }
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/iu);
  assert.doesNotMatch(css, /\b(?:rgb|rgba|hsl|hsla|oklch)\(/u);
  assert.doesNotMatch(css, /!important/u);
  assert.match(css, /@media \(hover: hover\)/u);
  assert.match(css, /\.bu-button:focus-visible/u);
  assert.match(css, /\.bu-status-region:focus-visible/u);
  assert.match(css, /\.bu-button\[aria-disabled='true'\]/u);
  assert.match(css, /\.bu-status::before/u);
  assert.match(css, /\.bu-status-available::before/u);
  assert.match(css, /\.bu-status-insufficient::before/u);
  assert.match(css, /\.bu-status \{[^}]*color: var\(--dsw-alias-label-primary\);/u);
  assert.match(
    css,
    /\.bu-status-available::before \{[^}]*background: var\(--dsw-alias-state-success-primary\);/u,
  );
  assert.match(
    css,
    /\.bu-status-insufficient::before \{[^}]*background: var\(--dsw-alias-state-warn-primary\);/u,
  );
  assert.match(css, /\.bu-workspace-row:last-child/u);

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '刷新');
  assert.ok(refresh);
  assert.equal(refresh.props.className, 'bu-button');
  assert.equal(refresh.props['aria-label'], undefined);
  assert.equal(refresh.props['aria-disabled'], false);
  assert.equal(refresh.props['aria-busy'], false);
  assert.equal(refresh.props.tabIndex, undefined);

  const sections = findNodes(page, 'section');
  assert.equal(sections.length, 2);
  assert.deepEqual(
    sections.map((node) => node.props['aria-label']),
    ['API 余额', '工作区用量'],
  );
});

test('refresh and retry expose localized accessible names and busy semantics', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const busyPage = renderSection(runtime, section, {
    phase: 'ready',
    data: balancePayload('CNY', '23.41', '3.00', '20.41'),
    refreshing: true,
  }, {
    workspaceState: { phase: 'ready', data: workspacePayload([]) },
  });

  const refresh = findNodes(busyPage, 'button')
    .find((node) => collectText(node) === '刷新中…');
  assert.ok(refresh);
  assert.equal(refresh.props.className, 'bu-button');
  assert.equal(refresh.props['aria-label'], undefined);
  assert.equal(refresh.props['aria-disabled'], true);
  assert.equal(refresh.props['aria-busy'], true);
  const busyStatuses = findNodes(busyPage, 'div')
    .filter((node) => node.props.role === 'status');
  assert.equal(busyStatuses.length, 2);
  assert.equal(busyStatuses[0].props['aria-busy'], true);
  assert.equal(busyStatuses[1].props['aria-busy'], false);
  assert.equal(busyStatuses[0].props.tabIndex, -1);

  const errorPage = renderSection(runtime, section, {
    phase: 'error',
    reason: 'missing',
  }, {
    workspaceState: { phase: 'loading' },
  });
  const retry = findNodes(errorPage, 'button')
    .find((node) => collectText(node) === '重试');
  assert.ok(retry);
  assert.equal(retry.props.type, 'button');
  assert.equal(retry.props.className, 'bu-button');
  assert.equal(retry.props['aria-label'], '重试读取 API 余额');
  assert.equal(retry.props.tabIndex, undefined);
  const errorStatuses = findNodes(errorPage, 'div')
    .filter((node) => node.props.role === 'status');
  assert.equal(errorStatuses[0].props['aria-busy'], false);
  assert.equal(errorStatuses[1].props['aria-busy'], true);

  runtime.setLocale('en');
  const englishPage = renderSection(runtime, section, {
    phase: 'error',
    reason: 'missing',
  }, {
    workspaceState: { phase: 'ready', data: workspacePayload([]) },
  });
  const englishRetry = findNodes(englishPage, 'button')
    .find((node) => collectText(node) === 'Retry');
  const englishRefresh = findNodes(englishPage, 'button')
    .find((node) => collectText(node) === 'Refresh');
  assert.ok(englishRetry);
  assert.ok(englishRefresh);
  assert.equal(englishRetry.props['aria-label'], 'Retry loading the API balance');
  assert.equal(englishRefresh.props['aria-label'], undefined);
});

test('uses singular English copy for a single token', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  runtime.setLocale('en');
  const section = runtime.find('settings.section');
  const page = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: {
      phase: 'ready',
      data: workspacePayload([{
        id: 'w1',
        title: 'single',
        mainDirectory: '/repo/single',
        tokens: 1,
      }]),
    },
  });

  const text = collectText(page);
  assert.match(text, /1 token(?!s)/u);
  assert.equal(text.includes('1 tokens'), false);
});

test('every visible string resolves through the registered locale dictionaries', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const dictionaries = runtime.dictionaries.get('balanceUsage');
  const readyBalance = ({ data = {}, ...state } = {}) => ({
    phase: 'ready',
    data: {
      ...balancePayload('CNY', '23.41', '3.00', '20.41'),
      ...data,
    },
    ...state,
  });
  const scenarios = [
    {
      balance: { phase: 'loading' },
      workspaces: { phase: 'loading' },
    },
    {
      balance: readyBalance(),
      workspaces: {
        phase: 'ready',
        data: workspacePayload([
          {
            id: 'w1',
            title: 'alpha',
            mainDirectory: '/repo/alpha',
            tokens: 42,
          },
          {
            id: 'w2',
            title: 'single',
            mainDirectory: '/repo/single',
            tokens: 1,
          },
        ]),
      },
    },
    {
      balance: readyBalance({ data: { isAvailable: false, balances: [] } }),
      workspaces: { phase: 'ready', data: workspacePayload([]) },
    },
    {
      balance: readyBalance({ refreshing: true, reason: 'network-error' }),
      workspaces: {
        phase: 'ready',
        data: workspacePayload([{
          id: 'w1',
          title: 'missing',
          mainDirectory: '/repo/missing',
          tokens: null,
        }]),
        refreshing: true,
        reason: 'server-error',
      },
    },
    {
      balance: { phase: 'error', reason: 'unavailable' },
      workspaces: { phase: 'error', reason: 'unavailable' },
    },
  ];
  for (const reason of [
    'missing',
    'invalid',
    'network-error',
    'server-error',
    'invalid-response',
    'something-new',
  ]) {
    scenarios.push({
      balance: { phase: 'error', reason },
      workspaces: { phase: 'loading' },
    });
  }

  for (const locale of ['zh', 'en']) {
    runtime.setLocale(locale);
    const dictionary = dictionaries[locale];
    const used = new Set();
    const missing = [];
    const t = (key, params) => {
      used.add(key);
      let text = dictionary[key];
      if (text === undefined) {
        missing.push(key);
        return `MISSING:${key}`;
      }
      if (params !== undefined) {
        for (const [name, value] of Object.entries(params)) {
          text = text.split(`{${name}}`).join(String(value));
        }
      }
      return text;
    };
    assert.equal(section.options.label(), dictionary.nav);
    used.add('nav');
    for (const scenario of scenarios) {
      const page = section.component({
        t,
        useBalance: (selector) => selector(scenario.balance),
        useWorkspaces: (selector) => selector(scenario.workspaces),
        loadBalance: async () => {},
        loadWorkspaces: async () => {},
      });
      const text = collectText(page);
      assert.equal(text.includes('MISSING:'), false, `${locale}: ${text}`);
      assert.doesNotMatch(text, /\b(?:balance|workspace)\.[a-z]/u, locale);
    }
    assert.deepEqual(missing, []);
    assert.deepEqual([...used].sort(), Object.keys(dictionary).sort());
  }
});

test('client never resolves credentials or uses persistent storage', () => {
  const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
  for (const token of [
    'deepseekAuth',
    'credentialStatus',
    'authorization',
    'Bearer',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'console.',
  ]) {
    assert.equal(source.includes(token), false, token);
  }
});

test('bundle manifest, patch, and display resources are complete', async () => {
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.engines.dsh, '^0.4.0-rc.2');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.client.immediately, true);
  assert.ok(manifest.exports['.']);
  assert.ok(manifest.exports['./client']);
  assert.ok(manifest.exports['./locale/*.json']);
  assert.ok(manifest.exports['./icon']);
  assert.ok(manifest.exports['./package.json']);
  assert.ok(manifest.files.includes('icon.svg'));
  assert.ok(manifest.files.includes('host'));

  const patch = fs.readFileSync(path.join(root, manifest.dsh.bundle.patch), 'utf8');
  assert.match(patch, /^- insert:/);
  assert.match(patch, /id: balance-usage/);
  assert.match(patch, /name: '@local\/dsh-balance-usage'/);

  for (const locale of ['zh', 'en']) {
    const meta = JSON.parse(
      fs.readFileSync(path.join(root, 'locale', `${locale}.json`), 'utf8'),
    ).meta;
    assert.ok(meta.title);
    assert.ok(meta.description);
  }

  const icon = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
  assert.match(icon, /<svg/);
  assert.ok(Buffer.byteLength(icon, 'utf8') <= 256 * 1024);

  const host = await import(pathToFileURL(path.join(root, 'index.js')).href);
  assert.equal(typeof host.apply, 'function');
});
