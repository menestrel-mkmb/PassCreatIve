const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createApp } = require('./helpers');

const SRC = path.join(__dirname, '..', 'src');

function createThemeEnv({ stored = null, prefersLight = false, throwing = false } = {}) {
  const root = { dataset: {} };
  const meta = { attrs: {}, setAttribute(key, value) { this.attrs[key] = value; } };
  const control = { hidden: true };
  const elements = new Map([
    ['meta-theme-color', meta],
    ['theme-switch', control],
  ]);
  const inputs = {};
  for (const pref of ['light', 'dark', 'system']) {
    const input = {
      id: `theme-${pref}`,
      checked: false,
      handlers: {},
      addEventListener(type, fn) { this.handlers[type] = fn; },
    };
    inputs[pref] = input;
    elements.set(input.id, input);
  }

  const media = {
    matches: prefersLight,
    handlers: [],
    addEventListener(type, fn) { if (type === 'change') this.handlers.push(fn); },
    set(value) { this.matches = value; this.handlers.forEach((fn) => fn()); },
  };
  const windowListeners = {};
  let store = stored;
  const localStorage = throwing
    ? {
        getItem() { throw new Error('storage blocked'); },
        setItem() { throw new Error('storage blocked'); },
      }
    : {
        getItem(key) { return key === 'app:theme' ? store : null; },
        setItem(key, value) { if (key === 'app:theme') store = String(value); },
      };

  const app = createApp(['theme.js'], {
    document: {
      documentElement: root,
      getElementById(id) { return elements.get(id) || null; },
    },
    localStorage,
    matchMedia: () => media,
    getComputedStyle: () => ({
      getPropertyValue(prop) {
        return prop === '--bg' ? (root.dataset.theme === 'light' ? '#eceff4' : '#2e3440') : '';
      },
    }),
    addEventListener(type, fn) { (windowListeners[type] ||= []).push(fn); },
  });

  return {
    app,
    root,
    meta,
    control,
    inputs,
    media,
    windowListeners,
    getStored: () => store,
    setStored: (value) => { store = value; },
  };
}

test('normalizeThemePref and resolveTheme handle stored and OS values', () => {
  const app = createApp(['theme.js']);
  assert.equal(app.run("normalizeThemePref('light')"), 'light');
  assert.equal(app.run("normalizeThemePref('dark')"), 'dark');
  assert.equal(app.run("normalizeThemePref('system')"), 'system');
  assert.equal(app.run("normalizeThemePref('sepia')"), 'system');
  assert.equal(app.run("normalizeThemePref(null)"), 'system');
  assert.equal(app.run("resolveTheme('light', false)"), 'light');
  assert.equal(app.run("resolveTheme('dark', true)"), 'dark');
  assert.equal(app.run("resolveTheme('system', true)"), 'light');
  assert.equal(app.run("resolveTheme('system', false)"), 'dark');
});

test('initTheme resolves system by default, updates meta and reveals the switch', () => {
  const light = createThemeEnv({ prefersLight: true });
  light.app.run('initTheme()');
  assert.equal(light.root.dataset.theme, 'light');
  assert.equal(light.inputs.system.checked, true);
  assert.equal(light.control.hidden, false);
  assert.equal(light.meta.attrs.content, '#eceff4');

  const dark = createThemeEnv({ prefersLight: false });
  dark.app.run('initTheme()');
  assert.equal(dark.root.dataset.theme, 'dark');
  assert.equal(dark.inputs.system.checked, true);
  assert.equal(dark.meta.attrs.content, '#2e3440');
});

test('explicit stored preference overrides the OS and invalid values fall back to system', () => {
  const explicit = createThemeEnv({ stored: 'dark', prefersLight: true });
  explicit.app.run('initTheme()');
  assert.equal(explicit.root.dataset.theme, 'dark');
  assert.equal(explicit.inputs.dark.checked, true);

  const invalid = createThemeEnv({ stored: 'neon', prefersLight: true });
  invalid.app.run('initTheme()');
  assert.equal(invalid.root.dataset.theme, 'light');
  assert.equal(invalid.inputs.system.checked, true);
});

test('choosing an option applies and persists it; only system follows OS changes', () => {
  const env = createThemeEnv({ prefersLight: false });
  env.app.run('initTheme()');
  assert.equal(env.root.dataset.theme, 'dark');

  env.inputs.light.checked = true;
  env.inputs.light.handlers.change();
  assert.equal(env.root.dataset.theme, 'light');
  assert.equal(env.getStored(), 'light');
  assert.equal(env.meta.attrs.content, '#eceff4');

  env.media.set(true);
  assert.equal(env.root.dataset.theme, 'light');

  env.inputs.dark.checked = true;
  env.inputs.dark.handlers.change();
  assert.equal(env.root.dataset.theme, 'dark');
  assert.equal(env.getStored(), 'dark');

  env.media.set(false);
  env.media.set(true);
  assert.equal(env.root.dataset.theme, 'dark', 'explicit dark ignores OS changes');

  env.inputs.system.checked = true;
  env.inputs.system.handlers.change();
  assert.equal(env.getStored(), 'system');
  assert.equal(env.root.dataset.theme, 'light');
  env.media.set(false);
  assert.equal(env.root.dataset.theme, 'dark', 'system follows OS changes');
});

test('storage events sync another tab without writing or touching non-theme keys', () => {
  const env = createThemeEnv({ stored: 'light', prefersLight: false });
  env.app.run('initTheme()');
  assert.equal(env.root.dataset.theme, 'light');

  env.setStored('dark');
  env.windowListeners.storage.forEach((fn) => fn({ key: 'app:theme' }));
  assert.equal(env.root.dataset.theme, 'dark');
  assert.equal(env.inputs.dark.checked, true);
  assert.equal(env.getStored(), 'dark');

  env.setStored('light');
  env.windowListeners.storage.forEach((fn) => fn({ key: 'app:v:abc:meta' }));
  assert.equal(env.root.dataset.theme, 'dark', 'vault keys do not change the theme');
});

test('blocked localStorage keeps the switch working in memory', () => {
  const env = createThemeEnv({ prefersLight: true, throwing: true });
  assert.doesNotThrow(() => env.app.run('initTheme()'));
  assert.equal(env.root.dataset.theme, 'light');
  assert.equal(env.control.hidden, false);

  env.inputs.dark.checked = true;
  env.inputs.dark.handlers.change();
  assert.equal(env.root.dataset.theme, 'dark');
  assert.equal(env.meta.attrs.content, '#2e3440');
});

test('inline head boot resolves the theme before CSS for stored and system values', () => {
  const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
  const match = html.match(/<script>\s*([\s\S]*?)<\/script>/);
  assert.ok(match, 'inline theme boot script not found');

  function runBoot(stored, prefersLight, throws = false) {
    const documentElement = { dataset: {} };
    const context = {
      document: { documentElement },
      localStorage: {
        getItem() {
          if (throws) throw new Error('blocked');
          return stored;
        },
      },
      window: { matchMedia: () => ({ matches: prefersLight }) },
    };
    vm.runInNewContext(match[1], context);
    return documentElement.dataset.theme;
  }

  assert.equal(runBoot(null, true), 'light');
  assert.equal(runBoot(null, false), 'dark');
  assert.equal(runBoot('light', false), 'light');
  assert.equal(runBoot('dark', true), 'dark');
  assert.equal(runBoot('system', true), 'light');
  assert.equal(runBoot('bogus', false), 'dark');
  assert.equal(runBoot(null, true, true), 'light');
});
