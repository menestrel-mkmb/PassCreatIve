const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const SRC = path.resolve(__dirname, '..', 'src', 'js');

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
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);

  for (const file of files) {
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

module.exports = { createApp };
