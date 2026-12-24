const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const FILES = ['storage.js', 'crypto.js', 'similarity.js', 'schedule.js', 'services.js', 'services-unlock.js'];

function len(value) {
  return value.length.toString(16).padStart(6, '0');
}

function bundle(parts, { prefix = '', salt = 'AAAAAAAAAAAAAAAAAAAAAA==', hmac = 'a'.repeat(64) } = {}) {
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

test('import validation rejects fatal shape and phase-count mismatches', () => {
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
  app.sandbox.validateImportedData({ ...meta, name: 'Meu cofre' }, vault, ['a', 'b']);

  assert.throws(() => app.sandbox.validateImportedData(meta, vault, ['a']));
  assert.throws(() =>
    app.sandbox.validateImportedData({ ...meta, totalPhases: 99 }, vault, ['a'])
  );
  assert.throws(() =>
    app.sandbox.validateImportedData(meta, { stepLog: [] }, ['a', 'b']),
    (err) => err.code === 'backupTokenMissing'
  );
  assert.throws(() =>
    app.sandbox.validateImportedData(
      meta,
      { ...vault, exportToken: '' },
      ['a', 'b']
    )
  );
  // Name and recoverable metadata no longer block structural validation.
  assert.doesNotThrow(() =>
    app.sandbox.validateImportedData({ ...meta, name: '' }, vault, ['a', 'b'])
  );
  assert.doesNotThrow(() =>
    app.sandbox.validateImportedData(
      { ...meta, name: 'x'.repeat(61) },
      vault,
      ['a', 'b']
    )
  );
  const inspected = app.sandbox.inspectImportedData(
    { ...meta, name: 'x'.repeat(61) },
    vault,
    ['a', 'b']
  );
  assert.equal(inspected.autoName, true);
});

test('resolveImportId reuses a free id and generates one otherwise', () => {
  const app = createApp(FILES);

  assert.equal(app.sandbox.resolveImportId('aaaaaaaaaaaaaaaa'), 'aaaaaaaaaaaaaaaa');

  app.store.set('app:v:aaaaaaaaaaaaaaaa:meta', '{}');
  const collided = app.sandbox.resolveImportId('aaaaaaaaaaaaaaaa');
  assert.match(collided, /^[0-9a-f]{16}$/);
  assert.notEqual(collided, 'aaaaaaaaaaaaaaaa');

  const legacyDateKey = app.sandbox.resolveImportId('2026-10-01');
  assert.match(legacyDateKey, /^[0-9a-f]{16}$/);
});

test('exportBackup keys the bundle by the active vault id', async () => {
  const app = createApp(FILES);
  const id = 'aaaaaaaaaaaaaaaa';
  app.run(`activeVaultId = ${JSON.stringify(id)}`);
  app.store.set(`app:v:${id}:meta`, JSON.stringify({
    createdAt: '2026-10-01',
    kdfIterations: 600_000,
  }));
  app.store.set(`app:v:${id}:salt`, 'S'.repeat(24));
  app.store.set(`app:v:${id}:vault`, 'vault-ct');
  app.store.set(`app:v:${id}:phases_obf`, app.sandbox.obfuscate('[]'));
  app.run('sessionUnlocked = true; sessionPassword = "pw"; sessionVault = { exportToken: "token" }');

  app.sandbox.encryptVaultAsync = async () => 'ct';
  app.sandbox.hmacSha256Hex = async () => 'h'.repeat(64);

  const result = await app.sandbox.exportBackup();

  assert.equal(result.dataKey, id);
  assert.equal(result.createdAt, '2026-10-01');
  assert.equal(typeof result.json[id], 'string');
});

function importStubs(app, meta) {
  let call = 0;
  const vault = {
    stepLog: [],
    successfulUnlockTimestamps: [],
    exportToken: 'token',
  };
  app.sandbox.parseBackupBundle = () => ({
    vaultCt: 'v',
    metaCt: 'm',
    fasesCt: 'f',
    salt: 's',
    hmac: 'h'.repeat(64),
    iterations: 600_000,
  });
  app.sandbox.decryptVaultAsync = async () => [vault, meta, ['a', 'b']][call++];
  app.sandbox.hmacSha256VerifyHex = async () => true;
  const persisted = [];
  app.sandbox.persistVault = async (savedMeta, writes, id) => {
    persisted.push({ meta: savedMeta, writes, id });
  };
  return persisted;
}

test('importBackup reuses a free id and stores the new format', async () => {
  const app = createApp(FILES);
  const persisted = importStubs(app, {
    phase0: 'história',
    totalPhases: 4,
    currentStep: 0,
    createdAt: '2026-10-01',
  });

  const result = await app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw');

  assert.equal(result.id, 'aaaaaaaaaaaaaaaa');
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].id, 'aaaaaaaaaaaaaaaa');
  assert.match(persisted[0].meta.name, /^Cofre importado \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(persisted[0].meta.maxUnlockedPhase, 0);
});

test('importBackup generates a new id when the backup id is occupied', async () => {
  const app = createApp(FILES);
  app.store.set('app:v:aaaaaaaaaaaaaaaa:meta', '{}');
  const persisted = importStubs(app, {
    phase0: 'história',
    totalPhases: 4,
    currentStep: 0,
    createdAt: '2026-10-01',
    name: 'Cofre antigo',
  });

  const result = await app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw');

  assert.match(result.id, /^[0-9a-f]{16}$/);
  assert.notEqual(result.id, 'aaaaaaaaaaaaaaaa');
  assert.equal(persisted[0].id, result.id);
  assert.equal(persisted[0].meta.name, 'Cofre antigo');
});

test('exportBackup re-encrypts the vault when meta.kdfIterations is out of range', async () => {
  const app = createApp(FILES);
  const id = 'aaaaaaaaaaaaaaaa';
  app.run(`activeVaultId = ${JSON.stringify(id)}`);
  app.store.set(`app:v:${id}:meta`, JSON.stringify({
    createdAt: '2026-10-01',
    kdfIterations: 5_000_000,
  }));
  app.store.set(`app:v:${id}:salt`, 'S'.repeat(24));
  app.store.set(`app:v:${id}:vault`, 'old-vault-ct');
  app.store.set(`app:v:${id}:phases_obf`, app.sandbox.obfuscate('[]'));
  app.run('sessionUnlocked = true; sessionPassword = "pw"; sessionVault = { exportToken: "token" }');

  const encryptCalls = [];
  app.sandbox.encryptVaultAsync = async (...args) => {
    encryptCalls.push(args);
    return 'ct';
  };
  app.sandbox.hmacSha256Hex = async () => 'h'.repeat(64);

  const result = await app.sandbox.exportBackup();

  assert.equal(encryptCalls.length, 3);
  for (const call of encryptCalls) assert.equal(call[3], 600_000);
  assert.equal(encryptCalls[2][0].exportToken, 'token');
  assert.match(result.json[id], /^v2:0927c0/);
});
