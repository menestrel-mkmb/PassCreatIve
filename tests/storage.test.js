const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const FILES = ['storage.js', 'crypto.js'];

function activate(app, id = 'v1') {
  app.run(`activeVaultId = ${JSON.stringify(id)}`);
}

function seedVault(app, id = 'v1', values = {}) {
  app.store.set(`app:v:${id}:meta`, values.meta ?? 'old-meta');
  app.store.set(`app:v:${id}:phases_obf`, values.phases ?? 'old-phases');
  app.store.set(`app:v:${id}:salt`, values.salt ?? 'old-salt');
  app.store.set(`app:v:${id}:vault`, values.vault ?? 'old-vault');
}

test('saveMeta rejects a failed write but keeps the chain usable', async () => {
  const app = createApp(FILES);
  activate(app);

  app.setMetaFailure(true);
  await assert.rejects(
    app.sandbox.saveMeta({ totalPhases: 4 }),
    (err) => err.code === 'storageSaveFailed'
  );

  app.setMetaFailure(false);
  await app.sandbox.saveMeta({ totalPhases: 4 });
  assert.match(app.store.get('app:v:v1:meta'), /"totalPhases":4/);
});

test('persistVault rolls every key back when the meta write fails', async () => {
  const app = createApp(FILES);
  activate(app);
  seedVault(app);

  app.setMetaFailure(true);
  await assert.rejects(
    app.sandbox.persistVault(
      { totalPhases: 4 },
      { phasesObf: 'new-phases', salt: 'new-salt', vaultRaw: 'new-vault' }
    ),
    (err) => err.code === 'storageSaveFailed'
  );
  app.setMetaFailure(false);

  assert.equal(app.store.get('app:v:v1:meta'), 'old-meta');
  assert.equal(app.store.get('app:v:v1:phases_obf'), 'old-phases');
  assert.equal(app.store.get('app:v:v1:salt'), 'old-salt');
  assert.equal(app.store.get('app:v:v1:vault'), 'old-vault');
});

test('hasAnyVaultData detects an orphaned vault key', () => {
  const app = createApp(FILES);
  assert.equal(app.sandbox.hasAnyVaultData(), false);
  app.store.set('app:v:v1:salt', 'leftover');
  assert.equal(app.sandbox.hasAnyVaultData(), true);
});

test('listVaultIds finds unique ids and ignores unrelated keys', () => {
  const app = createApp(FILES);
  seedVault(app, 'aaaaaaaaaaaaaaaa');
  seedVault(app, 'bbbbbbbbbbbbbbbb');
  app.store.set('app:meta', 'legacy');
  app.store.set('app:v:ignored:other', 'x');

  const ids = app.sandbox.listVaultIds().sort();
  assert.equal(ids.length, 2);
  assert.equal(ids[0], 'aaaaaaaaaaaaaaaa');
  assert.equal(ids[1], 'bbbbbbbbbbbbbbbb');
});

test('clearVault removes only the selected vault', () => {
  const app = createApp(FILES);
  seedVault(app, 'aaaaaaaaaaaaaaaa');
  seedVault(app, 'bbbbbbbbbbbbbbbb');

  app.sandbox.clearVault('aaaaaaaaaaaaaaaa');

  assert.equal(app.store.has('app:v:aaaaaaaaaaaaaaaa:meta'), false);
  assert.equal(app.store.has('app:v:aaaaaaaaaaaaaaaa:vault'), false);
  assert.equal(app.store.get('app:v:bbbbbbbbbbbbbbbb:meta'), 'old-meta');
  assert.equal(app.store.get('app:v:bbbbbbbbbbbbbbbb:vault'), 'old-vault');
});

test('generateVaultId returns a free 16-hex id', () => {
  const app = createApp(FILES);
  const id = app.sandbox.generateVaultId();

  assert.match(id, /^[0-9a-f]{16}$/);
  assert.equal(app.sandbox.vaultExists(id), false);
});

test('a v2 meta without an integrity hash is rejected', async () => {
  const app = createApp(FILES);
  activate(app);
  app.store.set('app:v:v1:meta', JSON.stringify({ version: 2, totalPhases: 4 }));
  app.store.set('app:v:v1:phases_obf', 'phases');
  app.store.set('app:v:v1:salt', 'salt');
  app.store.set('app:v:v1:vault', 'vault');

  assert.equal(await app.sandbox.verifyVaultIntegrity(), false);
  assert.equal(JSON.parse(app.store.get('app:v:v1:meta')).integrity, undefined);
});

test('a legacy meta without the hash adopts it once', async () => {
  const app = createApp(FILES);
  activate(app);
  app.store.set('app:v:v1:meta', JSON.stringify({ totalPhases: 4 }));
  app.store.set('app:v:v1:phases_obf', 'phases');
  app.store.set('app:v:v1:salt', 'salt');
  app.store.set('app:v:v1:vault', 'vault');

  assert.equal(await app.sandbox.verifyVaultIntegrity(), true);
  const saved = JSON.parse(app.store.get('app:v:v1:meta'));
  assert.match(saved.integrity, /^[0-9a-f]{64}$/);
  assert.equal(await app.sandbox.verifyVaultIntegrity(), true);
});

test('an edited v2 meta fails the integrity check', async () => {
  const app = createApp(FILES);
  activate(app);
  app.store.set('app:v:v1:phases_obf', 'phases');
  app.store.set('app:v:v1:salt', 'salt');
  app.store.set('app:v:v1:vault', 'vault');
  await app.sandbox.saveMeta({ version: 2, totalPhases: 4 });

  assert.equal(await app.sandbox.verifyVaultIntegrity(), true);

  const meta = JSON.parse(app.store.get('app:v:v1:meta'));
  meta.totalPhases = 5;
  app.store.set('app:v:v1:meta', JSON.stringify(meta));

  assert.equal(await app.sandbox.verifyVaultIntegrity(), false);
});

test('a missing meta marks the vault as corrupt', async () => {
  const app = createApp(FILES);
  app.store.set('app:v:v1:salt', 'orphan');

  assert.equal(await app.sandbox.verifyVaultIntegrity('v1'), false);
});

test('saveMeta rejects when the integrity hash fails and writes nothing', async () => {
  const app = createApp(FILES);
  activate(app);
  seedVault(app);

  app.sandbox.hashMetaVault = async () => {
    throw new Error('digest failed');
  };

  await assert.rejects(
    app.sandbox.saveMeta({ totalPhases: 4 }),
    (err) => err.code === 'integrityFailed'
  );
  assert.equal(app.store.get('app:v:v1:meta'), 'old-meta');
});

test('persistVault flags an error when rollback itself fails', async () => {
  const app = createApp(FILES);
  activate(app);
  seedVault(app);

  const storage = app.sandbox.localStorage;
  const originalSetItem = storage.setItem;
  storage.setItem = (key, value) => {
    if (key.endsWith(':meta')) throw new Error('quota exceeded');
    if (key.endsWith(':phases_obf') && value === 'old-phases') {
      throw new Error('restore failed');
    }
    originalSetItem(key, value);
  };

  await assert.rejects(
    app.sandbox.persistVault(
      { totalPhases: 4 },
      { phasesObf: 'new-phases', salt: 'new-salt', vaultRaw: 'new-vault' }
    ),
    (err) => err.rollbackFailed === true
  );
});
