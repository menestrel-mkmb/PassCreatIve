const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const SRC = path.resolve(__dirname, '..', 'src', 'js');
const I18N_DIR = path.resolve(__dirname, '..', 'src', 'i18n');

function readI18nCatalog() {
  const config = JSON.parse(fs.readFileSync(path.join(I18N_DIR, 'config.json'), 'utf8'));
  const messages = {};
  for (const locale of config.locales || []) {
    messages[locale] = JSON.parse(
      fs.readFileSync(path.join(I18N_DIR, `${locale}.json`), 'utf8')
    );
  }
  return { config, messages };
}

const I18N_CATALOG = readI18nCatalog();

// Loads the browser modules into a VM with just enough platform (localStorage,
// WebCrypto, base64) to exercise the real source, not a copy of it.
function createApp(files, extraGlobals = {}) {
  const store = new Map();
  let failMetaWrite = false;

  const localStorage = {
    get length() {
      return store.size;
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      if (failMetaWrite && key.endsWith(':meta')) throw new Error('quota exceeded');
      store.set(key, String(value));
    },
    removeItem: (key) => store.delete(key),
  };

  const sandbox = {
    localStorage,
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    console,
    setTimeout,
    clearTimeout,
    I18N_CONFIG: I18N_CATALOG.config,
    I18N_MESSAGES: I18N_CATALOG.messages,
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);

  // The storage namespace and i18n engine are part of the app shell in the
  // browser; load them for every module test so modules can reference them.
  const loadedFiles = ['namespace.js', ...(files.includes('i18n.js') ? files : ['i18n.js', ...files])];
  for (const file of loadedFiles) {
    const source = fs.readFileSync(path.join(SRC, file), 'utf8');
    vm.runInContext(source, sandbox, { filename: file });
  }

  return {
    sandbox,
    store,
    setMetaFailure(value) {
      failMetaWrite = value;
    },
    run(code) {
      return vm.runInContext(code, sandbox);
    },
  };
}

function operationError(message = 'The operation failed for an operation-specific reason') {
  const err = new Error(message);
  err.name = 'OperationError';
  return err;
}

module.exports = { createApp, I18N_CATALOG, operationError };
