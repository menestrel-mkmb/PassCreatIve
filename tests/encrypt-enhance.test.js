const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const FILES = [
  'storage.js', 'crypto.js', 'worker.js', 'similarity.js', 'schedule.js',
  'services.js', 'services-unlock.js',
];

test('hmacSha256VerifyHex accepts valid hex in any case and rejects malformed input', async () => {
  const app = createApp(['crypto.js']);
  const key = app.sandbox.generateTokenB64();
  const signature = await app.sandbox.hmacSha256Hex(key, 'message');

  assert.equal(await app.sandbox.hmacSha256VerifyHex(key, 'message', signature), true);
  assert.equal(await app.sandbox.hmacSha256VerifyHex(key, 'message', signature.toUpperCase()), true);
  assert.equal(await app.sandbox.hmacSha256VerifyHex(key, 'other', signature), false);
  assert.equal(
    await app.sandbox.hmacSha256VerifyHex(key, 'message', signature.slice(0, 63) + (signature[63] === '0' ? '1' : '0')),
    false
  );
  assert.equal(await app.sandbox.hmacSha256VerifyHex(key, 'message', 'z'.repeat(64)), false);
  assert.equal(await app.sandbox.hmacSha256VerifyHex(key, 'message', signature.slice(0, 63)), false);
  assert.equal(await app.sandbox.hmacSha256VerifyHex(key, 'message', undefined), false);
  assert.equal(await app.sandbox.hmacSha256VerifyHex('!!!', 'message', signature), false);
});

test('parseBackupBundle rejects invalid salt, hmac, empty segments and trailing bytes', () => {
  const app = createApp(FILES);
  const len = (value) => value.length.toString(16).padStart(6, '0');
  const make = ({ vault = 'vault', meta = 'meta', fases = 'fases', suffix = '' } = {}) => (
    len(vault) + vault
    + len(meta) + meta
    + len(fases) + fases
    + 'AAAAAAAAAAAAAAAAAAAAAA=='
    + 'a'.repeat(64)
    + suffix
  );

  assert.doesNotThrow(() => app.sandbox.parseBackupBundle(make()));
  assert.throws(() => app.sandbox.parseBackupBundle(make({ vault: '' })));
  assert.throws(() => app.sandbox.parseBackupBundle(make({ meta: '' })));
  assert.throws(() => app.sandbox.parseBackupBundle(make({ fases: '' })));
  assert.throws(() => app.sandbox.parseBackupBundle(make({ suffix: 'x' })));

  const badSalt = make().slice(0, -64).slice(0, -24) + 'S'.repeat(24) + 'a'.repeat(64);
  assert.throws(() => app.sandbox.parseBackupBundle(badSalt));

  const badHmac = make().slice(0, -1) + 'z';
  assert.throws(() => app.sandbox.parseBackupBundle(badHmac));
  const shortHmac = make().slice(0, -65) + 'a'.repeat(63);
  assert.throws(() => app.sandbox.parseBackupBundle(shortHmac));
});

test('applyUnlockSuccess normalizes out-of-range KDF iterations before re-encrypting', async () => {
  const app = createApp(FILES);
  app.run("activeVaultId = 'v1'");
  app.store.set('app:v:v1:salt', 'AAAAAAAAAAAAAAAAAAAAAA==');
  const encryptArgs = [];
  app.sandbox.encryptVaultAsync = async (...args) => {
    encryptArgs.push(args);
    return 'ct';
  };
  const persisted = [];
  app.sandbox.persistVault = async (meta, writes) => persisted.push({ meta, writes });

  const meta = {
    version: 2,
    kdfIterations: 5_000_000,
    phase0: 'história',
    totalPhases: 4,
    currentStep: 0,
    lastStepChangeDate: '2026-10-01',
    createdAt: '2026-10-01',
    maxUnlockedPhase: 0,
    consecutiveFailures: 0,
    lastAttemptDate: null,
    attemptLog: [],
  };
  const vault = { stepLog: [], successfulUnlockTimestamps: [], exportToken: 'token' };

  await app.sandbox.applyUnlockSuccess(vault, 'pw', meta);

  assert.equal(meta.kdfIterations, 600_000);
  assert.equal(encryptArgs[0][3], 600_000);
  assert.equal(persisted.length, 1);
});

test('real export to import roundtrip stays valid with the hardened envelope', async () => {
  const app = createApp(FILES);
  const id = 'aaaaaaaaaaaaaaaa';
  const password = 'MinhaSenha123';
  const salt = app.sandbox.generateSalt();
  const vault = {
    stepLog: [],
    successfulUnlockTimestamps: [],
    exportToken: app.sandbox.generateTokenB64(),
  };
  const vaultCt = await app.sandbox.encryptVault(vault, password, salt, 100_000);
  const meta = {
    version: 2,
    name: 'Cofre antigo',
    kdfIterations: 100_000,
    phase0: 'história longa',
    totalPhases: 4,
    currentStep: 0,
    lastStepChangeDate: '2026-10-01',
    createdAt: '2026-10-01',
    maxUnlockedPhase: 0,
    consecutiveFailures: 0,
    lastAttemptDate: null,
    attemptLog: [],
  };
  app.store.set(`app:v:${id}:meta`, JSON.stringify(meta));
  app.store.set(`app:v:${id}:salt`, salt);
  app.store.set(`app:v:${id}:vault`, vaultCt);
  app.store.set(
    `app:v:${id}:phases_obf`,
    app.sandbox.obfuscate(JSON.stringify(['Abrev', 'MinhaSenha12X']))
  );
  app.run(`activeVaultId = ${JSON.stringify(id)}`);
  app.run(`sessionUnlocked = true; sessionPassword = ${JSON.stringify(password)}; sessionVault = ${JSON.stringify(vault)}`);

  const exported = await app.sandbox.exportBackup();
  assert.match(exported.json[id], /^v2:0186a0/);

  const imported = await app.sandbox.importBackup(exported.json[id], id, password);
  assert.match(imported.id, /^[0-9a-f]{16}$/);
  assert.equal(imported.meta.name, 'Cofre antigo');
  assert.equal(await app.sandbox.verifyVaultIntegrity(imported.id), true);
});
