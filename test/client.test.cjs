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
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children };
    },
    useEffect() {},
  };
  const plugin = definition.factory((name) => {
    assert.equal(name, 'react');
    return React;
  });
  return { definition, plugin };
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

function renderSection(runtime, section, state) {
  return section.component({
    t: runtime.locale.bind('balanceUsage'),
    useBalance: (selector) => selector(state),
    loadBalance: async () => {},
  });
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
  assert.equal(zhPage.children[0].children[0], 'API 余额与用量');
  const zhText = collectText(zhPage);
  assert.match(zhText, /API 余额/);
  assert.match(zhText, /正在读取 API 余额/);
  assert.match(zhText, /工作区用量尚未接入/);

  runtime.setLocale('en');
  assert.equal(section.options.label(), 'API balance & usage');
  const enPage = renderSection(runtime, section, { phase: 'loading' });
  assert.equal(enPage.children[0].children[0], 'API balance and usage');
  const enText = collectText(enPage);
  assert.match(enText, /Loading API balance/);
  assert.match(enText, /Workspace usage is not connected yet/);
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

test('shows insufficient, empty, and error balance states without fake zero values', () => {
  const { plugin } = createPlugin();
  const runtime = createRuntime(plugin);
  const section = runtime.find('settings.section');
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

  const errorText = collectText(renderSection(runtime, section, {
    phase: 'error',
    reason: 'missing',
  }));
  assert.match(errorText, /暂时无法读取 API 余额/);
});

test('store loads balance from the Host route and ignores late responses', async () => {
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
  const firstResponse = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  globalThis.fetch = (url, init) => {
    calls.push({ url, init });
    if (calls.length === 1) return firstResponse;
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        isAvailable: true,
        balances: [{
          currency: 'USD',
          totalBalance: '10.50',
          grantedBalance: '1.00',
          toppedUpBalance: '9.50',
        }],
        updatedAt: '2026-12-30T02:30:00.000Z',
      }),
    });
  };
  try {
    const firstLoad = injected.loadBalance();
    const secondLoad = injected.loadBalance();
    await secondLoad;
    releaseFirst({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        isAvailable: true,
        balances: [{
          currency: 'CNY',
          totalBalance: '23.41',
          grantedBalance: '3.00',
          toppedUpBalance: '20.41',
        }],
        updatedAt: '2026-12-30T02:30:00.000Z',
      }),
    });
    await firstLoad;

    const state = injected.hooks.balance.getSnapshot();
    assert.equal(state.phase, 'ready');
    assert.equal(state.data.balances[0].currency, 'USD');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, '/api/dsh-balance-usage/balance');
    assert.equal(calls[0].init.credentials, 'same-origin');
    assert.equal(calls[0].init.cache, 'no-store');
    assert.equal(calls[0].init.headers.accept, 'application/json');
  } finally {
    globalThis.fetch = originalFetch;
  }

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ status: 'missing' }),
  });
  try {
    await injected.loadBalance();
    const errorState = injected.hooks.balance.getSnapshot();
    assert.equal(errorState.phase, 'error');
    assert.equal(errorState.reason, 'missing');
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
