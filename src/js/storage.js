// === STORAGE LAYER ===
// Per-vault localStorage keys: app:v:<id>:meta|phases_obf|salt|vault.
// activeVaultId lives in memory only: a reload always starts at the vault list.

const VAULT_PREFIX = STORAGE_NAMESPACE + 'v:';
const VAULT_SUFFIXES = ['meta', 'phases_obf', 'salt', 'vault'];
const VAULT_ID_PATTERN = /^[0-9a-f]{16}$/;
const MAX_VAULT_NAME_LENGTH = 60;

function storageError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause) err.cause = cause;
  return err;
}

// Vault currently open in the dashboard. Null while the list/setup is shown.
let activeVaultId = null;

function vaultKeys(id) {
  return {
    META: `${VAULT_PREFIX}${id}:meta`,
    PHASES_OBF: `${VAULT_PREFIX}${id}:phases_obf`,
    SALT: `${VAULT_PREFIX}${id}:salt`,
    VAULT: `${VAULT_PREFIX}${id}:vault`,
  };
}

function vaultExists(id) {
  if (!id) return false;
  return Object.values(vaultKeys(id)).some((key) => localStorage.getItem(key) !== null);
}

function generateVaultId() {
  let id;
  do {
    id = bytesToHex(crypto.getRandomValues(new Uint8Array(8)));
  } while (vaultExists(id));
  return id;
}

// Every vault has its own set of four keys. The list is derived from storage
// (there is no index key): an orphaned key still shows up as a corrupt vault
// instead of disappearing from the UI.
function listVaultIds() {
  const ids = new Set();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(VAULT_PREFIX)) continue;
    const rest = key.slice(VAULT_PREFIX.length);
    const sep = rest.lastIndexOf(':');
    if (sep <= 0) continue;
    const id = rest.slice(0, sep);
    const suffix = rest.slice(sep + 1);
    if (VAULT_SUFFIXES.includes(suffix)) ids.add(id);
  }
  return [...ids];
}

function listVaults() {
  return listVaultIds()
    .map((id) => ({ id, meta: loadMeta(id) }))
    .sort((a, b) => {
      const dateA = a.meta && a.meta.createdAt ? a.meta.createdAt : '';
      const dateB = b.meta && b.meta.createdAt ? b.meta.createdAt : '';
      return dateB.localeCompare(dateA) || a.id.localeCompare(b.id);
    });
}

function isVaultStorageKey(key) {
  return key === null || (typeof key === 'string' && key.startsWith(VAULT_PREFIX));
}

// ---- Meta (plain text JSON + integrity hash) ----

function loadMeta(id = activeVaultId) {
  if (!id) return null;
  const raw = localStorage.getItem(vaultKeys(id).META);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// True when at least one vault (complete or orphaned) exists.
function hasAnyVaultData() {
  return listVaultIds().length > 0;
}

// Serialized save chain: saves run one after another so concurrent calls never
// interleave hash computation with setItem (stale meta could otherwise win).
let _metaSaveChain = Promise.resolve();

function saveMeta(meta, id = activeVaultId) {
  if (!id) return Promise.reject(storageError('noActiveVault', 'Nenhum cofre ativo.'));
  const save = _metaSaveChain.then(() => doSaveMeta(meta, id));
  // Keep the chain fulfilled so one failed save does not poison the next one,
  // but hand the real rejection back to the caller.
  _metaSaveChain = save.catch(() => {});
  return save;
}

// Recursively sorts object keys so nested fields (e.g. attemptLog entries) are
// included in the canonical hash. The old JSON.stringify(value, keyArray)
// replacer filtered nested keys too, serializing each entry as "{}".
function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortKeysDeep(value[key]);
    }
    return sorted;
  }
  return value;
}

function metaIntegrityPayload(meta, phases, salt, vault, legacy = false) {
  const withoutIntegrity = {};
  for (const key of Object.keys(meta)) {
    if (key !== 'integrity') withoutIntegrity[key] = meta[key];
  }
  if (legacy) {
    // Old scheme: replacer array filters nested object keys too. Kept only to
    // verify (and migrate) v2 vaults saved before the recursive canonical form.
    const metaKeys = Object.keys(withoutIntegrity).sort();
    return JSON.stringify(withoutIntegrity, metaKeys) + phases + salt + vault;
  }
  return JSON.stringify(sortKeysDeep(withoutIntegrity)) + phases + salt + vault;
}

async function hashMetaVault(meta, phases, salt, vault, legacy = false) {
  return sha256Hex(metaIntegrityPayload(meta, phases, salt, vault, legacy));
}

async function doSaveMeta(meta, id) {
  const keys = vaultKeys(id);
  // Integrity: SHA-256 over the canonical meta (without the integrity field)
  // concatenated with the other three keys. Recomputed on every save so it
  // tracks legitimate changes (step, failures, reveal reset, etc.). A failed
  // hash must reject the save: writing meta with stale/missing integrity would
  // look successful and corrupt the vault on the next load.
  const phases = loadPhasesObfRaw(id) || '';
  const salt = loadSalt(id) || '';
  const vault = loadVaultRaw(id) || '';
  try {
    meta.integrity = await hashMetaVault(meta, phases, salt, vault);
  } catch (cause) {
    throw storageError(
      'integrityFailed',
      'Não foi possível calcular a integridade do cofre.',
      cause
    );
  }
  try {
    localStorage.setItem(keys.META, JSON.stringify(meta));
  } catch (cause) {
    throw storageError(
      'storageSaveFailed',
      'Não foi possível salvar os dados do cofre.',
      cause
    );
  }
}

// Verifies the stored integrity on first load. Returns true when the vault is
// intact; returns false when the data was tampered with. Only pre-v2 vaults
// (no version field) adopt a computed hash — v2 always stores it, so a missing
// field there means the meta was edited. Legacy-scheme hashes are accepted
// once and rewritten with the current canonical scheme (best-effort).
async function verifyVaultIntegrity(id = activeVaultId) {
  if (!id) return false;
  const meta = loadMeta(id);
  if (!meta) return false;
  const keys = vaultKeys(id);
  const stored = meta.integrity;
  const phases = loadPhasesObfRaw(id) || '';
  const salt = loadSalt(id) || '';
  const vault = loadVaultRaw(id) || '';
  const currentHash = await hashMetaVault(meta, phases, salt, vault);

  if (stored && stored === currentHash) return true;

  if (stored) {
    const legacyHash = await hashMetaVault(meta, phases, salt, vault, true);
    if (legacyHash !== stored) return false; // corrupted / adulterated
    meta.integrity = currentHash;
    try {
      localStorage.setItem(keys.META, JSON.stringify(meta));
    } catch {
      // write failed: keep the vault usable and retry migration next load
    }
    return true;
  }

  if (meta.version) return false;
  meta.integrity = currentHash;
  try {
    localStorage.setItem(keys.META, JSON.stringify(meta));
  } catch {
    // storage read-only/full: adopt the hash in memory, boot continues
  }
  return true;
}

// ---- Phases (obfuscated) ----
// obfuscate/deobfuscate are defined in crypto.js — we just store raw obfuscated string here.

function loadPhasesObfRaw(id = activeVaultId) {
  if (!id) return null;
  return localStorage.getItem(vaultKeys(id).PHASES_OBF);
}

function savePhasesObfRaw(obfuscated, id = activeVaultId) {
  if (!id) throw storageError('noActiveVault', 'Nenhum cofre ativo.');
  localStorage.setItem(vaultKeys(id).PHASES_OBF, obfuscated);
}

// ---- Salt (Base64) ----

function loadSalt(id = activeVaultId) {
  if (!id) return null;
  return localStorage.getItem(vaultKeys(id).SALT); // kept as base64 string
}

function saveSalt(b64, id = activeVaultId) {
  if (!id) throw storageError('noActiveVault', 'Nenhum cofre ativo.');
  localStorage.setItem(vaultKeys(id).SALT, b64);
}

// ---- Vault (encrypted Base64) ----

function loadVaultRaw(id = activeVaultId) {
  if (!id) return null;
  return localStorage.getItem(vaultKeys(id).VAULT);
}

function saveVaultRaw(b64, id = activeVaultId) {
  if (!id) throw storageError('noActiveVault', 'Nenhum cofre ativo.');
  localStorage.setItem(vaultKeys(id).VAULT, b64);
}

// ---- Full-vault write (all keys, rolled back on failure) ----
// Phases/salt/vault are written before meta because meta.integrity hashes the
// stored values. If any write fails, every key returns to its previous value so
// a failed create/import/unlock never leaves a half-replaced vault.
async function persistVault(meta, writes = {}, id = activeVaultId) {
  if (!id) throw storageError('noActiveVault', 'Nenhum cofre ativo.');
  const keys = vaultKeys(id);
  const snapshot = {
    meta: localStorage.getItem(keys.META),
    phases: localStorage.getItem(keys.PHASES_OBF),
    salt: localStorage.getItem(keys.SALT),
    vault: localStorage.getItem(keys.VAULT),
  };
  try {
    if (writes.phasesObf !== undefined) savePhasesObfRaw(writes.phasesObf, id);
    if (writes.salt !== undefined) saveSalt(writes.salt, id);
    if (writes.vaultRaw !== undefined) saveVaultRaw(writes.vaultRaw, id);
    await saveMeta(meta, id);
  } catch (err) {
    const restore = [
      [keys.META, snapshot.meta],
      [keys.PHASES_OBF, snapshot.phases],
      [keys.SALT, snapshot.salt],
      [keys.VAULT, snapshot.vault],
    ];
    let rollbackFailed = false;
    for (const [key, value] of restore) {
      try {
        const current = localStorage.getItem(key);
        if (current === value) continue;
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {
        // storage itself is failing: keep restoring the other keys
        rollbackFailed = true;
      }
    }
    if (rollbackFailed && err && typeof err === 'object') {
      try { err.rollbackFailed = true; } catch { /* frozen error */ }
    }
    throw err;
  }
}

// ---- Clear one vault ----

function clearVault(id = activeVaultId) {
  if (!id) return;
  Object.values(vaultKeys(id)).forEach((key) => localStorage.removeItem(key));
}
