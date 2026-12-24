#!/usr/bin/env node
/**
 * make-audit-fixtures.js — Generates manual reproduction files in dist/audit-fixtures/.
 *
 * Usage: node scripts/make-audit-fixtures.js (or npm run audit:fixtures)
 *
 * Uses the app's real crypto/export modules in a VM so the sealed backups have
 * a valid v2 header, HMAC and encrypted segments. Fictional password only.
 *
 * Output (dist/ is ignored by git):
 *   step-log-null.json     valid backup whose decrypted vault.stepLog is [null]
 *   invalid-date.json      valid backup whose meta.lastStepChangeDate is garbage
 *   invalid-name.json      valid backup whose meta.name exceeds 60 characters
 *   tampered-step-log.json step-log-null.json with the last HMAC hex char flipped
 *   oversized-kdf.json     bundle with a v2 header above the 2M KDF ceiling
 *   quote-key.html         helper that plants a quote-breaking vault key
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const SRC_JS = path.join(ROOT, 'src', 'js');
const OUT_DIR = path.join(ROOT, 'dist', 'audit-fixtures');

const PASSWORD = 'Auditoria#2026';
const KDF_ITERATIONS = 100_000; // MIN_KDF_ITERATIONS accepted by the app
const PHASE0 = 'História fictícia de auditoria: abri o cofre trancado e conferi cada fase com calma';
const INTERMEDIATES = ['Auditoria', 'Auditoria2026'];
const PHASES = [PHASE0, ...INTERMEDIATES, PASSWORD];

function createAppSandbox() {
  const store = new Map();
  const localStorage = {
    get length() {
      return store.size;
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };

  const sandbox = {
    localStorage,
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    console,
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);

  const files = ['namespace.js', 'storage.js', 'crypto.js', 'services-unlock.js'];
  for (const file of files) {
    const source = fs.readFileSync(path.join(SRC_JS, file), 'utf8');
    vm.runInContext(source, sandbox, { filename: file });
  }

  sandbox.encryptVaultAsync = async (vaultObj, password, saltBase64, iterations = KDF_ITERATIONS) =>
    sandbox.encryptVault(vaultObj, password, saltBase64, iterations);
  return sandbox;
}

function buildMeta(overrides = {}) {
  return {
    version: 2,
    name: 'Cofre Auditoria',
    kdfIterations: KDF_ITERATIONS,
    phase0: PHASE0,
    totalPhases: PHASES.length,
    currentStep: 1,
    lastStepChangeDate: '2026-12-01',
    createdAt: '2026-12-01',
    maxUnlockedPhase: 0,
    consecutiveFailures: 0,
    lastAttemptDate: null,
    attemptLog: [],
    ...overrides,
  };
}

async function buildSealedBackup({ id, meta, vault }) {
  const sandbox = createAppSandbox();
  const salt = sandbox.generateSalt();
  const vaultRaw = await sandbox.encryptVault(vault, PASSWORD, salt, KDF_ITERATIONS);
  const phasesObf = sandbox.obfuscate(JSON.stringify(INTERMEDIATES));

  const prefix = `app:v:${id}:`;
  localStorageSet(sandbox, `${prefix}meta`, JSON.stringify(meta));
  localStorageSet(sandbox, `${prefix}phases_obf`, phasesObf);
  localStorageSet(sandbox, `${prefix}salt`, salt);
  localStorageSet(sandbox, `${prefix}vault`, vaultRaw);

  vm.runInContext(`activeVaultId = ${JSON.stringify(id)}`, sandbox);
  sandbox.sessionUnlocked = true;
  sandbox.sessionPassword = PASSWORD;
  sandbox.sessionVault = vault;

  return sandbox.exportBackup();
}

function localStorageSet(sandbox, key, value) {
  vm.runInContext(
    `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)})`,
    sandbox
  );
}

function writeJson(filename, value) {
  const target = path.join(OUT_DIR, filename);
  fs.writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  console.log(`  ✓ dist/audit-fixtures/${filename}`);
}

function quoteKeyPage() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Fixture — chave com aspas</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 42rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
    code { background: #eee; padding: 0.1rem 0.3rem; border-radius: 4px; word-break: break-all; }
    button { margin: 0.25rem 0.5rem 0.25rem 0; padding: 0.5rem 0.8rem; }
  </style>
</head>
<body>
  <h1>Fixture manual — aspas no id do cofre</h1>
  <p>
    Esta página grava a chave <code>app:v:x" onmouseover="alert(1):meta</code>
    no <code>localStorage</code> desta origem. Depois abra a lista de cofres e
    passe o mouse sobre o card corrompido.
  </p>
  <p id="state"></p>
  <button id="plant" type="button">Gravar chave maliciosa</button>
  <button id="clear" type="button">Limpar chave</button>
  <a href="../vault/index.html">Abrir lista de cofres</a>
  <script>
    var KEY = 'app:v:x" onmouseover="alert(1):meta';
    var out = document.getElementById('state');
    function refresh() {
      var value = localStorage.getItem(KEY);
      out.textContent = value === null ? 'Chave ausente.' : 'Chave gravada: ' + value;
    }
    document.getElementById('plant').addEventListener('click', function () {
      localStorage.setItem(KEY, '{}');
      refresh();
    });
    document.getElementById('clear').addEventListener('click', function () {
      localStorage.removeItem(KEY);
      refresh();
    });
    refresh();
  </script>
</body>
</html>
`;
}

async function main() {
  console.log('\nGerando fixtures de auditoria em dist/audit-fixtures/...\n');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const stepLogNull = await buildSealedBackup({
    id: 'ad17000000000001',
    meta: buildMeta(),
    vault: {
      stepLog: [null],
      successfulUnlockTimestamps: [],
      exportToken: createAppSandbox().generateTokenB64(),
    },
  });
  writeJson('step-log-null.json', stepLogNull.json);

  const tampered = JSON.parse(JSON.stringify(stepLogNull.json));
  const tamperedKey = Object.keys(tampered)[0];
  const tamperedValue = tampered[tamperedKey];
  const lastChar = tamperedValue.slice(-1);
  const replacement = lastChar.toLowerCase() === 'e' ? 'f' : 'e';
  tampered[tamperedKey] = tamperedValue.slice(0, -1) + replacement;
  writeJson('tampered-step-log.json', tampered);

  const invalidDate = await buildSealedBackup({
    id: 'ad17000000000002',
    meta: buildMeta({ lastStepChangeDate: 'garbage' }),
    vault: {
      stepLog: [],
      successfulUnlockTimestamps: [],
      exportToken: createAppSandbox().generateTokenB64(),
    },
  });
  writeJson('invalid-date.json', invalidDate.json);

  const oversized = JSON.parse(JSON.stringify(invalidDate.json));
  const oversizedKey = Object.keys(oversized)[0];
  // Rejects in the format parser before any PBKDF2 (8,388,607 > 2,000,000).
  oversized[oversizedKey] = 'v2:7fffff' + oversized[oversizedKey].slice(9);
  writeJson('oversized-kdf.json', oversized);

  const invalidName = await buildSealedBackup({
    id: 'ad17000000000003',
    meta: buildMeta({ name: 'Cofre com nome inválido '.repeat(3) }),
    vault: {
      stepLog: [],
      successfulUnlockTimestamps: [],
      exportToken: createAppSandbox().generateTokenB64(),
    },
  });
  writeJson('invalid-name.json', invalidName.json);

  fs.writeFileSync(path.join(OUT_DIR, 'quote-key.html'), quoteKeyPage(), 'utf8');
  console.log('  ✓ dist/audit-fixtures/quote-key.html');
  console.log('\n✅ Fixtures prontas. Consulte docs/audit-fixtures.md.\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
