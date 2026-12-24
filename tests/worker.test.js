const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { createApp } = require('./helpers');

test('worker posts the error name so callers can classify OperationError', async () => {
  const messages = [];
  const context = {
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    self: { postMessage: (data) => messages.push(data) },
    console,
    setTimeout,
    clearTimeout,
  };
  vm.createContext(context);
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'js', 'worker.js'), 'utf8');
  vm.runInContext(source, context);
  context.vaultWorkerMain();

  const salt = Buffer.alloc(16).toString('base64');
  await context.self.onmessage({
    data: { id: 1, op: 'encrypt', vaultObj: { a: 1 }, password: 'right', saltBase64: salt, iterations: 100 },
  });
  assert.equal(messages[0].ok, true);

  await context.self.onmessage({
    data: { id: 2, op: 'decrypt', ciphertextB64: messages[0].result, password: 'wrong', saltBase64: salt, iterations: 100 },
  });
  assert.equal(messages[1].ok, false);
  assert.equal(messages[1].name, 'OperationError');
});

test('worker bridge preserves the error name and surfaces it to decryptVaultAsync', async () => {
  class FakeWorker {
    constructor() {}
    postMessage(msg) {
      setTimeout(() => {
        this.onmessage({
          data: { id: msg.id, ok: false, name: 'OperationError', error: 'wrong password' },
        });
      }, 0);
    }
  }
  const app = createApp(['crypto.js', 'worker.js'], {
    Worker: FakeWorker,
    Blob: class FakeBlob {},
    URL: { createObjectURL: () => 'blob:fake' },
  });

  await assert.rejects(
    app.sandbox.decryptVaultAsync('ct', 'pw', 'c2FsdA==', 100),
    (err) => err.name === 'OperationError' && err.message === 'wrong password'
  );
});
