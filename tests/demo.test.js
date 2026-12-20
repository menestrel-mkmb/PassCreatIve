const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createApp } = require('./helpers');

const ROOT = path.resolve(__dirname, '..');
const FIXTURES = require(path.join(ROOT, 'src', 'demo', 'fixtures.js'));
const SEED_SOURCE = fs.readFileSync(path.join(ROOT, 'src', 'demo', 'seed.js'), 'utf8');

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    get length() {
      return store.size;
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

function runSeed(localStorage, template, search = '') {
  const sandbox = {
    localStorage,
    location: { search },
    window: null,
  };
  sandbox.window = sandbox;
  sandbox.window.__PASSCREATIVE_STORAGE_NAMESPACE__ = 'demo_app:';
  sandbox.window.__PASSCREATIVE_DEMO_TEMPLATE__ = template;
  vm.createContext(sandbox);
  vm.runInContext(SEED_SOURCE, sandbox, { filename: 'seed.js' });
}

const STUB_TEMPLATE = {
  'pt-BR': [
    { id: 'de0000000000000a', meta: 'meta-pt', phases_obf: 'ph-pt', salt: 'salt-pt', vault: 'vault-pt' },
  ],
  'en-US': [
    { id: 'de0000000000000b', meta: 'meta-en', phases_obf: 'ph-en', salt: 'salt-en', vault: 'vault-en' },
  ],
};

test('demo fixtures pass the app creation rules in every locale', () => {
  const app = createApp(['similarity.js']);
  const similarity = app.run('similarity');

  assert.deepEqual(Object.keys(FIXTURES).sort(), ['en-US', 'pt-BR']);
  for (const [locale, vaults] of Object.entries(FIXTURES)) {
    assert.ok(vaults.length >= 2, `${locale}: expected demo vaults`);
    for (const vault of vaults) {
      const phases = vault.phases;
      const final = phases[phases.length - 1];
      assert.match(vault.id, /^[0-9a-f]{16}$/, `${locale}/${vault.name}: id`);
      assert.ok(phases.length >= 4 && phases.length <= 11, `${locale}/${vault.name}: phase count`);
      phases.forEach((phase, i) => {
        assert.ok(phase.trim().length > 0, `${locale}/${vault.name}: phase ${i} non-empty`);
        if (i < phases.length - 1) {
          assert.equal(phase.includes(final), false, `${locale}/${vault.name}: phase ${i} must not contain final`);
        }
      });
      for (let i = 0; i < phases.length - 2; i++) {
        assert.ok(similarity(phases[i], final) < 0.8, `${locale}/${vault.name}: phase ${i} too close to final`);
      }
      assert.ok(
        similarity(phases[phases.length - 2], final) >= 0.75,
        `${locale}/${vault.name}: last intermediate must resemble final`
      );
    }
  }
});

test('seeder writes only demo_app keys and creates the template when empty', () => {
  const localStorage = createMemoryStorage({
    'app:v:1111111111111111:meta': 'real-meta',
    'app:theme': 'light',
    'app:locale': 'en-US',
  });
  runSeed(localStorage, STUB_TEMPLATE);

  assert.equal(localStorage.getItem('app:v:1111111111111111:meta'), 'real-meta');
  assert.equal(localStorage.getItem('app:theme'), 'light');
  assert.equal(localStorage.getItem('app:locale'), 'en-US');
  assert.equal(localStorage.getItem('demo_app:v:de0000000000000a:meta'), 'meta-pt');
  assert.equal(localStorage.getItem('demo_app:v:de0000000000000a:phases_obf'), 'ph-pt');
  assert.equal(localStorage.getItem('demo_app:v:de0000000000000a:salt'), 'salt-pt');
  assert.equal(localStorage.getItem('demo_app:v:de0000000000000a:vault'), 'vault-pt');
  assert.equal(localStorage.getItem('demo_app:theme'), 'dark');
  assert.equal(localStorage.getItem('demo_app:locale'), 'pt-BR');
});

test('seeder keeps existing demo data untouched and reset clears only demo keys', () => {
  const localStorage = createMemoryStorage({ 'app:v:1111111111111111:meta': 'real-meta' });
  runSeed(localStorage, STUB_TEMPLATE);
  localStorage.setItem('demo_app:v:de0000000000000a:meta', 'edited-meta');

  runSeed(localStorage, STUB_TEMPLATE);
  assert.equal(localStorage.getItem('demo_app:v:de0000000000000a:meta'), 'edited-meta');
  assert.equal(localStorage.getItem('app:v:1111111111111111:meta'), 'real-meta');

  runSeed(localStorage, STUB_TEMPLATE, '?reset=1&lang=en-US');
  assert.equal(localStorage.getItem('app:v:1111111111111111:meta'), 'real-meta');
  assert.equal(localStorage.getItem('demo_app:v:de0000000000000a:meta'), null);
  assert.equal(localStorage.getItem('demo_app:v:de0000000000000b:meta'), 'meta-en');
  assert.equal(localStorage.getItem('demo_app:locale'), 'en-US');
});

test('demo namespace prefixes vault, theme and locale keys', async () => {
  const app = createApp(
    ['storage.js', 'crypto.js', 'similarity.js', 'schedule.js', 'services.js', 'theme.js', 'i18n.js'],
    { __PASSCREATIVE_STORAGE_NAMESPACE__: 'demo_app:' }
  );

  app.sandbox.encryptVaultAsync = async () => 'ct';
  app.run("saveThemePref('light')");
  app.run("saveLocalePref('en-US')");
  const id = await app.run(`createVault([
    'História fictícia para o cofre de demonstração',
    'Abreviação fictícia um',
    'Abreviação Fictícia Dois',
    'AbreviaçãoFictíciaDois',
  ], 'Demo')`);

  assert.ok(id);
  assert.equal(app.store.get('demo_app:theme'), 'light');
  assert.equal(app.store.get('demo_app:locale'), 'en-US');
  assert.ok(app.store.has(`demo_app:v:${id}:meta`));
  for (const key of app.store.keys()) {
    assert.ok(key.startsWith('demo_app:'), `unexpected key outside demo namespace: ${key}`);
  }
});
