const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const FILES = ['storage.js', 'crypto.js', 'services.js'];

async function seedVault(app, id = 'aaaaaaaaaaaaaaaa') {
  app.store.set(`app:v:${id}:phases_obf`, 'phases');
  app.store.set(`app:v:${id}:salt`, 'salt');
  app.store.set(`app:v:${id}:vault`, 'vault');
  await app.sandbox.saveMeta({
    version: 2,
    name: 'Cofre antigo',
    phase0: 'história',
    totalPhases: 4,
    currentStep: 1,
    createdAt: '2026-10-01',
  }, id);
}

test('renameVault trims and saves a new name with a valid integrity hash', async () => {
  const app = createApp(FILES);
  const id = 'aaaaaaaaaaaaaaaa';
  await seedVault(app, id);

  const meta = await app.sandbox.renameVault(id, '  Trabalho  ');

  assert.equal(meta.name, 'Trabalho');
  assert.equal(JSON.parse(app.store.get(`app:v:${id}:meta`)).name, 'Trabalho');
  assert.equal(await app.sandbox.verifyVaultIntegrity(id), true);
});

test('renameVault validates empty, long and missing vaults', async () => {
  const app = createApp(FILES);
  const id = 'aaaaaaaaaaaaaaaa';
  await seedVault(app, id);

  await assert.rejects(
    app.sandbox.renameVault(id, '   '),
    (err) => err.code === 'nameEmpty'
  );
  await assert.rejects(
    app.sandbox.renameVault(id, 'x'.repeat(61)),
    (err) => err.code === 'nameTooLong'
  );
  await assert.rejects(
    app.sandbox.renameVault('bbbbbbbbbbbbbbbb', 'Cofre'),
    (err) => err.code === 'vaultNotFound'
  );
});

test('renameVault rejects a tampered vault without rewriting its integrity', async () => {
  const app = createApp(FILES);
  const id = 'aaaaaaaaaaaaaaaa';
  await seedVault(app, id);

  const stored = JSON.parse(app.store.get(`app:v:${id}:meta`));
  const originalIntegrity = stored.integrity;
  stored.currentStep = 5;
  app.store.set(`app:v:${id}:meta`, JSON.stringify(stored));

  await assert.rejects(
    app.sandbox.renameVault(id, 'Renomeado'),
    (err) => err.code === 'vaultIntegrityFailed'
  );
  const after = JSON.parse(app.store.get(`app:v:${id}:meta`));
  assert.equal(after.name, 'Cofre antigo');
  assert.equal(after.integrity, originalIntegrity);
});

test('renameVault propagates verification environment failures', async () => {
  const app = createApp(FILES);
  const id = 'aaaaaaaaaaaaaaaa';
  await seedVault(app, id);
  app.sandbox.verifyVaultIntegrity = async () => {
    throw new Error('digest down');
  };

  await assert.rejects(
    app.sandbox.renameVault(id, 'Cofre novo'),
    (err) => err.message === 'digest down'
  );
  assert.equal(JSON.parse(app.store.get(`app:v:${id}:meta`)).name, 'Cofre antigo');
});
