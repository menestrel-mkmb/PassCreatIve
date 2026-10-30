const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const FILES = ['crypto.js', 'schedule.js', 'services-unlock.js'];

function len(value) {
  return value.length.toString(16).padStart(6, '0');
}

function bundle(parts, { prefix = '', salt = 'S'.repeat(24), hmac = 'h'.repeat(64) } = {}) {
  return (
    prefix +
    len(parts.vaultCt) + parts.vaultCt +
    len(parts.metaCt) + parts.metaCt +
    len(parts.fasesCt) + parts.fasesCt +
    salt +
    hmac
  );
}

const PARTS = { vaultCt: 'vault-ct', metaCt: 'meta-ct', fasesCt: 'fases-ct' };

test('legacy backups default to 600k KDF iterations', () => {
  const app = createApp(FILES);
  const parsed = app.sandbox.parseBackupBundle(bundle(PARTS));

  assert.equal(parsed.iterations, 600_000);
  assert.equal(parsed.vaultCt, PARTS.vaultCt);
  assert.equal(parsed.metaCt, PARTS.metaCt);
  assert.equal(parsed.fasesCt, PARTS.fasesCt);
});

test('v2 backups carry their KDF iterations in the header', () => {
  const app = createApp(FILES);
  const prefix = 'v2:' + (750_000).toString(16).padStart(6, '0');
  const parsed = app.sandbox.parseBackupBundle(bundle(PARTS, { prefix }));

  assert.equal(parsed.iterations, 750_000);
  assert.equal(parsed.vaultCt, PARTS.vaultCt);
});

test('malformed and weakened backup headers are rejected', () => {
  const app = createApp(FILES);

  assert.throws(() => app.sandbox.parseBackupBundle('too-short'));
  assert.throws(() => app.sandbox.parseBackupBundle(null));
  assert.throws(() =>
    app.sandbox.parseBackupBundle(bundle(PARTS, { prefix: 'v2:zzzzzz' }))
  );
  assert.throws(() =>
    app.sandbox.parseBackupBundle(
      bundle(PARTS, { prefix: 'v2:' + (1_000).toString(16).padStart(6, '0') })
    )
  );
});

test('import validation catches shape and phase-count mismatches', () => {
  const app = createApp(FILES);
  const meta = {
    phase0: 'história',
    totalPhases: 4,
    currentStep: 0,
    createdAt: '2026-10-01',
  };
  const vault = {
    stepLog: [],
    successfulUnlockTimestamps: [],
    exportToken: 'token',
  };

  app.sandbox.validateImportedData(meta, vault, ['a', 'b']);

  assert.throws(() => app.sandbox.validateImportedData(meta, vault, ['a']));
  assert.throws(() =>
    app.sandbox.validateImportedData({ ...meta, totalPhases: 99 }, vault, ['a'])
  );
  assert.throws(() =>
    app.sandbox.validateImportedData(meta, { stepLog: [] }, ['a', 'b'])
  );
  assert.throws(() =>
    app.sandbox.validateImportedData(
      meta,
      { ...vault, exportToken: '' },
      ['a', 'b']
    )
  );
});
