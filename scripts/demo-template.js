// Builds the encrypted demo vault template using the app's real crypto and
// phase-validation rules, so demo vaults pass integrity checks and creation
// constraints without reimplementing the algorithms here.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const JS_DIR = path.join(ROOT, 'src', 'js');
const FIXTURES = require(path.join(ROOT, 'src', 'demo', 'fixtures.js'));

function loadAppModule(file, exportNames) {
  const context = {
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    console,
  };
  context.window = context;
  vm.createContext(context);
  const source = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
  const exportExpr = `;globalThis.__exports = { ${exportNames.join(', ')} };`;
  vm.runInContext(source + exportExpr, context, { filename: file });
  return context.__exports;
}

function validatePhases(phases, similarity, vaultName) {
  if (!Array.isArray(phases) || phases.length < 4 || phases.length > 11) {
    throw new Error(`Demo vault "${vaultName}" must have 4-11 phase entries.`);
  }
  const final = phases[phases.length - 1];
  const lastIntermediate = phases[phases.length - 2];
  phases.forEach((phase, i) => {
    if (!phase || !phase.trim()) {
      throw new Error(`Demo vault "${vaultName}" phase ${i} is empty.`);
    }
    if (i < phases.length - 1 && phase.includes(final)) {
      throw new Error(`Demo vault "${vaultName}" phase ${i} contains the final password.`);
    }
  });
  for (let i = 0; i < phases.length - 2; i++) {
    if (similarity(phases[i], final) >= 0.8) {
      throw new Error(`Demo vault "${vaultName}" phase ${i} is too similar to the final password.`);
    }
  }
  if (similarity(lastIntermediate, final) < 0.75) {
    throw new Error(`Demo vault "${vaultName}" last intermediate is too different from the final password.`);
  }
}

async function buildVaultEntry(fixture, cryptoModule, similarity) {
  validatePhases(fixture.phases, similarity, fixture.name);
  const finalPhase = fixture.phases[fixture.phases.length - 1];
  const intermediates = fixture.phases.slice(1, -1);
  const salt = cryptoModule.generateSalt();
  const phasesObf = cryptoModule.obfuscate(JSON.stringify(intermediates));
  const meta = {
    version: 2,
    name: fixture.name,
    kdfIterations: 600000,
    phase0: fixture.phases[0],
    totalPhases: fixture.phases.length,
    currentStep: fixture.currentStep,
    lastStepChangeDate: fixture.lastStepChangeDate,
    createdAt: fixture.createdAt,
    maxUnlockedPhase: 0,
    consecutiveFailures: 0,
    lastAttemptDate: null,
    attemptLog: [],
  };
  const vault = {
    stepLog: fixture.stepLog || [],
    successfulUnlockTimestamps: fixture.unlockTimestamps || [],
    exportToken: cryptoModule.generateTokenB64(),
  };
  const vaultRaw = await cryptoModule.encryptVault(vault, finalPhase, salt, meta.kdfIterations);
  const metaKeys = Object.keys(meta).filter((key) => key !== 'integrity').sort();
  meta.integrity = await cryptoModule.sha256Hex(
    JSON.stringify(meta, metaKeys) + phasesObf + salt + vaultRaw
  );
  return {
    id: fixture.id,
    meta: JSON.stringify(meta),
    phases_obf: phasesObf,
    salt,
    vault: vaultRaw,
  };
}

async function buildDemoTemplate() {
  const cryptoModule = loadAppModule('crypto.js', [
    'PBKDF2_ITERATIONS',
    'encryptVault',
    'obfuscate',
    'sha256Hex',
    'generateSalt',
    'generateTokenB64',
  ]);
  const similarityModule = loadAppModule('similarity.js', ['similarity']);
  const template = {};
  for (const [locale, vaults] of Object.entries(FIXTURES)) {
    const entries = [];
    for (const fixture of vaults) {
      entries.push(await buildVaultEntry(fixture, cryptoModule, similarityModule.similarity));
    }
    template[locale] = entries;
  }
  return template;
}

module.exports = { buildDemoTemplate };
