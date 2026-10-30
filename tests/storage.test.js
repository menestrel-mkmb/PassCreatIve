const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const FILES = ['storage.js', 'crypto.js'];

function seedOldVault(app) {
  app.store.set('app:meta', 'old-meta');
  app.store.set('app:phases_obf', 'old-phases');
  app.store.set('app:salt', 'old-salt');
  app.store.set('app:vault', 'old-vault');
}

test('saveMeta rejects a failed write but keeps the chain usable', async () => {
  const app = createApp(FILES);

  app.setMetaFailure(true);
  await assert.rejects(app.sandbox.saveMeta({ totalPhases: 4 }), /quota exceeded/);

  app.setMetaFailure(false);
  await app.sandbox.saveMeta({ totalPhases: 4 });
  assert.match(app.store.get('app:meta'), /"totalPhases":4/);
});

test('persistVault rolls every key back when the meta write fails', async () => {
  const app = createApp(FILES);
  seedOldVault(app);

  app.setMetaFailure(true);
  await assert.rejects(
    app.sandbox.persistVault(
      { totalPhases: 4 },
      { phasesObf: 'new-phases', salt: 'new-salt', vaultRaw: 'new-vault' }
    ),
    /quota exceeded/
  );
  app.setMetaFailure(false);

  assert.equal(app.store.get('app:meta'), 'old-meta');
  assert.equal(app.store.get('app:phases_obf'), 'old-phases');
  assert.equal(app.store.get('app:salt'), 'old-salt');
  assert.equal(app.store.get('app:vault'), 'old-vault');
});

test('hasAnyVaultData detects an orphaned vault', () => {
  const app = createApp(FILES);
  assert.equal(app.sandbox.hasAnyVaultData(), false);
  app.store.set('app:salt', 'leftover');
  assert.equal(app.sandbox.hasAnyVaultData(), true);
});

test('a v2 meta without an integrity hash is rejected', async () => {
  const app = createApp(FILES);
  app.store.set('app:meta', JSON.stringify({ version: 2, totalPhases: 4 }));
  app.store.set('app:phases_obf', 'phases');
  app.store.set('app:salt', 'salt');
  app.store.set('app:vault', 'vault');

  assert.equal(await app.sandbox.verifyVaultIntegrity(), false);
  assert.equal(JSON.parse(app.store.get('app:meta')).integrity, undefined);
});

test('a legacy meta without the hash adopts it once', async () => {
  const app = createApp(FILES);
  app.store.set('app:meta', JSON.stringify({ totalPhases: 4 }));
  app.store.set('app:phases_obf', 'phases');
  app.store.set('app:salt', 'salt');
  app.store.set('app:vault', 'vault');

  assert.equal(await app.sandbox.verifyVaultIntegrity(), true);
  const saved = JSON.parse(app.store.get('app:meta'));
  assert.match(saved.integrity, /^[0-9a-f]{64}$/);
  assert.equal(await app.sandbox.verifyVaultIntegrity(), true);
});

test('an edited v2 meta fails the integrity check', async () => {
  const app = createApp(FILES);
  app.store.set('app:phases_obf', 'phases');
  app.store.set('app:salt', 'salt');
  app.store.set('app:vault', 'vault');
  await app.sandbox.saveMeta({ version: 2, totalPhases: 4 });

  assert.equal(await app.sandbox.verifyVaultIntegrity(), true);

  const meta = JSON.parse(app.store.get('app:meta'));
  meta.totalPhases = 5;
  app.store.set('app:meta', JSON.stringify(meta));

  assert.equal(await app.sandbox.verifyVaultIntegrity(), false);
});
