const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createApp, operationError } = require('./helpers');
const FIXTURES = require('../src/demo/fixtures.js');

const UNLOCK_FILES = [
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

function browserLikeDocument(extraElements = {}) {
  const elements = new Map(Object.entries(extraElements));
  return {
    getElementById: (id) => elements.get(id) || null,
    createElement: () => {
      let text = '';
      return {
        set textContent(value) {
          text = String(value);
        },
        // Real browser serialization escapes &, <, > in text but not quotes.
        get innerHTML() {
          return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        },
      };
    },
  };
}

// ---- Defect regressions (red until the fix phase) ----

test('meta integrity hash covers fields inside attemptLog entries', async () => {
  const app = createApp(['storage.js', 'crypto.js']);
  app.run("activeVaultId = 'v1'");
  app.store.set('app:v:v1:phases_obf', 'phases');
  app.store.set('app:v:v1:salt', 'salt');
  app.store.set('app:v:v1:vault', 'vault');

  await app.sandbox.saveMeta({
    version: 2,
    totalPhases: 4,
    currentStep: 1,
    attemptLog: [{ date: '2026-12-01', mode: 'unlock', success: false }],
  });
  assert.equal(await app.sandbox.verifyVaultIntegrity('v1'), true);

  const meta = JSON.parse(app.store.get('app:v:v1:meta'));
  meta.attemptLog[0].success = true;
  app.store.set('app:v:v1:meta', JSON.stringify(meta));

  assert.equal(await app.sandbox.verifyVaultIntegrity('v1'), false);
});

async function seedLegacyHashedMeta(app) {
  app.run("activeVaultId = 'v1'");
  const phases = 'phases';
  const salt = 'salt';
  const vault = 'vault';
  app.store.set('app:v:v1:phases_obf', phases);
  app.store.set('app:v:v1:salt', salt);
  app.store.set('app:v:v1:vault', vault);

  const meta = {
    version: 2,
    totalPhases: 4,
    currentStep: 1,
    attemptLog: [{ date: '2026-12-01', mode: 'unlock', success: false }],
  };
  const metaKeys = Object.keys(meta).filter((key) => key !== 'integrity').sort();
  meta.integrity = await app.sandbox.sha256Hex(
    JSON.stringify(meta, metaKeys) + phases + salt + vault
  );
  app.store.set('app:v:v1:meta', JSON.stringify(meta));
  return meta;
}

test('legacy hashed vaults with attemptLog stay valid', async () => {
  const app = createApp(['storage.js', 'crypto.js']);
  await seedLegacyHashedMeta(app);

  assert.equal(await app.sandbox.verifyVaultIntegrity('v1'), true);
});

test('legacy hash is migrated and then nested edits fail verification', async () => {
  const app = createApp(['storage.js', 'crypto.js']);
  const original = await seedLegacyHashedMeta(app);

  assert.equal(await app.sandbox.verifyVaultIntegrity('v1'), true);

  const migrated = JSON.parse(app.store.get('app:v:v1:meta'));
  assert.notEqual(migrated.integrity, original.integrity);

  migrated.attemptLog[0].success = true;
  app.store.set('app:v:v1:meta', JSON.stringify(migrated));

  assert.equal(await app.sandbox.verifyVaultIntegrity('v1'), false);
});

test('legacy hash adoption survives a failing localStorage write', async () => {
  const app = createApp(['storage.js', 'crypto.js']);
  app.run("activeVaultId = 'v1'");
  app.store.set('app:v:v1:phases_obf', 'phases');
  app.store.set('app:v:v1:salt', 'salt');
  app.store.set('app:v:v1:vault', 'vault');
  app.store.set('app:v:v1:meta', JSON.stringify({ totalPhases: 4 }));

  app.setMetaFailure(true);

  assert.equal(await app.sandbox.verifyVaultIntegrity('v1'), true);
});

test('refreshVaultIntegrity keeps checking other vaults when one check throws', async () => {
  const app = createApp(['storage.js', 'services.js', 'ui-core.js', 'ui-events.js']);
  const first = 'aaaaaaaaaaaaaaaa';
  const second = 'bbbbbbbbbbbbbbbb';
  app.store.set(`app:v:${first}:meta`, '{}');
  app.store.set(`app:v:${second}:meta`, '{}');

  app.sandbox.verifyVaultIntegrity = async (id) => {
    if (id === first) throw new Error('digest failed');
    return true;
  };

  await app.sandbox.refreshVaultIntegrity();

  assert.equal(app.run(`vaultStatus.get(${JSON.stringify(first)})`), 'error');
  assert.equal(app.run(`vaultStatus.get(${JSON.stringify(second)})`), 'ok');
});

test('openVault treats a verification error as a distinct error status', async () => {
  const app = createApp(['storage.js', 'services.js', 'ui-core.js', 'ui-events.js']);
  const id = 'aaaaaaaaaaaaaaaa';
  app.store.set(`app:v:${id}:meta`, '{}');

  const toasts = [];
  const reported = [];
  app.sandbox.verifyVaultIntegrity = async () => {
    throw new Error('digest failed');
  };
  app.sandbox.showLoading = () => {};
  app.sandbox.hideLoading = () => {};
  app.sandbox.showToast = (message, type) => toasts.push({ message, type });
  app.sandbox.reportUnexpectedError = async (err, context) => { reported.push(context); };
  app.sandbox.renderApp = () => {};

  await app.sandbox.openVault(id);

  assert.equal(app.run('activeVaultId'), null);
  assert.equal(app.run('currentScreen'), 'list');
  assert.equal(app.run(`vaultStatus.get(${JSON.stringify(id)})`), 'error');
  assert.deepEqual(reported, ['openVault']);
  assert.equal(toasts.length, 0);
});

test('inspectImportedData separates recoverable history and tracking metadata', () => {
  const app = createApp(UNLOCK_FILES);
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

  const clean = app.sandbox.inspectImportedData(meta, vault, ['a', 'b']);
  assert.equal(clean.hasRecoverable, false);
  assert.equal(clean.autoName, true);

  assert.equal(
    app.sandbox.inspectImportedData(meta, { ...vault, stepLog: [null] }, ['a', 'b']).issues.history.join(','),
    'stepLog'
  );
  assert.equal(
    app.sandbox.inspectImportedData({ ...meta, attemptLog: [null] }, vault, ['a', 'b']).issues.history.join(','),
    'attemptLog'
  );
  assert.equal(
    app.sandbox.inspectImportedData(
      { ...meta, lastStepChangeDate: 'garbage' },
      vault,
      ['a', 'b']
    ).issues.dates.join(','),
    'lastStepChangeDate'
  );
  assert.equal(
    app.sandbox.inspectImportedData(
      { ...meta, lastAttemptDate: '2026-99-99' },
      vault,
      ['a', 'b']
    ).issues.dates.join(','),
    'lastAttemptDate'
  );
  assert.equal(
    app.sandbox.inspectImportedData(
      { ...meta, consecutiveFailures: '1' },
      vault,
      ['a', 'b']
    ).issues.progress.join(','),
    'consecutiveFailures'
  );
});

function historyDocument() {
  const tbody = { innerHTML: '' };
  const document = browserLikeDocument({ 'history-tbody': tbody });
  return { tbody, document };
}

test('renderHistory ignores malformed entries instead of throwing', () => {
  const { tbody, document } = historyDocument();
  const app = createApp(['ui-core.js', 'ui-render.js'], { document });

  app.run('sessionUnlocked = true');
  app.run('sessionVault = { stepLog: [null] }');

  assert.doesNotThrow(() => app.sandbox.renderHistory());
  assert.match(tbody.innerHTML, /table__empty/);
});

test('escapeHtml escapes quotes and markup', () => {
  const app = createApp(['ui-core.js'], { document: browserLikeDocument() });

  assert.equal(
    app.sandbox.escapeHtml('a"b\'c&<>'),
    'a&quot;b&#39;c&amp;&lt;&gt;'
  );
});

test('vault list escapes quotes in storage-derived vault ids', () => {
  const container = { innerHTML: '' };
  const document = browserLikeDocument({ 'vault-list': container });
  const app = createApp(['storage.js', 'schedule.js', 'ui-core.js', 'ui-render.js'], { document });
  const evilId = 'x" onmouseover="alert(1)';

  app.store.set(`app:v:${evilId}:meta`, '{}');
  app.sandbox.renderVaultList();

  assert.doesNotMatch(container.innerHTML, /onmouseover="alert/);
  assert.match(
    container.innerHTML,
    /data-vault-id="x&quot; onmouseover=&quot;alert\(1\)"/
  );
});

// ---- Guards (green now, must stay green after the fixes) ----

function createVaultApp() {
  const app = createApp([
    'storage.js',
    'crypto.js',
    'similarity.js',
    'schedule.js',
    'ui-core.js',
    'services.js',
  ]);
  app.sandbox.encryptVaultAsync = async () => 'ct';
  app.sandbox.persistVault = async () => {};
  return app;
}

test('createVault rejects each invalid phase rule with code and phase index', async () => {
  const app = createVaultApp();
  const cases = [
    {
      phases: ['história', 'a', 'b'],
      code: 'phaseCountRange',
    },
    {
      phases: ['história', 'a', 'b', '   '],
      code: 'finalEmpty',
    },
    {
      phases: ['história', '', 'Senha Forte 123', 'SenhaForte123'],
      code: 'phaseEmpty',
      index: 1,
    },
    {
      phases: ['história', 'SenhaForte124', 'Senha Forte 123', 'SenhaForte123'],
      code: 'phaseTooSimilar',
      index: 1,
    },
    {
      phases: ['história', 'Abrev', 'Outra', 'MinhaSenhaFinal42'],
      code: 'lastIntermediateSimilarity',
      index: 2,
    },
    {
      phases: ['A senha final é SenhaForte123', 'Abrev', 'Senha Forte 123', 'SenhaForte123'],
      code: 'phaseContainsFinal',
      index: 0,
    },
  ];

  for (const { phases, code, index } of cases) {
    await assert.rejects(app.sandbox.createVault(phases, 'Cofre'), (err) => {
      assert.equal(err.code, code);
      if (index !== undefined) assert.equal(err.phaseIndex, index);
      return true;
    });
  }
});

test('demo fixtures and landing tutorial examples pass the app creation rules', async () => {
  const app = createVaultApp();

  for (const [locale, vaults] of Object.entries(FIXTURES)) {
    for (const vault of vaults) {
      const id = await app.sandbox.createVault(vault.phases, vault.name);
      assert.match(id, /^[0-9a-f]{16}$/, `${locale}/${vault.name}`);
    }
  }

  const landingDir = path.resolve(__dirname, '..', 'src', 'landing', 'i18n');
  const config = JSON.parse(fs.readFileSync(path.join(landingDir, 'config.json'), 'utf8'));
  for (const locale of config.locales) {
    const catalog = JSON.parse(
      fs.readFileSync(path.join(landingDir, `${locale}.json`), 'utf8')
    );
    const id = await app.sandbox.createVault(
      catalog.tutorial.example.phases,
      `Landing ${locale}`
    );
    assert.match(id, /^[0-9a-f]{16}$/, `landing/${locale}`);
  }
});

test('two failed attempts on consecutive days regress the step once', async () => {
  const app = createApp(UNLOCK_FILES);
  const today = app.sandbox.todayStr();
  const previousDay = new Date();
  previousDay.setDate(previousDay.getDate() - 1);
  const yesterday = app.sandbox.todayStr(previousDay);

  seedVault(
    app,
    baseMeta({
      currentStep: 2,
      consecutiveFailures: 1,
      lastAttemptDate: yesterday,
    }),
    ['MinhaSenhaXYZ', 'MinhaSenhX1YZ']
  );
  app.sandbox.decryptVaultAsync = async () => {
    throw operationError();
  };

  const result = await app.sandbox.attemptCombined('zzzzzzzzzzzz');

  assert.equal(result.stepDegraded, true);
  assert.equal(result.currentStep, 1);

  const saved = JSON.parse(app.store.get('app:v:v1:meta'));
  assert.equal(saved.currentStep, 1);
  assert.equal(saved.consecutiveFailures, 0);
  assert.equal(saved.lastStepChangeDate, today);
});

test('the tenth failed attempt reveals intermediates and exhausts the pool', async () => {
  const app = createApp(UNLOCK_FILES);
  const today = app.sandbox.todayStr();

  seedVault(
    app,
    baseMeta({
      currentStep: 2,
      lastAttemptDate: today,
      lastStepChangeDate: today,
    }),
    ['MinhaSenhaXYZ', 'MinhaSenhX1YZ']
  );
  app.sandbox.decryptVaultAsync = async () => {
    throw operationError();
  };

  let result;
  for (let i = 0; i < 10; i++) {
    result = await app.sandbox.attemptCombined('zzzzzzzzzzzz');
  }

  assert.equal(result.surrendered, true);
  assert.equal(result.remaining, 0);

  const saved = JSON.parse(app.store.get('app:v:v1:meta'));
  assert.equal(saved.maxUnlockedPhase, 2);
  assert.equal(saved.currentStep, 1);
  assert.equal(saved.attemptLog[saved.attemptLog.length - 1].mode, 'surrender');
  assert.equal(app.sandbox.getRemainingAttempts().remaining, 0);
});

test('voluntary surrender reveals intermediates, penalizes and exhausts the pool', async () => {
  const app = createApp(UNLOCK_FILES);
  seedVault(
    app,
    baseMeta({ currentStep: 2 }),
    ['MinhaSenhaXYZ', 'MinhaSenhX1YZ']
  );

  const result = await app.sandbox.revealIntermediatePhases();

  assert.equal(result.maxUnlockedPhase, 2);
  assert.equal(result.currentStep, 1);
  assert.equal(result.shouldRecommendDelete, false);

  const saved = JSON.parse(app.store.get('app:v:v1:meta'));
  assert.equal(saved.maxUnlockedPhase, 2);
  assert.equal(saved.currentStep, 1);
  assert.equal(saved.attemptLog.length, 1);
  assert.equal(saved.attemptLog[0].mode, 'surrender');
  assert.equal(saved.attemptLog[0].attemptCount, 0);
  assert.equal(app.sandbox.getRemainingAttempts().remaining, 0);
});
