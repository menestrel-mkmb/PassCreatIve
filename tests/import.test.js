const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, operationError } = require('./helpers');

const FILES = [
  'storage.js', 'crypto.js', 'similarity.js', 'schedule.js', 'services.js', 'services-unlock.js',
];

function validVault(overrides = {}) {
  return {
    stepLog: [],
    successfulUnlockTimestamps: [],
    exportToken: 'token',
    ...overrides,
  };
}

function validMeta(overrides = {}) {
  return {
    phase0: 'história',
    totalPhases: 4,
    currentStep: 0,
    createdAt: '2026-10-01',
    name: 'Meu cofre',
    ...overrides,
  };
}

function stubPipeline(app, { vault = validVault(), meta = validMeta(), fases = ['a', 'b'], hmac = 'a'.repeat(64), verify, decrypt } = {}) {
  const calls = { decrypt: [], hmac: 0, persisted: [] };
  app.sandbox.parseBackupBundle = () => ({
    vaultCt: 'v',
    metaCt: 'm',
    fasesCt: 'f',
    salt: 's',
    hmac,
    iterations: 600_000,
  });
  app.sandbox.decryptVaultAsync = async (ct, ...rest) => {
    calls.decrypt.push(ct);
    if (decrypt) return decrypt(ct, calls.decrypt.length, ...rest);
    if (ct === 'v') return vault;
    if (ct === 'm') return meta;
    return fases;
  };
  app.sandbox.hmacSha256VerifyHex = async (key, message, signature) => {
    calls.hmac++;
    if (verify) return verify(key, message, signature);
    return true;
  };
  app.sandbox.persistVault = async (savedMeta, writes, id) => {
    calls.persisted.push({ meta: savedMeta, writes, id });
  };
  return calls;
}

test('import checks HMAC before decrypting meta/fases and before inspection', async () => {
  const app = createApp(FILES);
  const calls = stubPipeline(app, {
    vault: validVault({ stepLog: [null] }),
    meta: validMeta({ createdAt: 'garbage' }),
  });
  app.sandbox.hmacSha256VerifyHex = async () => false;

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw'),
    (err) => err.code === 'backupTampered'
  );
  assert.equal(calls.decrypt.length, 1);
  assert.deepEqual(calls.decrypt, ['v']);
  assert.equal(calls.persisted.length, 0);
});

test('import distinguishes wrong password from environment failures', async () => {
  const app = createApp(FILES);
  stubPipeline(app, {
    decrypt: async () => { throw operationError(); },
  });

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw'),
    (err) => err.code === 'backupWrongPassword'
  );

  stubPipeline(app, {
    decrypt: async () => { throw new TypeError('crypto.subtle unavailable'); },
  });
  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw'),
    (err) => err.name === 'TypeError' && !err.code
  );
});

test('post-HMAC meta decrypt failure is tampered, including swapped dataKey', async () => {
  const app = createApp(FILES);
  const calls = stubPipeline(app, {
    decrypt: async (ct) => {
      if (ct === 'v') return validVault();
      throw operationError();
    },
  });

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'bbbbbbbbbbbbbbbb', 'pw'),
    (err) => err.code === 'backupTampered'
  );
  assert.equal(calls.decrypt.length, 2);
  assert.equal(calls.persisted.length, 0);
});

test('post-HMAC environment error propagates as unexpected', async () => {
  const app = createApp(FILES);
  stubPipeline(app, {
    decrypt: async (ct) => {
      if (ct === 'v') return validVault();
      throw new TypeError('digest failed');
    },
  });

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw'),
    (err) => err.name === 'TypeError' && !err.code
  );
});

test('import requires exportToken before HMAC', async () => {
  const app = createApp(FILES);
  const calls = stubPipeline(app, {
    vault: { stepLog: [], successfulUnlockTimestamps: [] },
  });

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw'),
    (err) => err.code === 'backupTokenMissing'
  );
  assert.equal(calls.hmac, 0);
});

test('valid import decrypts vault, meta, fases in order and persists', async () => {
  const app = createApp(FILES);
  const calls = stubPipeline(app);

  const result = await app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw');

  assert.deepEqual(calls.decrypt, ['v', 'm', 'f']);
  assert.equal(calls.persisted.length, 1);
  assert.equal(result.id, 'aaaaaaaaaaaaaaaa');
  assert.equal(calls.persisted[0].meta.name, 'Meu cofre');
  assert.equal(calls.persisted[0].meta.maxUnlockedPhase, 0);
});

test('recoverable issues require allowReset and report issues', async () => {
  const app = createApp(FILES);
  const calls = stubPipeline(app, {
    meta: validMeta({ lastStepChangeDate: 'garbage', attemptLog: [null] }),
  });

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw'),
    (err) => {
      assert.equal(err.code, 'backupResetRequired');
      assert.equal(err.issues.dates.join(','), 'lastStepChangeDate');
      assert.equal(err.issues.history.join(','), 'attemptLog');
      assert.equal(err.autoName, false);
      return true;
    }
  );
  assert.equal(calls.persisted.length, 0);
});

test('allowReset recreates the vault at Step 0 with preserved phases and new identity', async () => {
  const app = createApp(FILES);
  const fases = ['Abrev', 'MinhaSenha12X'];
  const meta = validMeta({
    phase0: 'história longa sem a senha final',
    totalPhases: 4,
    createdAt: 'garbage',
    name: 'Cofre antigo',
  });
  const realPersistVault = app.sandbox.persistVault;
  stubPipeline(app, { meta, fases, vault: validVault() });
  app.sandbox.persistVault = realPersistVault;
  app.sandbox.encryptVaultAsync = async () => 'new-vault-ct';

  const result = await app.sandbox.importBackup(
    'x'.repeat(100),
    'aaaaaaaaaaaaaaaa',
    'MinhaSenha123',
    { allowReset: true }
  );

  assert.equal(result.reset, true);
  assert.match(result.id, /^[0-9a-f]{16}$/);
  assert.equal(result.meta.name, 'Cofre antigo');
  assert.equal(result.meta.currentStep, 0);
  assert.equal(result.meta.maxUnlockedPhase, 0);
  assert.equal(result.meta.attemptLog.length, 0);
  assert.equal(result.meta.createdAt, app.sandbox.todayStr());
  assert.equal(result.meta.kdfIterations, 600_000);
  const stored = JSON.parse(app.store.get(`app:v:${result.id}:meta`));
  assert.equal(stored.currentStep, 0);
  assert.equal(await app.sandbox.verifyVaultIntegrity(result.id), true);
});

test('invalid name alone imports normally with an automatic timestamp name', async () => {
  const app = createApp(FILES);
  const calls = stubPipeline(app, { meta: validMeta({ name: 'x'.repeat(61) }) });

  const result = await app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw');

  assert.match(result.meta.name, /^Cofre importado \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(calls.persisted.length, 1);
});

test('invalid name plus recoverable data resets with automatic name', async () => {
  const app = createApp(FILES);
  const fases = ['Abrev', 'MinhaSenha12X'];
  const realPersistVault = app.sandbox.persistVault;
  stubPipeline(app, {
    meta: validMeta({
      phase0: 'história longa sem a senha final',
      totalPhases: 4,
      createdAt: 'garbage',
      name: '',
    }),
    fases,
  });
  app.sandbox.persistVault = realPersistVault;
  app.sandbox.encryptVaultAsync = async () => 'new-vault-ct';

  const result = await app.sandbox.importBackup(
    'x'.repeat(100),
    'aaaaaaaaaaaaaaaa',
    'MinhaSenha123',
    { allowReset: true }
  );

  assert.equal(result.reset, true);
  assert.match(result.meta.name, /^Cofre importado \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test('fatal structure errors block without persist or reset', async () => {
  const app = createApp(FILES);
  const calls = stubPipeline(app, { meta: validMeta({ phase0: '' }) });

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw', { allowReset: true }),
    (err) => err.code === 'backupPhase0Invalid'
  );
  assert.equal(calls.persisted.length, 0);
});

test('phase errors during reset block and do not persist', async () => {
  const app = createApp(FILES);
  stubPipeline(app, {
    meta: validMeta({ phase0: 'história', totalPhases: 4, createdAt: 'garbage' }),
    fases: ['a', 'b'],
  });
  app.sandbox.encryptVaultAsync = async () => 'new-vault-ct';

  await assert.rejects(
    app.sandbox.importBackup('x'.repeat(100), 'aaaaaaaaaaaaaaaa', 'pw', { allowReset: true }),
    (err) => err.code === 'lastIntermediateSimilarity' || err.code === 'phaseTooSimilar'
  );
  assert.equal(app.store.size, 0);
});

test('parseBackupBundle enforces iteration bounds and strict length prefixes', () => {
  const app = createApp(FILES);
  const len = (value) => value.length.toString(16).padStart(6, '0');
  const body = (prefix = '') => prefix
    + len('vault') + 'vault'
    + len('meta') + 'meta'
    + len('fases') + 'fases'
    + 'AAAAAAAAAAAAAAAAAAAAAA=='
    + 'a'.repeat(64);

  assert.doesNotThrow(() => app.sandbox.parseBackupBundle(body('v2:0186a0')));
  assert.doesNotThrow(() => app.sandbox.parseBackupBundle(body('v2:1e8480')));
  assert.throws(() => app.sandbox.parseBackupBundle(body('v2:1e8481')));
  assert.throws(() => app.sandbox.parseBackupBundle(body('v2:7fffff')));
  assert.throws(() => app.sandbox.parseBackupBundle('0001zz' + body().slice(6)), /prefixo|bundle/);
  assert.throws(() => app.sandbox.parseBackupBundle('-00001' + body().slice(6)));
});
