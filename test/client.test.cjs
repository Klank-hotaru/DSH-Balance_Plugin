'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function loadDefinition() {
  let definition;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value;
        },
      },
    },
  };
  const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });
  assert.ok(definition, 'client module must register itself');
  return definition;
}

function createPlugin() {
  const definition = loadDefinition();
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children };
    },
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
      return (key) => dictionaries.get(namespace)?.[activeLocale]?.[key] ?? key;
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

  const zhPage = section.component({ t: runtime.locale.bind('balanceUsage') });
  assert.equal(zhPage.children[0].children[0], 'API 余额与用量');
  assert.equal(zhPage.children[1].children[0], dictionaries.zh.intro);

  runtime.setLocale('en');
  assert.equal(section.options.label(), 'API balance & usage');
  const enPage = section.component({ t: runtime.locale.bind('balanceUsage') });
  assert.equal(enPage.children[0].children[0], 'API balance and usage');
  assert.equal(enPage.children[1].children[0], dictionaries.en.intro);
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
