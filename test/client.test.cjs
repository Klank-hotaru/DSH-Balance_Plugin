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
  const stateSlots = [];
  let useStateCursor = 0;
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
    useState(initial) {
      const index = useStateCursor;
      useStateCursor += 1;
      if (!Object.hasOwn(stateSlots, index)) stateSlots[index] = initial;
      return [stateSlots[index], (next) => {
        stateSlots[index] = typeof next === 'function' ? next(stateSlots[index]) : next;
      }];
    },
  };
  const plugin = definition.factory((name) => {
    assert.equal(name, 'react');
    return React;
  });
  plugin.beginRender = () => {
    useStateCursor = 0;
  };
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
    beginRender: plugin.beginRender,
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
  if (Array.isArray(node)) return node.map(collectText).filter(Boolean).join(' ');
  if (node !== null && typeof node === 'object' && Array.isArray(node.children)) {
    return node.children.map(collectText).filter(Boolean).join(' ');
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
  const { workspaceState, activityState, ...rest } = props;
  const effectiveWorkspaceState = workspaceState ?? { phase: 'loading' };
  const effectiveActivityState = activityState ?? {
    phase: 'ready',
    data: activityPayload([]),
  };
  runtime.beginRender();
  return section.component({
    t: runtime.locale.bind('balanceUsage'),
    useBalance: (selector) => selector(state),
    useWorkspaces: (selector) => selector(effectiveWorkspaceState),
    useActivity: (selector) => selector(effectiveActivityState),
    loadBalance: async () => {},
    loadWorkspaces: async () => {},
    loadActivity: async () => {},
    ...rest,
  });
}

function findWorkspaceSort(page) {
  return findNodes(page, 'button')
    .find((node) => node.props.className === 'bu-workspace-sort-trigger');
}

function findWorkspaceDisplayToggle(page) {
  return findNodes(page, 'button')
    .find((node) => node.props.className === 'bu-button bu-workspace-display-toggle');
}

function findWorkspaceExpandToggle(page) {
  return findNodes(page, 'button')
    .find((node) => node.props.className === 'bu-button bu-workspace-expand-toggle');
}

function findWorkspaceSortOptions(page) {
  return findNodes(page, 'button')
    .filter((node) => node.props.className === 'bu-workspace-sort-option');
}

function findWorkspaceSortOption(page, value) {
  return findWorkspaceSortOptions(page)
    .find((node) => node.props['data-workspace-sort'] === value);
}

function selectedWorkspaceSort(page) {
  return findWorkspaceSortOptions(page)
    .find((node) => node.props['aria-pressed'] === true)
    ?.props['data-workspace-sort'];
}

function workspaceRows(page) {
  return findNodes(page, 'li');
}

function workspaceRowTitles(page) {
  return workspaceRows(page).map((row) => collectText(
    findNodes(row, 'span')
      .find((node) => node.props.className === 'bu-workspace-name'),
  ));
}

function workspaceTokenValues(page) {
  return workspaceRows(page).flatMap((row) => findNodes(row, 'span')
    .filter((node) => node.props.className === 'bu-workspace-token-value'));
}

function workspaceTotal(page) {
  return findNodes(page, 'div')
    .find((node) => node.props.className === 'bu-workspace-total');
}

function workspaceTotalTokenValue(page) {
  return findNodes(workspaceTotal(page), 'span')
    .find((node) => node.props.className === 'bu-workspace-token-value');
}

function activityModeButton(page, value) {
  return findNodes(page, 'button')
    .find((node) => node.props['data-activity-mode'] === value);
}

function activityCells(page) {
  return findNodes(page, 'button')
    .filter((node) => node.props.className === 'bu-activity-cell');
}

function activityCell(page, date) {
  return activityCells(page)
    .find((node) => node.props['data-activity-date'] === date);
}

function activityWeeks(page) {
  return findNodes(page, 'button')
    .filter((node) => node.props.className === 'bu-activity-week-column');
}

function activityWeek(page, weekStart) {
  return activityWeeks(page)
    .find((node) => node.props['data-activity-week'] === weekStart);
}

function activityWeekCells(week) {
  return findNodes(week, 'span')
    .filter((node) => node.props.className === 'bu-activity-week-cell');
}

function activityWeekLitCount(week) {
  return activityWeekCells(week)
    .filter((cell) => cell.props['data-lit'] === 'true').length;
}

function activityYearStepButton(page, step) {
  return findNodes(page, 'button')
    .find((node) => node.props['data-activity-year-step'] === String(step));
}

function activityTooltip(page) {
  return findNodes(page, 'div')
    .find((node) => node.props.role === 'tooltip');
}

function testDateKey(date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function firstMondayOfYear(year) {
  let date = new Date(Date.UTC(year, 0, 1));
  while (date.getUTCDay() !== 1) date = new Date(date.getTime() + 86_400_000);
  return date;
}

function daysInYear(year) {
  return ((Date.UTC(year, 11, 31) - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
}

function calendarWeekCount(year) {
  const first = new Date(Date.UTC(year, 0, 1));
  const last = new Date(Date.UTC(year, 11, 31));
  const start = first.getTime() - (((first.getUTCDay() + 6) % 7) * 86_400_000);
  const end = last.getTime() + ((6 - ((last.getUTCDay() + 6) % 7)) * 86_400_000);
  return (((end - start) / 86_400_000) + 1) / 7;
}

function weekStartOfDate(date) {
  return new Date(date.getTime() - (((date.getUTCDay() + 6) % 7) * 86_400_000));
}

function selectWorkspaceSort(page, value) {
  const option = findWorkspaceSortOption(page, value);
  assert.ok(option, `workspace sort option ${value} must be rendered`);
  option.props.onClick();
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

function activityPayload(days) {
  return {
    status: 'ok',
    timeZone: 'Asia/Singapore',
    days,
    updatedAt: '2026-12-30T02:30:00.000Z',
  };
}

function workspacePreviewPayload(count = 7) {
  const names = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'];
  return workspacePayload(Array.from({ length: count }, (_, index) => {
    const title = names[index] ?? `workspace-${index + 1}`;
    return {
      id: `w${index + 1}`,
      title,
      mainDirectory: `/repo/${title}`,
      tokens: (index + 1) * 10000,
    };
  }));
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
  assert.equal(typeof injected.loadActivity, 'function');
  assert.equal(typeof injected.hooks.activity.getSnapshot, 'function');
  assert.equal(typeof injected.hooks.activity.subscribe, 'function');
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

test('places balance metadata and workspace update time in section title rows', () => {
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

  const [balanceSection, , workspaceSection] = findNodes(page, 'section');
  const balanceHeader = balanceSection.children[0];
  assert.equal(balanceHeader.props.className, 'bu-section-header');
  assert.equal(collectText(balanceHeader.children[0]), 'API 余额');
  const balanceMeta = balanceHeader.children[1];
  assert.equal(balanceMeta.props.className, 'bu-section-meta');
  assert.equal(balanceMeta.props.role, 'status');
  assert.equal(balanceMeta.props['aria-live'], 'polite');
  assert.match(collectText(balanceMeta.children[0]), /^更新于 \d{1,2}:\d{2}(?: [AP]M)?$/u);
  assert.equal(
    balanceMeta.children[1].props.className,
    'bu-status bu-status-available bu-balance-status',
  );
  assert.equal(collectText(balanceMeta.children[1]), '当前可用');
  const balanceStatusRegion = balanceSection.children[1];
  assert.equal(balanceStatusRegion.props.role, 'status');
  assert.equal(collectText(balanceStatusRegion).includes('更新于'), false);
  assert.equal(collectText(balanceStatusRegion).includes('当前可用'), false);

  const workspaceHeader = workspaceSection.children[0];
  assert.equal(workspaceHeader.props.className, 'bu-section-header');
  assert.equal(collectText(workspaceHeader.children[0]), '工作区用量');
  const workspaceMeta = workspaceHeader.children[1];
  assert.equal(workspaceMeta.props.className, 'bu-section-meta');
  assert.equal(workspaceMeta.props.role, 'status');
  assert.equal(workspaceMeta.props['aria-live'], 'polite');
  assert.match(collectText(workspaceMeta), /^更新于 \d{1,2}:\d{2}(?: [AP]M)?$/u);
  assert.equal(findNodes(workspaceMeta, 'button').length, 0);
  assert.equal(workspaceHeader.children[2].props.className, 'bu-workspace-controls');
  const workspaceStatusRegion = workspaceSection.children[1];
  assert.equal(workspaceStatusRegion.props.role, 'status');
  assert.equal(collectText(workspaceStatusRegion).includes('更新于'), false);

  const loadingPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'loading' },
  });
  for (const loadingSection of findNodes(loadingPage, 'section')) {
    const meta = loadingSection.children[0].children[1];
    assert.equal(meta.props.className, 'bu-section-meta');
    assert.equal(meta.props.role, 'status');
    assert.equal(meta.props['aria-live'], 'polite');
    assert.equal(meta.props.hidden, undefined);
  }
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
      .find((node) => node.props.role === 'status' && node.props.tabIndex === -1);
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
  const activitySignals = [];
  const page = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'loading' },
    activityState: { phase: 'loading' },
    loadBalance: async (signal) => {
      balanceSignals.push(signal);
    },
    loadWorkspaces: async (signal) => {
      workspaceSignals.push(signal);
    },
    loadActivity: async (signal) => {
      activitySignals.push(signal);
    },
  });

  assert.equal(effects.length, 4);
  const cleanup = effects[0]();
  assert.equal(balanceSignals.length, 1);
  assert.equal(workspaceSignals.length, 1);
  assert.equal(activitySignals.length, 1);
  assert.ok(balanceSignals[0] instanceof AbortSignal);
  assert.equal(balanceSignals[0], workspaceSignals[0]);
  assert.equal(balanceSignals[0], activitySignals[0]);
  assert.equal(balanceSignals[0].aborted, false);
  cleanup();
  assert.equal(balanceSignals[0].aborted, true);

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '加载中…');
  assert.ok(refresh);
  assert.equal(refresh.props.type, 'button');
  assert.equal(refresh.props['aria-disabled'], true);
});

test('refresh reloads balance, workspaces, and activity together', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const balanceSignals = [];
  const workspaceSignals = [];
  const activitySignals = [];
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
    loadActivity: async (signal) => {
      activitySignals.push(signal);
    },
  });

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '刷新');
  assert.ok(refresh);
  assert.equal(refresh.props['aria-disabled'], false);
  refresh.props.onClick();
  assert.equal(balanceSignals.length, 1);
  assert.equal(workspaceSignals.length, 1);
  assert.equal(activitySignals.length, 1);
});

test('refresh is ignored while a load is already running', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  let balanceLoads = 0;
  let workspaceLoads = 0;
  let activityLoads = 0;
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
    loadActivity: async () => {
      activityLoads += 1;
    },
  });

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '刷新中…');
  assert.ok(refresh);
  assert.equal(refresh.props['aria-disabled'], true);
  refresh.props.onClick();
  assert.equal(balanceLoads, 0);
  assert.equal(workspaceLoads, 0);
  assert.equal(activityLoads, 0);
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

test('renders workspaces in default order with compact tokens and duplicate-title paths', () => {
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
  assert.match(text, /12\.35M tokens/);
  assert.match(text, /3\.10M tokens/);
  assert.match(text, /0 tokens/);
  assert.match(text, /C:\\code\\docs-a/);
  assert.match(text, /C:\\code\\docs-b/);
  assert.equal(text.includes('C:\\code\\my-project'), false);
  assert.match(text, /更新于 \d{1,2}:\d{2}/);

  const rows = workspaceRows(page);
  assert.equal(rows.length, 3);
  const statusRegions = findNodes(page, 'div')
    .filter((node) => node.props.role === 'status');
  assert.ok(statusRegions.length >= 2);
  for (const region of statusRegions) {
    assert.equal(findNodes(region, 'li').length, 0);
  }
  assert.match(collectText(rows[0]), /^my-project\s+12\.35M tokens$/);
  assert.match(collectText(rows[1]), /^docs C:\\code\\docs-a 0 tokens$/);
  assert.match(collectText(rows[2]), /^docs C:\\code\\docs-b 3\.10M tokens$/);
  assert.equal(workspaceTokenValues(page)
    .every((node) => node.props.title === undefined), true);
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

test('formats compact and detailed tokens with the document locale', () => {
  const { plugin } = createPlugin('de-DE');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceState = {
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
  };
  const page = renderSection(runtime, section, { phase: 'loading' }, { workspaceState });

  assert.match(collectText(page), /12,35M tokens/);
  const [tokenValue] = workspaceTokenValues(page);
  assert.equal(collectText(tokenValue), '12,35M');
  assert.equal(tokenValue.props.title, undefined);
  findWorkspaceDisplayToggle(page).props.onClick();
  const detailedPage = renderSection(runtime, section, { phase: 'loading' }, { workspaceState });
  assert.match(collectText(detailedPage), /12\.345\.678 tokens/);
  assert.equal(collectText(workspaceTokenValues(detailedPage)[0]), '12.345.678');
});

test('formats compact token units, fixed decimals, and rounding', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const cases = [
    [9999, '9,999'],
    [10000, '10.00K'],
    [12345, '12.35K'],
    [123456, '123.46K'],
    [999999, '1.00M'],
    [1000000, '1.00M'],
    [1234567, '1.23M'],
    [1235000, '1.24M'],
    [1250000000, '1.25B'],
    [1000000000000, '1.00T'],
    [1000000000000000, '1.00P'],
    [Number.MAX_SAFE_INTEGER, '9.01P'],
  ];
  const workspaceState = {
    phase: 'ready',
    data: workspacePayload(cases.map(([tokens], index) => ({
      id: `w${index}`,
      title: `workspace-${index}`,
      mainDirectory: `/repo/${index}`,
      tokens,
    }))),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState,
  });
  const page = render();
  assert.equal(workspaceTokenValues(page).length, 5);
  findWorkspaceExpandToggle(page).props.onClick();
  const expandedPage = render();
  const tokenValues = workspaceTokenValues(expandedPage);
  assert.equal(tokenValues.length, cases.length);
  cases.forEach(([tokens, display], index) => {
    assert.equal(collectText(tokenValues[index]), display, String(tokens));
    assert.equal(tokenValues[index].props.title, undefined, String(tokens));
  });
  assert.equal(findNodes(expandedPage, 'span')
    .some((node) => node.props.className === 'bu-visually-hidden'), false);
  assert.equal(findNodes(expandedPage, 'span')
    .some((node) => node.props.title !== undefined), false);
  assert.ok(workspaceTotalTokenValue(expandedPage));
});

test('defaults to five workspaces and toggles all rows from the list footer', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceState = {
    phase: 'ready',
    data: workspacePreviewPayload(7),
  };
  const render = (state = workspaceState) => renderSection(
    runtime,
    section,
    { phase: 'loading' },
    { workspaceState: state },
  );
  const firstFive = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
  const all = [...firstFive, 'zeta', 'eta'];
  const page = render();

  assert.deepEqual(workspaceRowTitles(page), firstFive);
  assert.match(collectText(workspaceTotal(page)), /^总计用量\s+280\.00K tokens$/u);
  const results = findNodes(page, 'div')
    .find((node) => node.props.className === 'bu-workspace-results');
  assert.ok(results);
  const resultChildren = results.children.filter(
    (node) => node !== null && typeof node === 'object',
  );
  assert.equal(resultChildren.length, 2);
  assert.equal(resultChildren[0].type, 'ul');
  assert.equal(resultChildren[0].props.id, 'bu-workspace-list');
  assert.equal(resultChildren[1].props.className, 'bu-workspace-expand');

  const expand = findWorkspaceExpandToggle(page);
  assert.ok(expand);
  assert.equal(expand.props.type, 'button');
  assert.equal(expand.props['aria-expanded'], false);
  assert.equal(expand.props['aria-controls'], 'bu-workspace-list');
  assert.equal(collectText(expand), '展开');
  expand.props.onClick();

  const expandedPage = render();
  assert.deepEqual(workspaceRowTitles(expandedPage), all);
  assert.match(collectText(workspaceTotal(expandedPage)), /^总计用量\s+280\.00K tokens$/u);
  const collapse = findWorkspaceExpandToggle(expandedPage);
  assert.ok(collapse);
  assert.equal(collapse.props['aria-expanded'], true);
  assert.equal(collectText(collapse), '收起');
  collapse.props.onClick();

  const collapsedPage = render();
  assert.deepEqual(workspaceRowTitles(collapsedPage), firstFive);
  assert.equal(collectText(findWorkspaceExpandToggle(collapsedPage)), '展开');

  findWorkspaceExpandToggle(collapsedPage).props.onClick();
  const refreshingPage = render({ ...workspaceState, refreshing: true });
  assert.deepEqual(workspaceRowTitles(refreshingPage), all);
  assert.equal(collectText(findWorkspaceExpandToggle(refreshingPage)), '收起');

  const reopened = createPlugin().plugin;
  const reopenedRuntime = createRuntime(reopened);
  const reopenedSection = reopenedRuntime.find('settings.section');
  const renderReopened = (state = workspaceState) => renderSection(
    reopenedRuntime,
    reopenedSection,
    { phase: 'loading' },
    { workspaceState: state },
  );
  const reopenedPage = renderReopened();
  assert.deepEqual(workspaceRowTitles(reopenedPage), firstFive);
  assert.equal(collectText(findWorkspaceExpandToggle(reopenedPage)), '展开');

  const fivePage = renderReopened({
    phase: 'ready',
    data: workspacePreviewPayload(5),
  });
  assert.deepEqual(workspaceRowTitles(fivePage), firstFive);
  assert.equal(findWorkspaceExpandToggle(fivePage), undefined);

  reopenedRuntime.setLocale('en');
  const englishPage = renderReopened();
  assert.equal(collectText(findWorkspaceExpandToggle(englishPage)), 'Expand');
  findWorkspaceExpandToggle(englishPage).props.onClick();
  assert.equal(
    collectText(findWorkspaceExpandToggle(renderReopened())),
    'Collapse',
  );
});

test('applies the active sort and display mode to the five-workspace preview', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceState = {
    phase: 'ready',
    data: workspacePreviewPayload(7),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState,
  });
  const page = render();

  selectWorkspaceSort(page, 'tokens-descending');
  const descendingPage = render();
  assert.deepEqual(
    workspaceRowTitles(descendingPage),
    ['eta', 'zeta', 'epsilon', 'delta', 'gamma'],
  );
  assert.match(collectText(workspaceTotal(descendingPage)), /^总计用量\s+280\.00K tokens$/u);
  assert.equal(findWorkspaceExpandToggle(descendingPage).props['aria-expanded'], false);
  assert.equal(collectText(findWorkspaceExpandToggle(descendingPage)), '展开');

  findWorkspaceDisplayToggle(descendingPage).props.onClick();
  const detailedPage = render();
  assert.deepEqual(
    workspaceTokenValues(detailedPage).map(collectText),
    ['70,000', '60,000', '50,000', '40,000', '30,000'],
  );
  assert.equal(collectText(workspaceTotalTokenValue(detailedPage)), '280,000');
  assert.equal(workspaceRows(detailedPage).length, 5);

  findWorkspaceExpandToggle(detailedPage).props.onClick();
  const expandedDetailedPage = render();
  assert.deepEqual(
    workspaceRowTitles(expandedDetailedPage),
    ['eta', 'zeta', 'epsilon', 'delta', 'gamma', 'beta', 'alpha'],
  );
  assert.equal(workspaceTokenValues(expandedDetailedPage).length, 7);
  assert.equal(collectText(workspaceTotalTokenValue(expandedDetailedPage)), '280,000');
});

test('shows total usage across every workspace and keeps it independent of sorting', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceState = {
    phase: 'ready',
    data: workspacePayload([
      {
        id: 'w1',
        title: 'alpha',
        mainDirectory: '/repo/alpha',
        tokens: 10000,
      },
      {
        id: 'w2',
        title: 'beta',
        mainDirectory: '/repo/beta',
        tokens: 0,
      },
      {
        id: 'w3',
        title: 'gamma',
        mainDirectory: '/repo/gamma',
        tokens: 123456789,
      },
      {
        id: 'w4',
        title: 'delta',
        mainDirectory: '/repo/delta',
        tokens: 500,
      },
    ]),
  };
  const page = renderSection(runtime, section, { phase: 'loading' }, { workspaceState });
  const total = workspaceTotal(page);
  assert.ok(total);
  assert.match(collectText(total), /^总计用量\s+123\.47M tokens$/u);
  const totalValue = workspaceTotalTokenValue(page);
  assert.equal(collectText(totalValue), '123.47M');
  assert.equal(totalValue.props.title, undefined);

  selectWorkspaceSort(page, 'tokens-descending');
  const sortedPage = renderSection(runtime, section, { phase: 'loading' }, { workspaceState });
  assert.equal(selectedWorkspaceSort(sortedPage), 'tokens-descending');
  assert.match(collectText(workspaceTotal(sortedPage)), /^总计用量\s+123\.47M tokens$/u);
  assert.equal(workspaceTotalTokenValue(sortedPage).props.title, undefined);

  const zeroPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: {
      phase: 'ready',
      data: workspacePayload([{
        id: 'zero',
        title: 'empty',
        mainDirectory: '/repo/empty',
        tokens: 0,
      }]),
    },
  });
  assert.match(collectText(workspaceTotal(zeroPage)), /^总计用量\s+0 tokens$/u);
});

test('sums available workspace tokens and skips unavailable rows', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const renderWith = (workspaces) => renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: {
      phase: 'ready',
      data: workspacePayload(workspaces),
    },
  });
  const page = renderWith([
    {
      id: 'w1',
      title: 'alpha',
      mainDirectory: '/repo/alpha',
      tokens: 42,
    },
    {
      id: 'w2',
      title: 'broken',
      mainDirectory: '/repo/broken',
      tokens: null,
    },
    {
      id: 'w3',
      title: 'gamma',
      mainDirectory: '/repo/gamma',
      tokens: 100,
    },
  ]);

  assert.match(collectText(workspaceTotal(page)), /^总计用量\s+142 tokens$/u);
  assert.equal(collectText(workspaceTotalTokenValue(page)), '142');

  const zeroPage = renderWith([
    {
      id: 'w1',
      title: 'zero',
      mainDirectory: '/repo/zero',
      tokens: 0,
    },
    {
      id: 'w2',
      title: 'broken',
      mainDirectory: '/repo/broken',
      tokens: null,
    },
  ]);
  assert.match(collectText(workspaceTotal(zeroPage)), /^总计用量\s+0 tokens$/u);

  const unavailablePage = renderWith([
    {
      id: 'w1',
      title: 'broken-a',
      mainDirectory: '/repo/broken-a',
      tokens: null,
    },
    {
      id: 'w2',
      title: 'broken-b',
      mainDirectory: '/repo/broken-b',
      tokens: null,
    },
  ]);
  assert.match(collectText(workspaceTotal(unavailablePage)), /^总计用量 暂不可用$/u);
  assert.equal(workspaceTotalTokenValue(unavailablePage), undefined);
  assert.equal(collectText(workspaceTotal(unavailablePage)).includes('0 tokens'), false);
});

test('sums large workspace totals without losing integer precision', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceState = {
    phase: 'ready',
    data: workspacePayload([
      {
        id: 'w1',
        title: 'alpha',
        mainDirectory: '/repo/alpha',
        tokens: Number.MAX_SAFE_INTEGER,
      },
      {
        id: 'w2',
        title: 'beta',
        mainDirectory: '/repo/beta',
        tokens: Number.MAX_SAFE_INTEGER,
      },
    ]),
  };
  const page = renderSection(runtime, section, { phase: 'loading' }, { workspaceState });

  const totalValue = workspaceTotalTokenValue(page);
  assert.equal(collectText(totalValue), '18.01P');
  findWorkspaceDisplayToggle(page).props.onClick();
  const detailedPage = renderSection(runtime, section, { phase: 'loading' }, { workspaceState });
  assert.equal(
    collectText(workspaceTotalTokenValue(detailedPage)),
    '18,014,398,509,481,982',
  );
});

test('toggles all workspace and total tokens between compact and detailed display', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceState = {
    phase: 'ready',
    data: workspacePayload([
      {
        id: 'w1',
        title: 'alpha',
        mainDirectory: '/repo/alpha',
        tokens: 12345678,
      },
      {
        id: 'w2',
        title: 'beta',
        mainDirectory: '/repo/beta',
        tokens: 3100000,
      },
    ]),
  };
  const render = (state = { workspaceState }) => renderSection(
    runtime,
    section,
    { phase: 'loading' },
    state,
  );
  const page = render();

  const controls = findNodes(page, 'div')
    .find((node) => node.props.className === 'bu-workspace-controls');
  assert.ok(controls);
  const controlChildren = controls.children.filter(
    (node) => node !== null && typeof node === 'object',
  );
  assert.equal(controlChildren.length, 2);
  assert.equal(controlChildren[0].props.className, 'bu-workspace-sort');
  assert.equal(
    controlChildren[1].props.className,
    'bu-button bu-workspace-display-toggle',
  );
  const toggle = findWorkspaceDisplayToggle(page);
  assert.equal(toggle.props.type, 'button');
  assert.equal(collectText(toggle), '切换显示');
  assert.equal(toggle.props['aria-pressed'], false);
  assert.deepEqual(workspaceTokenValues(page).map(collectText), ['12.35M', '3.10M']);
  assert.equal(collectText(workspaceTotalTokenValue(page)), '15.45M');
  assert.equal(findNodes(page, 'span').some((node) => node.props.title !== undefined), false);

  toggle.props.onClick();
  const detailedPage = render();
  assert.equal(findWorkspaceDisplayToggle(detailedPage).props['aria-pressed'], true);
  assert.deepEqual(
    workspaceTokenValues(detailedPage).map(collectText),
    ['12,345,678', '3,100,000'],
  );
  assert.equal(collectText(workspaceTotalTokenValue(detailedPage)), '15,445,678');
  assert.equal(findNodes(detailedPage, 'span')
    .some((node) => node.props.title !== undefined), false);

  selectWorkspaceSort(detailedPage, 'tokens-ascending');
  const sortedDetailedPage = render();
  assert.deepEqual(workspaceRowTitles(sortedDetailedPage), ['beta', 'alpha']);
  assert.deepEqual(
    workspaceTokenValues(sortedDetailedPage).map(collectText),
    ['3,100,000', '12,345,678'],
  );
  assert.equal(findWorkspaceDisplayToggle(sortedDetailedPage).props['aria-pressed'], true);

  const refreshingPage = render({
    workspaceState: { ...workspaceState, refreshing: true },
  });
  assert.deepEqual(
    workspaceTokenValues(refreshingPage).map(collectText),
    ['3,100,000', '12,345,678'],
  );
  findWorkspaceDisplayToggle(refreshingPage).props.onClick();
  const compactAgainPage = render();
  assert.equal(findWorkspaceDisplayToggle(compactAgainPage).props['aria-pressed'], false);
  assert.deepEqual(
    workspaceTokenValues(compactAgainPage).map(collectText),
    ['3.10M', '12.35M'],
  );
  assert.equal(collectText(workspaceTotalTokenValue(compactAgainPage)), '15.45M');

  const reopenedPlugin = createPlugin().plugin;
  const reopenedRuntime = createRuntime(reopenedPlugin);
  const reopenedSection = reopenedRuntime.find('settings.section');
  const reopenedPage = renderSection(reopenedRuntime, reopenedSection, { phase: 'loading' }, {
    workspaceState,
  });
  assert.equal(findWorkspaceDisplayToggle(reopenedPage).props['aria-pressed'], false);
  assert.deepEqual(workspaceTokenValues(reopenedPage).map(collectText), ['12.35M', '3.10M']);
});

test('shows the workspace total only for a ready non-empty snapshot', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const ready = (data, extras = {}) => ({ phase: 'ready', data, ...extras });
  const workspace = {
    id: 'w1',
    title: 'alpha',
    mainDirectory: '/repo/alpha',
    tokens: 42,
  };

  assert.equal(workspaceTotal(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'loading' },
  })), undefined);
  assert.equal(workspaceTotal(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready(workspacePayload([])),
  })), undefined);
  assert.equal(workspaceTotal(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'error', reason: 'unavailable' },
  })), undefined);
  assert.equal(findWorkspaceDisplayToggle(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'loading' },
  })), undefined);
  assert.equal(findWorkspaceDisplayToggle(renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready(workspacePayload([])),
  })), undefined);

  const stalePage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready(workspacePayload([workspace]), {
      refreshing: true,
      reason: 'network-error',
    }),
  });
  assert.match(collectText(workspaceTotal(stalePage)), /^总计用量\s+42 tokens$/u);
  assert.ok(findWorkspaceDisplayToggle(stalePage));
});

test('sorts workspaces by exact tokens with stable ties and unavailable rows last', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaces = [
    {
      id: 'w1',
      title: 'alpha',
      mainDirectory: '/repo/alpha',
      tokens: 1234100,
    },
    {
      id: 'w2',
      title: 'beta',
      mainDirectory: '/repo/beta',
      tokens: null,
    },
    {
      id: 'w3',
      title: 'gamma',
      mainDirectory: '/repo/gamma',
      tokens: 10000,
    },
    {
      id: 'w4',
      title: 'delta',
      mainDirectory: '/repo/delta',
      tokens: 1234000,
    },
    {
      id: 'w5',
      title: 'epsilon',
      mainDirectory: '/repo/epsilon',
      tokens: null,
    },
    {
      id: 'w6',
      title: 'zeta',
      mainDirectory: '/repo/zeta',
      tokens: 2000000,
    },
    {
      id: 'w7',
      title: 'eta',
      mainDirectory: '/repo/eta',
      tokens: 10000,
    },
    {
      id: 'w8',
      title: 'theta',
      mainDirectory: '/repo/theta',
      tokens: 500,
    },
  ];
  const originalIds = workspaces.map((workspace) => workspace.id);
  const workspaceState = (data, extras = {}) => ({
    phase: 'ready',
    data,
    ...extras,
  });
  const page = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(workspaces)),
  });

  const initialSort = findWorkspaceSort(page);
  assert.ok(initialSort);
  assert.equal(initialSort.props.type, 'button');
  assert.equal(initialSort.props['aria-expanded'], false);
  assert.equal(initialSort.props['aria-label'], '排序：默认顺序');
  assert.equal(initialSort.props['aria-controls'], 'bu-workspace-sort-panel');
  assert.equal(findNodes(page, 'select').length, 0);
  assert.deepEqual(
    findWorkspaceSortOptions(page).map((node) => ({
      value: node.props['data-workspace-sort'],
      label: collectText(node),
    })),
    [
      { value: 'default', label: '默认顺序' },
      { value: 'tokens-ascending', label: 'Token 从少到多' },
      { value: 'tokens-descending', label: 'Token 从多到少' },
    ],
  );
  const sortLabel = findNodes(page, 'span')
    .find((node) => node.props.className === 'bu-workspace-sort');
  assert.ok(sortLabel);
  assert.match(collectText(sortLabel), /排序/);
  assert.equal(selectedWorkspaceSort(page), 'default');
  assert.deepEqual(
    workspaceRowTitles(page),
    ['alpha', 'beta', 'gamma', 'delta', 'epsilon'],
  );
  const expand = findWorkspaceExpandToggle(page);
  assert.ok(expand);
  assert.equal(collectText(expand), '展开');
  expand.props.onClick();
  const expandedPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(workspaces)),
  });
  assert.deepEqual(
    workspaceRowTitles(expandedPage),
    ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'],
  );
  assert.equal(collectText(findWorkspaceExpandToggle(expandedPage)), '收起');

  selectWorkspaceSort(expandedPage, 'tokens-ascending');
  const ascendingPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(workspaces)),
  });
  assert.equal(selectedWorkspaceSort(ascendingPage), 'tokens-ascending');
  assert.deepEqual(
    workspaceRowTitles(ascendingPage),
    ['theta', 'gamma', 'eta', 'delta', 'alpha', 'zeta', 'beta', 'epsilon'],
  );
  assert.deepEqual(
    workspaceTokenValues(ascendingPage).slice(3, 5).map(collectText),
    ['1.23M', '1.23M'],
  );

  selectWorkspaceSort(ascendingPage, 'tokens-descending');
  const descendingPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(workspaces)),
  });
  assert.equal(selectedWorkspaceSort(descendingPage), 'tokens-descending');
  assert.deepEqual(
    workspaceRowTitles(descendingPage),
    ['zeta', 'alpha', 'delta', 'gamma', 'eta', 'theta', 'beta', 'epsilon'],
  );
  assert.deepEqual(workspaces.map((workspace) => workspace.id), originalIds);

  const refreshed = [
    {
      id: 'n1',
      title: 'updated-a',
      mainDirectory: '/repo/a',
      tokens: 3000000,
    },
    {
      id: 'n2',
      title: 'updated-b',
      mainDirectory: '/repo/b',
      tokens: 1000000,
    },
    {
      id: 'n3',
      title: 'updated-c',
      mainDirectory: '/repo/c',
      tokens: 5000000,
    },
  ];
  const refreshedPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(refreshed), { refreshing: true }),
  });
  assert.equal(selectedWorkspaceSort(refreshedPage), 'tokens-descending');
  assert.deepEqual(
    workspaceRowTitles(refreshedPage),
    ['updated-c', 'updated-a', 'updated-b'],
  );
  const stalePage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(refreshed), {
      reason: 'network-error',
    }),
  });
  assert.equal(selectedWorkspaceSort(stalePage), 'tokens-descending');
  assert.deepEqual(
    workspaceRowTitles(stalePage),
    ['updated-c', 'updated-a', 'updated-b'],
  );

  selectWorkspaceSort(stalePage, 'default');
  const defaultAgainPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(refreshed)),
  });
  assert.equal(selectedWorkspaceSort(defaultAgainPage), 'default');
  assert.deepEqual(
    workspaceRowTitles(defaultAgainPage),
    ['updated-a', 'updated-b', 'updated-c'],
  );

  const reopened = createPlugin().plugin;
  const reopenedRuntime = createRuntime(reopened);
  const reopenedSection = reopenedRuntime.find('settings.section');
  const reopenedPage = renderSection(reopenedRuntime, reopenedSection, { phase: 'loading' }, {
    workspaceState: workspaceState(workspacePayload(refreshed)),
  });
  assert.equal(selectedWorkspaceSort(reopenedPage), 'default');
});

test('workspace sort panel supports pointer, Escape, blur, and focus restoration', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const workspaceState = {
    phase: 'ready',
    data: workspacePayload([{
      id: 'w1',
      title: 'alpha',
      mainDirectory: '/repo/alpha',
      tokens: 42,
    }]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState,
  });
  const panelOf = (page) => findNodes(page, 'div')
    .find((node) => node.props.className === 'bu-workspace-sort-panel');
  const fieldOf = (page) => findNodes(page, 'span')
    .find((node) => node.props.className === 'bu-workspace-sort-field');

  let page = render();
  let trigger = findWorkspaceSort(page);
  assert.equal(trigger.props['aria-expanded'], false);
  assert.equal(panelOf(page).props.hidden, true);
  trigger.props.onClick();
  page = render();
  trigger = findWorkspaceSort(page);
  assert.equal(trigger.props['aria-expanded'], true);
  assert.equal(panelOf(page).props.hidden, false);
  assert.equal(trigger.props['aria-controls'], panelOf(page).props.id);

  let focusCalls = 0;
  trigger.props.ref.current = {
    focus() {
      focusCalls += 1;
    },
  };
  selectWorkspaceSort(page, 'tokens-ascending');
  assert.equal(focusCalls, 1);
  page = render();
  assert.equal(selectedWorkspaceSort(page), 'tokens-ascending');
  assert.equal(findWorkspaceSort(page).props['aria-expanded'], false);
  assert.equal(panelOf(page).props.hidden, true);

  trigger = findWorkspaceSort(page);
  trigger.props.onClick();
  page = render();
  trigger = findWorkspaceSort(page);
  const insideOption = findWorkspaceSortOption(page, 'default');
  fieldOf(page).props.onBlur({
    currentTarget: { contains: (target) => target === insideOption },
    relatedTarget: insideOption,
  });
  page = render();
  assert.equal(findWorkspaceSort(page).props['aria-expanded'], true);

  trigger = findWorkspaceSort(page);
  let escapeFocusCalls = 0;
  let escapePrevented = false;
  let escapeStopped = false;
  trigger.props.ref.current = {
    focus() {
      escapeFocusCalls += 1;
    },
  };
  fieldOf(page).props.onKeyDown({
    key: 'Escape',
    preventDefault() {
      escapePrevented = true;
    },
    stopPropagation() {
      escapeStopped = true;
    },
  });
  assert.equal(escapePrevented, true);
  assert.equal(escapeStopped, true);
  assert.equal(escapeFocusCalls, 1);
  page = render();
  assert.equal(findWorkspaceSort(page).props['aria-expanded'], false);

  trigger = findWorkspaceSort(page);
  trigger.props.onClick();
  page = render();
  fieldOf(page).props.onBlur({
    currentTarget: { contains: () => false },
    relatedTarget: null,
  });
  page = render();
  assert.equal(findWorkspaceSort(page).props['aria-expanded'], false);
  assert.equal(panelOf(page).props.hidden, true);
});

test('shows workspace sorting only when a non-empty snapshot is available', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const ready = (data, extras = {}) => ({ phase: 'ready', data, ...extras });

  const loadingPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'loading' },
  });
  assert.equal(findWorkspaceSort(loadingPage), undefined);

  const emptyPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready(workspacePayload([])),
  });
  assert.equal(findWorkspaceSort(emptyPage), undefined);

  const errorPage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: { phase: 'error', reason: 'unavailable' },
  });
  assert.equal(findWorkspaceSort(errorPage), undefined);

  const stalePage = renderSection(runtime, section, { phase: 'loading' }, {
    workspaceState: ready(workspacePayload([{
      id: 'w1',
      title: 'alpha',
      mainDirectory: '/repo/alpha',
      tokens: null,
    }]), { reason: 'network-error' }),
  });
  assert.ok(findWorkspaceSort(stalePage));
});

test('renders daily, weekly, and cumulative activity for a selected year', () => {
  const { plugin } = createPlugin('zh-CN');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const currentYear = new Date().getFullYear();
  const previousYear = currentYear - 1;
  const monday = firstMondayOfYear(previousYear);
  const tuesday = new Date(monday.getTime() + 86_400_000);
  const nextMonday = new Date(monday.getTime() + (7 * 86_400_000));
  const mondayKey = testDateKey(monday);
  const tuesdayKey = testDateKey(tuesday);
  const nextMondayKey = testDateKey(nextMonday);
  const activityState = {
    phase: 'ready',
    data: activityPayload([
      { date: mondayKey, tokens: 100 },
      { date: tuesdayKey, tokens: 50 },
      { date: nextMondayKey, tokens: 400 },
    ]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  const previousButton = activityYearStepButton(page, -1);
  assert.ok(previousButton);
  assert.equal(previousButton.props.disabled, false);
  previousButton.props.onClick();
  page = render();

  const selectedYear = findNodes(page, 'span')
    .find((node) => node.props.className === 'bu-activity-year');
  assert.equal(collectText(selectedYear), `${previousYear}年`);
  assert.equal(activityYearStepButton(page, -1).props.disabled, true);
  assert.equal(activityYearStepButton(page, 1).props.disabled, false);
  assert.equal(activityCells(page).length, daysInYear(previousYear));

  let cell = activityCell(page, mondayKey);
  assert.ok(cell);
  assert.match(cell.props['aria-label'], /100 tokens/u);
  cell.props.onMouseEnter();
  page = render();
  let tooltip = activityTooltip(page);
  assert.ok(tooltip);
  assert.match(collectText(tooltip), /100 tokens/u);

  activityModeButton(page, 'weekly').props.onClick();
  page = render();
  assert.equal(activityModeButton(page, 'weekly').props['aria-pressed'], true);
  assert.equal(activityCells(page).length, 0);
  let week = activityWeek(page, mondayKey);
  assert.ok(week);
  assert.equal(activityWeekCells(week).length, 7);
  assert.equal(activityWeekLitCount(week), 3);
  assert.equal(activityWeekLitCount(activityWeek(page, nextMondayKey)), 7);
  assert.match(week.props['aria-label'], /一周/u);
  week.props.onMouseEnter();
  page = render();
  tooltip = activityTooltip(page);
  assert.ok(tooltip);
  assert.match(collectText(tooltip), /150 tokens/u);

  activityModeButton(page, 'cumulative').props.onClick();
  page = render();
  assert.equal(activityModeButton(page, 'cumulative').props['aria-pressed'], true);
  assert.equal(activityCells(page).length, 0);
  week = activityWeek(page, mondayKey);
  assert.ok(week);
  assert.equal(activityWeekCells(week).length, 7);
  assert.equal(activityWeekLitCount(week), 2);
  week.props.onMouseEnter();
  page = render();
  tooltip = activityTooltip(page);
  assert.match(collectText(tooltip), /截至/u);
  assert.match(collectText(tooltip), /150 tokens/u);
  assert.match(collectText(tooltip), /累计总量/u);
  activityWeek(page, nextMondayKey).props.onMouseEnter();
  page = render();
  tooltip = activityTooltip(page);
  assert.match(collectText(tooltip), /550 tokens/u);
  assert.match(activityWeek(page, nextMondayKey).props['aria-label'], /550 tokens/u);
  assert.match(activityWeek(page, nextMondayKey).props['aria-label'], /截至/u);
});

test('activity heatmap keeps one tab stop and moves focus with arrow keys', () => {
  const { plugin } = createPlugin('zh-CN');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const currentYear = new Date().getFullYear();
  const previousYear = currentYear - 1;
  const startKey = `${previousYear}-01-01`;
  const targetKey = `${previousYear}-01-08`;
  const activityState = {
    phase: 'ready',
    data: activityPayload([{ date: startKey, tokens: 10 }]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  activityYearStepButton(page, -1).props.onClick();
  page = render();
  assert.equal(activityCells(page).filter((cell) => cell.props.tabIndex === 0).length, 1);
  assert.equal(activityCell(page, startKey).props.tabIndex, 0);
  assert.equal(
    findNodes(page, 'span')
      .filter((node) => node.props.className === 'bu-activity-month').length,
    12,
  );

  let prevented = false;
  activityCell(page, startKey).props.onKeyDown({
    key: 'ArrowRight',
    preventDefault() {
      prevented = true;
    },
  });
  page = render();
  assert.equal(prevented, true);
  assert.equal(activityCell(page, startKey).props.tabIndex, -1);
  assert.equal(activityCell(page, targetKey).props.tabIndex, 0);
  assert.ok(activityTooltip(page));

  activityCell(page, targetKey).props.onKeyDown({
    key: 'Escape',
    preventDefault() {},
    stopPropagation() {},
  });
  page = render();
  assert.equal(activityTooltip(page), undefined);
  assert.equal(activityCell(page, targetKey).props.tabIndex, 0);
});

test('activity tooltip follows focus after hover and reopens from a cell activation', () => {
  const { plugin } = createPlugin('zh-CN');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const currentYear = new Date().getFullYear();
  const previousYear = currentYear - 1;
  const monday = firstMondayOfYear(previousYear);
  const nextMonday = new Date(monday.getTime() + (7 * 86_400_000));
  const mondayKey = testDateKey(monday);
  const nextMondayKey = testDateKey(nextMonday);
  const activityState = {
    phase: 'ready',
    data: activityPayload([
      { date: mondayKey, tokens: 100 },
      { date: nextMondayKey, tokens: 400 },
    ]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  activityYearStepButton(page, -1).props.onClick();
  page = render();
  activityCell(page, mondayKey).props.onFocus();
  page = render();
  assert.match(collectText(activityTooltip(page)), /100 tokens/u);

  activityCell(page, nextMondayKey).props.onMouseEnter();
  page = render();
  assert.match(collectText(activityTooltip(page)), /400 tokens/u);
  activityCell(page, nextMondayKey).props.onMouseLeave();
  page = render();
  assert.match(collectText(activityTooltip(page)), /100 tokens/u);

  let stopped = false;
  activityCell(page, mondayKey).props.onKeyDown({
    key: 'Escape',
    preventDefault() {},
    stopPropagation() {
      stopped = true;
    },
  });
  page = render();
  assert.equal(stopped, true);
  assert.equal(activityTooltip(page), undefined);
  let secondPrevented = false;
  activityCell(page, mondayKey).props.onKeyDown({
    key: 'Escape',
    preventDefault() {
      secondPrevented = true;
    },
    stopPropagation() {},
  });
  assert.equal(secondPrevented, false);

  activityCell(page, mondayKey).props.onClick();
  page = render();
  assert.ok(activityTooltip(page));
});

test('weekly and cumulative activity include days outside the selected year', () => {
  const { plugin } = createPlugin('zh-CN');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const currentYear = new Date().getFullYear();
  let selectedYear = currentYear - 2;
  while (new Date(Date.UTC(selectedYear, 0, 1)).getUTCDay() === 1) {
    selectedYear -= 1;
  }
  const jan1 = new Date(Date.UTC(selectedYear, 0, 1));
  const weekStart = new Date(jan1.getTime()
    - (((jan1.getUTCDay() + 6) % 7) * 86_400_000));
  const weekStartKey = testDateKey(weekStart);
  const jan1Key = testDateKey(jan1);
  const priorKey = `${selectedYear - 2}-06-01`;
  const activityState = {
    phase: 'ready',
    data: activityPayload([
      { date: priorKey, tokens: 30 },
      { date: weekStartKey, tokens: 20 },
      { date: jan1Key, tokens: 100 },
    ]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  while (activityYearStepButton(page, -1).props.disabled === false) {
    activityYearStepButton(page, -1).props.onClick();
    page = render();
    const selected = collectText(findNodes(page, 'span')
      .find((node) => node.props.className === 'bu-activity-year'));
    if (selected === `${selectedYear}年`) break;
  }
  assert.equal(
    collectText(findNodes(page, 'span')
      .find((node) => node.props.className === 'bu-activity-year')),
    `${selectedYear}年`,
  );

  activityModeButton(page, 'weekly').props.onClick();
  page = render();
  const firstWeek = activityWeek(page, weekStartKey);
  assert.ok(firstWeek);
  assert.equal(activityWeekLitCount(firstWeek), 7);
  firstWeek.props.onMouseEnter();
  page = render();
  assert.match(collectText(activityTooltip(page)), /120 tokens/u);

  activityModeButton(page, 'cumulative').props.onClick();
  page = render();
  const cumulativeFirstWeek = activityWeek(page, weekStartKey);
  assert.ok(cumulativeFirstWeek);
  cumulativeFirstWeek.props.onMouseEnter();
  page = render();
  assert.match(collectText(activityTooltip(page)), /150 tokens/u);
});

test('weekly view lights 0-7 cells per week by the selected year maximum', () => {
  const { plugin } = createPlugin('zh-CN');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const previousYear = new Date().getFullYear() - 1;
  const firstMonday = firstMondayOfYear(previousYear);
  const values = [700, 350, 349, 200, 100, 50, 49, 0];
  const weekDates = values.map(
    (_, index) => new Date(firstMonday.getTime() + (index * 7 * 86_400_000)),
  );
  const days = [{ date: `${previousYear - 1}-01-15`, tokens: 5000 }];
  values.forEach((tokens, index) => {
    if (tokens > 0) days.push({ date: testDateKey(weekDates[index]), tokens });
  });
  const activityState = { phase: 'ready', data: activityPayload(days) };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  activityYearStepButton(page, -1).props.onClick();
  page = render();
  activityModeButton(page, 'weekly').props.onClick();
  page = render();
  assert.equal(activityCells(page).length, 0);
  assert.equal(activityWeeks(page).length, calendarWeekCount(previousYear));
  const litCounts = [7, 4, 4, 2, 1, 1, 1, 0];
  weekDates.forEach((date, index) => {
    const week = activityWeek(page, testDateKey(date));
    assert.ok(week);
    assert.equal(activityWeekCells(week).length, 7);
    assert.equal(activityWeekLitCount(week), litCounts[index]);
  });

  const partialWeek = activityWeek(page, testDateKey(weekDates[1]));
  assert.deepEqual(
    activityWeekCells(partialWeek).map((cell) => cell.props['data-lit']),
    ['false', 'false', 'false', 'true', 'true', 'true', 'true'],
  );
  partialWeek.props.onMouseEnter();
  page = render();
  const tooltip = activityTooltip(page);
  assert.match(collectText(tooltip), /350 tokens/u);
});

test('weekly view moves keyboard focus by week', () => {
  const { plugin } = createPlugin('zh-CN');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const previousYear = new Date().getFullYear() - 1;
  const jan1 = new Date(Date.UTC(previousYear, 0, 1));
  const firstWeekKey = testDateKey(weekStartOfDate(jan1));
  const nextWeekKey = testDateKey(new Date(weekStartOfDate(jan1).getTime() + (7 * 86_400_000)));
  const lastWeekKey = testDateKey(weekStartOfDate(new Date(Date.UTC(previousYear, 11, 31))));
  const activityState = {
    phase: 'ready',
    data: activityPayload([{ date: testDateKey(jan1), tokens: 10 }]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  activityYearStepButton(page, -1).props.onClick();
  page = render();
  activityModeButton(page, 'weekly').props.onClick();
  page = render();
  assert.equal(activityWeek(page, firstWeekKey).props.tabIndex, 0);

  let prevented = false;
  activityWeek(page, firstWeekKey).props.onKeyDown({
    key: 'ArrowRight',
    preventDefault() {
      prevented = true;
    },
  });
  page = render();
  assert.equal(prevented, true);
  assert.equal(activityWeek(page, nextWeekKey).props.tabIndex, 0);
  assert.ok(activityTooltip(page));

  activityWeek(page, nextWeekKey).props.onKeyDown({
    key: 'End',
    preventDefault() {},
  });
  page = render();
  assert.equal(activityWeek(page, lastWeekKey).props.tabIndex, 0);

  activityWeek(page, lastWeekKey).props.onKeyDown({
    key: 'Home',
    preventDefault() {},
  });
  page = render();
  assert.equal(activityWeek(page, firstWeekKey).props.tabIndex, 0);

  activityModeButton(page, 'cumulative').props.onClick();
  page = render();
  assert.equal(activityModeButton(page, 'cumulative').props['aria-pressed'], true);
  assert.equal(activityWeek(page, firstWeekKey).props.tabIndex, 0);
  activityWeek(page, firstWeekKey).props.onKeyDown({
    key: 'ArrowRight',
    preventDefault() {},
  });
  page = render();
  assert.equal(activityWeek(page, nextWeekKey).props.tabIndex, 0);
});

test('cumulative view uses seven-cell week bars and the latest week is full', () => {
  const { plugin } = createPlugin('zh-CN');
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const previousYear = new Date().getFullYear() - 1;
  const firstMonday = firstMondayOfYear(previousYear);
  const firstWeekKey = testDateKey(firstMonday);
  const secondWeekKey = testDateKey(new Date(firstMonday.getTime() + (14 * 86_400_000)));
  const weekAfterData = testDateKey(new Date(firstMonday.getTime() + (21 * 86_400_000)));
  const lastWeekKey = testDateKey(
    weekStartOfDate(new Date(Date.UTC(previousYear, 11, 31))),
  );
  const activityState = {
    phase: 'ready',
    data: activityPayload([
      { date: firstWeekKey, tokens: 300 },
      { date: secondWeekKey, tokens: 400 },
    ]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  activityYearStepButton(page, -1).props.onClick();
  page = render();
  activityModeButton(page, 'cumulative').props.onClick();
  page = render();
  assert.equal(activityCells(page).length, 0);
  assert.equal(activityWeeks(page).length, calendarWeekCount(previousYear));
  assert.ok(activityWeeks(page).every((week) => activityWeekCells(week).length === 7));
  assert.equal(activityWeekLitCount(activityWeek(page, firstWeekKey)), 3);
  assert.equal(activityWeekLitCount(activityWeek(page, weekAfterData)), 7);
  const latestWeek = activityWeek(page, lastWeekKey);
  assert.ok(latestWeek);
  assert.equal(activityWeekLitCount(latestWeek), 7);
  assert.match(latestWeek.props['aria-label'], /累计总量/u);
  assert.match(latestWeek.props['aria-label'], /700 tokens/u);

  activityWeek(page, firstWeekKey).props.onMouseEnter();
  page = render();
  let tooltip = activityTooltip(page);
  assert.match(collectText(tooltip), /截至/u);
  assert.match(collectText(tooltip), /累计总量/u);
  assert.match(collectText(tooltip), /300 tokens/u);
  activityWeek(page, lastWeekKey).props.onMouseEnter();
  page = render();
  tooltip = activityTooltip(page);
  assert.match(collectText(tooltip), /700 tokens/u);
});

test('current-year activity renders future days as non-interactive placeholders', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const now = new Date();
  const year = now.getFullYear();
  const todayKey = [
    year,
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  const elapsedDays = ((Date.UTC(year, now.getMonth(), now.getDate())
    - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
  const activityState = {
    phase: 'ready',
    data: activityPayload([{ date: todayKey, tokens: 7 }]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });
  let page = render();

  assert.equal(activityCells(page).length, elapsedDays);
  assert.equal(activityCell(page, todayKey).props.tabIndex, 0);
  const futureCells = findNodes(page, 'span')
    .filter((node) => node.props.className === 'bu-activity-cell bu-activity-cell-future');
  assert.equal(futureCells.length, daysInYear(year) - elapsedDays);
  assert.ok(activityCells(page).every((cell) => cell.props['data-activity-date'] <= todayKey));

  if (elapsedDays > 1) {
    activityCell(page, `${year}-01-01`).props.onFocus();
    page = render();
    assert.equal(activityCell(page, `${year}-01-01`).props.tabIndex, 0);
  }
  let prevented = false;
  activityCell(page, `${year}-01-01`).props.onKeyDown({
    key: 'End',
    preventDefault() {
      prevented = true;
    },
  });
  page = render();
  assert.equal(prevented, true);
  assert.equal(activityCell(page, todayKey).props.tabIndex, 0);

  let boundaryPrevented = false;
  activityCell(page, todayKey).props.onKeyDown({
    key: 'ArrowRight',
    preventDefault() {
      boundaryPrevented = true;
    },
  });
  assert.equal(boundaryPrevented, true);
});

test('activity colors use 15, 40, and 75 percent boundaries', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const previousYear = new Date().getFullYear() - 1;
  const dates = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((day) => `${previousYear}-01-0${day}`);
  const activityState = {
    phase: 'ready',
    data: activityPayload([
      { date: dates[0], tokens: 149 },
      { date: dates[1], tokens: 150 },
      { date: dates[2], tokens: 399 },
      { date: dates[3], tokens: 400 },
      { date: dates[4], tokens: 749 },
      { date: dates[5], tokens: 750 },
      { date: dates[6], tokens: 1000 },
    ]),
  };
  const render = () => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  let page = render();
  activityYearStepButton(page, -1).props.onClick();
  page = render();

  assert.deepEqual(
    dates.map((date) => activityCell(page, date).props['data-level']),
    ['1', '2', '2', '3', '3', '4', '4', '0'],
  );
});

test('activity chart scrolls to the latest part of the calendar after data loads', () => {
  const { plugin, effects } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const now = new Date();
  const todayKey = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  const page = renderSection(runtime, section, { phase: 'loading' }, {
    activityState: {
      phase: 'ready',
      data: activityPayload([{ date: todayKey, tokens: 7 }]),
    },
  });
  const scroll = findNodes(page, 'div')
    .find((node) => node.props.className === 'bu-activity-scroll');
  assert.ok(scroll);
  const node = {
    scrollWidth: 1000,
    clientWidth: 420,
    scrollLeft: 0,
  };
  scroll.props.ref.current = node;
  for (const effect of effects) effect();
  assert.equal(node.scrollLeft, 580);
});

test('activity section presents loading, empty, stale, and error states explicitly', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const now = new Date();
  const data = activityPayload([{
    date: `${now.getFullYear()}-01-01`,
    tokens: 12,
  }]);
  const render = (activityState) => renderSection(runtime, section, { phase: 'loading' }, {
    activityState,
  });

  const loading = render({ phase: 'loading' });
  assert.match(collectText(loading), /正在读取 Token 活动/u);
  assert.equal(activityCells(loading).length, 0);

  const empty = render({ phase: 'ready', data: activityPayload([]) });
  assert.match(collectText(empty), /暂无 Token 活动/u);
  assert.equal(activityModeButton(empty, 'daily'), undefined);
  assert.equal(activityCells(empty).length, 0);

  const refreshing = render({ phase: 'ready', data, refreshing: true });
  assert.match(collectText(refreshing), /正在刷新 Token 活动/u);
  assert.ok(activityCells(refreshing).length > 0);

  const stale = render({ phase: 'ready', data, reason: 'network-error' });
  assert.match(collectText(stale), /当前显示最近一次成功读取的 Token 活动/u);
  assert.match(collectText(stale), /暂时无法读取 Token 活动/u);
  assert.ok(activityCells(stale).length > 0);

  const failed = render({ phase: 'error', reason: 'server-error' });
  const failedText = collectText(failed);
  assert.match(failedText, /暂时无法读取 Token 活动/u);
  assert.match(failedText, /DSH 会话用量数据暂不可用/u);
  assert.equal(activityCells(failed).length, 0);
  assert.equal(activityModeButton(failed, 'daily'), undefined);
});

test('activity store sends the browser time zone and validates sorted day snapshots', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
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
          timeZone: 'UTC',
          updatedAt: '2026-12-30T02:30:00.000Z',
          days: [
            { date: '2026-01-02', tokens: 2 },
            { date: '2026-01-01', tokens: 1 },
          ],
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
      json: async () => activityPayload([{ date: '2026-01-01', tokens: 42 }]),
    };
  };

  try {
    await injected.loadActivity();
    const invalid = injected.hooks.activity.getSnapshot();
    assert.equal(invalid.phase, 'error');
    assert.equal(invalid.reason, 'invalid-response');
    const url = new URL(calls[0].url, 'http://localhost');
    assert.equal(url.pathname, '/api/dsh-balance-usage/activity');
    assert.equal(
      url.searchParams.get('tz'),
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    );
    assert.equal(calls[0].init.credentials, 'same-origin');
    assert.equal(calls[0].init.cache, 'no-store');
    assert.equal(calls[0].init.headers.accept, 'application/json');
    assert.deepEqual(Object.keys(calls[0].init.headers), ['accept']);

    mode = 'success';
    await injected.loadActivity();
    const state = injected.hooks.activity.getSnapshot();
    assert.equal(state.phase, 'ready');
    assert.equal(state.data.days[0].tokens, 42);

    mode = 'failure';
    await injected.loadActivity();
    const failed = injected.hooks.activity.getSnapshot();
    assert.equal(failed.phase, 'ready');
    assert.equal(failed.reason, 'server-error');
    assert.equal(failed.data.days[0].tokens, 42);
    assert.equal(failed.refreshing, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('activity store failures stay isolated from balance and workspaces', async () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
  const injected = section.options.inject();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(url, 'http://localhost');
    if (pathname.endsWith('/balance')) {
      return {
        ok: true,
        status: 200,
        json: async () => balancePayload('CNY', '23.41', '3.00', '20.41'),
      };
    }
    if (pathname.endsWith('/workspaces')) {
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
    }
    return {
      ok: false,
      status: 500,
      async json() {
        throw new Error('activity down');
      },
    };
  };

  try {
    await Promise.all([
      injected.loadBalance(),
      injected.loadWorkspaces(),
      injected.loadActivity(),
    ]);
    assert.equal(injected.hooks.balance.getSnapshot().phase, 'ready');
    assert.equal(injected.hooks.workspaces.getSnapshot().data.workspaces[0].tokens, 42);
    const activity = injected.hooks.activity.getSnapshot();
    assert.equal(activity.phase, 'error');
    assert.equal(activity.reason, 'server-error');
  } finally {
    globalThis.fetch = originalFetch;
  }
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
    '--dsw-alias-bg-overlay',
    '--dsw-alias-bg-layer-1',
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
  assert.match(
    css,
    /\.bu-section-header \{[^}]*display: flex;[^}]*flex-wrap: wrap;[^}]*align-items: center;/u,
  );
  assert.match(
    css,
    /\.bu-section-meta \{[^}]*display: flex;[^}]*flex: 1 1 auto;[^}]*flex-wrap: wrap;/u,
  );
  assert.match(css, /\.bu-section-header \{[^}]*margin-bottom: 10px;/u);
  assert.match(
    css,
    /\.bu-updated-at \{[^}]*white-space: nowrap;[^}]*font-variant-numeric: tabular-nums;/u,
  );
  assert.match(css, /\.bu-balance-status \{[^}]*margin-left: auto;/u);
  assert.match(
    css,
    /\.bu-status-region:not\(:empty\):not\(:last-child\) \{[^}]*margin-bottom: 10px;/u,
  );
  assert.doesNotMatch(css, /\.bu-status-region[^{}]*\{[^}]*display:\s*none;/u);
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
  assert.match(css, /\.bu-workspace-sort-trigger \{[^}]*cursor: pointer;/u);
  assert.match(css, /\.bu-workspace-sort-trigger:focus-visible/u);
  assert.match(
    css,
    /\.bu-workspace-sort-panel \{[^}]*background: var\(--dsw-alias-bg-overlay\);/u,
  );
  assert.match(css, /\.bu-workspace-sort-panel\[hidden\]/u);
  assert.match(css, /\.bu-workspace-sort-option:focus-visible/u);
  assert.match(css, /\.bu-workspace-controls \{[^}]*justify-content: flex-end;/u);
  assert.match(css, /\.bu-workspace-controls \{[^}]*margin-left: auto;/u);
  assert.match(css, /\.bu-workspace-display-toggle \{[^}]*white-space: nowrap;/u);
  assert.match(
    css,
    /\.bu-workspace-display-toggle\[aria-pressed='true'\] \{[^}]*background:/u,
  );
  assert.match(
    css,
    /\.bu-workspace-results \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: 10px;/u,
  );
  assert.match(css, /\.bu-workspace-expand \{[^}]*justify-content: center;/u);
  assert.match(css, /\.bu-workspace-expand-toggle \{[^}]*white-space: nowrap;/u);
  assert.match(
    css,
    /aria-pressed='true'\] \{[^}]*var\(--dsw-alias-interactive-bg-hover\);/u,
  );
  assert.match(
    css,
    /\.bu-workspace-total \{[^}]*background: var\(--dsw-alias-settings-card-fill\);/u,
  );
  assert.match(css, /\.bu-workspace-total \{[^}]*margin-bottom: 10px;/u);
  assert.match(css, /\.bu-workspace-total-tokens \{[^}]*font-variant-numeric: tabular-nums;/u);
  assert.match(css, /\.bu-workspace-tokens \{[^}]*display: inline-flex;/u);
  assert.match(
    css,
    /\.bu-activity-tooltip \{[^}]*position: absolute;[^}]*background: var\(--dsw-alias-bg-overlay\);/u,
  );
  assert.match(css, /\.bu-activity-scroll \{[^}]*overflow-x: auto;/u);
  assert.match(css, /\.bu-activity-mode\[aria-pressed='true'\]/u);
  assert.match(css, /\.bu-activity-cell\[data-level='4'\]/u);
  assert.match(css, /\.bu-activity-cell:focus-visible/u);
  assert.match(css, /\.bu-activity-cell-future/u);
  assert.match(css, /\.bu-activity-cell\[data-level='0'\]/u);
  assert.match(css, /\.bu-activity-help \{[^}]*clip: rect\(0 0 0 0\);/u);
  assert.match(css, /\.bu-activity-tooltip \{[^}]*width: max-content;[^}]*white-space: normal;/u);
  assert.match(css, /@media \(pointer: coarse\)/u);
  assert.match(css, /\.bu-activity-week-grid \{[^}]*grid-auto-flow: column;/u);
  assert.match(
    css,
    /\.bu-activity-week-cell\[data-lit='true'\] \{[^}]*background: var\(--dsw-alias-state-business-primary\);/u,
  );
  assert.match(css, /\.bu-activity-week-column:focus-visible/u);
  assert.match(css, /\.bu-activity-week-legend \{[^}]*text-align: right;/u);

  const refresh = findNodes(page, 'button')
    .find((node) => collectText(node) === '刷新');
  assert.ok(refresh);
  assert.equal(refresh.props.className, 'bu-button');
  assert.equal(refresh.props['aria-label'], undefined);
  assert.equal(refresh.props['aria-disabled'], false);
  assert.equal(refresh.props['aria-busy'], false);
  assert.equal(refresh.props.tabIndex, undefined);

  const sections = findNodes(page, 'section');
  assert.equal(sections.length, 3);
  assert.deepEqual(
    sections.map((node) => node.props['aria-label']),
    ['API 余额', 'Token 活动', '工作区用量'],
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
  assert.equal(busyStatuses.length, 6);
  assert.equal(busyStatuses[0].props['aria-busy'], true);
  assert.equal(busyStatuses[1].props['aria-busy'], true);
  assert.equal(busyStatuses[2].props['aria-busy'], false);
  assert.equal(busyStatuses[3].props['aria-busy'], false);
  assert.equal(busyStatuses[4].props['aria-busy'], false);
  assert.equal(busyStatuses[5].props['aria-busy'], false);
  assert.equal(busyStatuses[1].props.tabIndex, -1);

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
  assert.equal(errorStatuses[1].props['aria-busy'], false);
  assert.equal(errorStatuses[2].props['aria-busy'], false);
  assert.equal(errorStatuses[3].props['aria-busy'], false);
  assert.equal(errorStatuses[4].props['aria-busy'], true);
  assert.equal(errorStatuses[5].props['aria-busy'], true);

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
  const currentYear = new Date().getFullYear();
  const scenarios = [
    {
      balance: { phase: 'loading' },
      workspaces: { phase: 'loading' },
      activity: { phase: 'loading' },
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
      balance: readyBalance(),
      workspaces: { phase: 'ready', data: workspacePreviewPayload(7) },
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
  scenarios.push({
    balance: readyBalance(),
    workspaces: { phase: 'ready', data: workspacePayload([]) },
    activity: {
      phase: 'ready',
      data: activityPayload([
        { date: `${currentYear}-01-01`, tokens: 100 },
        { date: `${currentYear}-01-02`, tokens: 50 },
      ]),
      refreshing: true,
      reason: 'network-error',
    },
  });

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
      const activity = scenario.activity ?? {
        phase: 'ready',
        data: activityPayload([]),
      };
      const renderScenario = () => {
        runtime.beginRender();
        return section.component({
          t,
          useBalance: (selector) => selector(scenario.balance),
          useWorkspaces: (selector) => selector(scenario.workspaces),
          useActivity: (selector) => selector(activity),
          loadBalance: async () => {},
          loadWorkspaces: async () => {},
          loadActivity: async () => {},
        });
      };
      let page = renderScenario();
      let text = collectText(page);
      assert.equal(text.includes('MISSING:'), false, `${locale}: ${text}`);
      assert.doesNotMatch(text, /\b(?:balance|workspace|activity)\.[a-z]/u, locale);
      const expandButton = findWorkspaceExpandToggle(page);
      if (expandButton !== undefined) {
        assert.equal(collectText(expandButton), dictionary['workspace.expand']);
        expandButton.props.onClick();
        page = renderScenario();
        const collapseButton = findWorkspaceExpandToggle(page);
        assert.ok(collapseButton);
        assert.equal(collectText(collapseButton), dictionary['workspace.collapse']);
        text = collectText(page);
        assert.equal(text.includes('MISSING:'), false, `${locale}: ${text}`);
        assert.doesNotMatch(text, /\b(?:balance|workspace|activity)\.[a-z]/u, locale);
        collapseButton.props.onClick();
        assert.equal(
          collectText(findWorkspaceExpandToggle(renderScenario())),
          dictionary['workspace.expand'],
        );
      }
      const modeButton = (value) => findNodes(page, 'button')
        .find((node) => node.props['data-activity-mode'] === value);
      const clickMode = (value) => {
        modeButton(value).props.onClick();
        page = renderScenario();
      };
      const hoverDailyCell = () => {
        const cell = findNodes(page, 'button')
          .find((node) => node.props.className === 'bu-activity-cell'
            && node.props['data-activity-date'] !== undefined);
        assert.ok(cell);
        cell.props.onMouseEnter();
        page = renderScenario();
      };
      const hoverWeek = () => {
        const week = findNodes(page, 'button')
          .find((node) => node.props.className === 'bu-activity-week-column');
        assert.ok(week);
        week.props.onMouseEnter();
        page = renderScenario();
      };
      if (modeButton('daily') !== undefined) {
        clickMode('daily');
        hoverDailyCell();
        clickMode('weekly');
        hoverWeek();
        text = collectText(page);
        assert.equal(text.includes('MISSING:'), false, `${locale}: ${text}`);
        assert.match(text, new RegExp(dictionary['activity.mode.weekly'], 'u'));
        clickMode('cumulative');
        hoverWeek();
        text = collectText(page);
        assert.equal(text.includes('MISSING:'), false, `${locale}: ${text}`);
        assert.doesNotMatch(text, /\b(?:balance|workspace|activity)\.[a-z]/u, locale);
      }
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
