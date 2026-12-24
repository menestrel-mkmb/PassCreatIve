const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, operationError } = require('./helpers');

const FILES = [
  'storage.js',
  'crypto.js',
  'similarity.js',
  'schedule.js',
  'services.js',
  'services-unlock.js',
];

function baseMeta(overrides = {}) {
  return {
    version: 2,
    kdfIterations: 750_000,
    phase0: 'história',
    totalPhases: 4,
    currentStep: 0,
    lastStepChangeDate: '2026-10-29',
    createdAt: '2026-10-01',
    maxUnlockedPhase: 0,
    consecutiveFailures: 0,
    lastAttemptDate: null,
    attemptLog: [],
    ...overrides,
  };
}

function seedVault(app, meta, intermediates, id = 'v1') {
  app.run(`activeVaultId = ${JSON.stringify(id)}`);
  app.store.set(`app:v:${id}:meta`, JSON.stringify(meta));
  app.store.set(`app:v:${id}:salt`, 'c2FsdA==');
  app.store.set(`app:v:${id}:vault`, 'Y3Q=');
  app.store.set(
    `app:v:${id}:phases_obf`,
    app.sandbox.obfuscate(JSON.stringify(intermediates))
  );
}

test('a valid password is decrypted even when an earlier phase ties the last one', async () => {
  const app = createApp(FILES);
  // Audit case: password and both phases all score 76.9%; the earlier phase
  // wins the tie. The old code refused to decrypt and locked the vault out.
  seedVault(app, baseMeta(), ['MinhaSenhaXYZ', 'MinhaSenhX1YZ']);

  const calls = [];
  app.sandbox.decryptVaultAsync = async (...args) => {
    calls.push(args);
    throw operationError();
  };

  const result = await app.sandbox.attemptCombined('MinhaSenha123');

  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], 'MinhaSenha123');
  assert.equal(calls[0][3], 750_000);
  assert.equal(result.success, false);
  assert.equal(result.close, true); // recognized as a near match, still no unlock
});

test('a failed password attempt is persisted in meta and survives a reload', async () => {
  const app = createApp(FILES);
  seedVault(app, baseMeta(), ['MinhaSenhaXYZ', 'MinhaSenhX1YZ']);
  app.sandbox.decryptVaultAsync = async () => {
    throw operationError();
  };

  await app.sandbox.attemptCombined('zzzzzzzzzzzz');

  const saved = JSON.parse(app.store.get('app:v:v1:meta'));
  assert.equal(saved.attemptLog.length, 1);
  assert.equal(saved.attemptLog[0].mode, 'unlock');
  assert.equal(saved.attemptLog[0].success, false);
  assert.equal(saved.consecutiveFailures, 1);
  assert.equal(saved.lastAttemptDate, app.sandbox.todayStr());
});

test('the final-password cap only engages after the last intermediate', async () => {
  const app = createApp(FILES);
  seedVault(app, baseMeta(), ['MinhaSenhaXYZ', 'MinhaSenhX1YZ']);
  app.sandbox.decryptVaultAsync = async () => {
    throw operationError();
  };

  const result = await app.sandbox.attemptCombined('zzzzzzzzzzzz');

  assert.equal(result.remaining, 9);
  assert.equal(result.capped, false);
});

test('applyUnlockSuccess returns the vault and merges the attempt log once', async () => {
  const app = createApp(FILES);
  app.run("activeVaultId = 'v1'");
  app.store.set('app:v:v1:salt', 'c2FsdA==');

  const encryptArgs = [];
  app.sandbox.encryptVaultAsync = async (...args) => {
    encryptArgs.push(args);
    return 'new-ciphertext';
  };
  const persisted = [];
  app.sandbox.persistVault = async (meta, writes) => {
    persisted.push({ meta, writes });
  };

  const meta = baseMeta({
    consecutiveFailures: 1,
    attemptLog: [{ date: '2026-10-29', mode: 'unlock', success: false }],
  });
  const vault = {
    stepLog: [{ date: '2026-10-01', mode: 'unlock', success: true, newStep: 1 }],
    successfulUnlockTimestamps: [],
    exportToken: 'token',
  };

  const result = await app.sandbox.applyUnlockSuccess(vault, 'pw', meta);

  assert.equal(result.vault, vault);
  assert.equal(meta.attemptLog.length, 0);
  assert.equal(vault.stepLog.length, 3); // existing + success + merged failure
  assert.equal(encryptArgs[0][3], 750_000);
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].writes.vaultRaw, 'new-ciphertext');
});

test('the attempt log is bounded', () => {
  const app = createApp(['services.js']);
  const meta = {};
  for (let i = 0; i < 60; i++) app.sandbox.pushMetaLog(meta, { i });

  assert.equal(meta.attemptLog.length, 50);
  assert.equal(meta.attemptLog[0].i, 10);
  assert.equal(meta.attemptLog[49].i, 59);
});

test('applyUnlockSuccess caps the encrypted history', async () => {
  const app = createApp(FILES);
  app.run("activeVaultId = 'v1'");
  app.store.set('app:v:v1:salt', 'c2FsdA==');
  app.sandbox.encryptVaultAsync = async () => 'ct';
  app.sandbox.persistVault = async () => {};

  const meta = baseMeta();
  const vault = {
    stepLog: Array.from({ length: 600 }, (_, i) => ({ i })),
    successfulUnlockTimestamps: Array.from({ length: 600 }, (_, i) => `t${i}`),
    exportToken: 'token',
  };

  await app.sandbox.applyUnlockSuccess(vault, 'pw', meta);

  assert.equal(vault.stepLog.length, 500);
  assert.equal(vault.successfulUnlockTimestamps.length, 500);
  assert.equal(vault.stepLog[498].i, 599);
  assert.equal(vault.stepLog[499].mode, 'unlock');
});

test('createVault stores a name and returns the new vault id', async () => {
  const app = createApp(FILES);
  app.sandbox.encryptVaultAsync = async () => 'ct';
  const persisted = [];
  app.sandbox.persistVault = async (meta, writes, id) => {
    persisted.push({ meta, writes, id });
  };

  const id = await app.sandbox.createVault(
    ['história', 'MS1', 'MinhaSenha12X', 'MinhaSenha123'],
    'Trabalho'
  );

  assert.match(id, /^[0-9a-f]{16}$/);
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].id, id);
  assert.equal(persisted[0].meta.name, 'Trabalho');
  assert.equal(persisted[0].writes.vaultRaw, 'ct');
  assert.ok(persisted[0].writes.salt);
  assert.ok(persisted[0].writes.phasesObf);
});

test('environment error in decrypt does not consume an attempt or save meta', async () => {
  const app = createApp(FILES);
  seedVault(app, baseMeta(), ['MinhaSenhaXYZ', 'MinhaSenhX1YZ']);
  app.sandbox.decryptVaultAsync = async () => {
    throw new TypeError('crypto unavailable');
  };

  await assert.rejects(
    app.sandbox.attemptCombined('MinhaSenha123'),
    (err) => err.name === 'TypeError'
  );

  assert.equal(app.sandbox.getRemainingAttempts().remaining, 10);
  const saved = JSON.parse(app.store.get('app:v:v1:meta'));
  assert.equal(saved.attemptLog.length, 0);
  assert.equal(saved.consecutiveFailures, 0);
});
