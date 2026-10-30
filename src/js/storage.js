// === STORAGE LAYER ===
// All localStorage read/write operations for the 4 app keys.

const KEYS = {
  META: 'app:meta',
  PHASES_OBF: 'app:phases_obf',
  SALT: 'app:salt',
  VAULT: 'app:vault',
};

// ---- Meta (plain text JSON + integrity hash) ----

function loadMeta() {
  const raw = localStorage.getItem(KEYS.META);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// True when any of the four vault keys exists. Distinguishes a fresh install
// (nothing to lose) from an orphaned or corrupt vault whose meta is unreadable.
function hasAnyVaultData() {
  return Object.values(KEYS).some((key) => localStorage.getItem(key) !== null);
}

// Serialized save chain: saves run one after another so concurrent calls never
// interleave hash computation with setItem (stale meta could otherwise win).
let _metaSaveChain = Promise.resolve();

function saveMeta(meta) {
  const save = _metaSaveChain.then(() => doSaveMeta(meta));
  // Keep the chain fulfilled so one failed save does not poison the next one,
  // but hand the real rejection back to the caller.
  _metaSaveChain = save.catch(() => {});
  return save;
}

async function doSaveMeta(meta) {
  // Integrity: SHA-256 over the canonical meta (without the integrity field)
  // concatenated with the other three keys. Recomputed on every save so it
  // tracks legitimate changes (step, failures, reveal reset, etc.).
  try {
    const phases = loadPhasesObfRaw() || '';
    const salt = loadSalt() || '';
    const vault = loadVaultRaw() || '';
    const keys = Object.keys(meta).filter((k) => k !== 'integrity').sort();
    const canonical = JSON.stringify(meta, keys);
    meta.integrity = await sha256Hex(canonical + phases + salt + vault);
  } catch {
    // no crypto available: persist without the integrity field
  }
  localStorage.setItem(KEYS.META, JSON.stringify(meta));
}

// Verifies the stored integrity on first load. Returns true when the vault is
// intact; returns false when the data was tampered with. Only pre-v2 vaults
// (no version field) adopt a computed hash — v2 always stores it, so a missing
// field there means the meta was edited.
async function verifyVaultIntegrity() {
  const meta = loadMeta();
  if (!meta) return true;
  const stored = meta.integrity;
  const phases = loadPhasesObfRaw() || '';
  const salt = loadSalt() || '';
  const vault = loadVaultRaw() || '';
  const keys = Object.keys(meta).filter((k) => k !== 'integrity').sort();
  const canonical = JSON.stringify(meta, keys);
  const hash = await sha256Hex(canonical + phases + salt + vault);

  if (stored && stored !== hash) {
    return false; // corrupted / adulterated
  }
  if (!stored) {
    if (meta.version) return false;
    meta.integrity = hash;
    localStorage.setItem(KEYS.META, JSON.stringify(meta));
  }
  return true;
}

// ---- Phases (obfuscated) ----
// obfuscate/deobfuscate are defined in crypto.js — we just store raw obfuscated string here.

function loadPhasesObfRaw() {
  return localStorage.getItem(KEYS.PHASES_OBF);
}

function savePhasesObfRaw(obfuscated) {
  localStorage.setItem(KEYS.PHASES_OBF, obfuscated);
}

// ---- Salt (Base64) ----

function loadSalt() {
  const b64 = localStorage.getItem(KEYS.SALT);
  if (!b64) return null;
  return b64; // kept as base64 string
}

function saveSalt(b64) {
  localStorage.setItem(KEYS.SALT, b64);
}

// ---- Vault (encrypted Base64) ----

function loadVaultRaw() {
  return localStorage.getItem(KEYS.VAULT);
}

function saveVaultRaw(b64) {
  localStorage.setItem(KEYS.VAULT, b64);
}

// ---- Full-vault write (all keys, rolled back on failure) ----
// Phases/salt/vault are written before meta because meta.integrity hashes the
// stored values. If any write fails, every key returns to its previous value so
// a failed create/import/unlock never leaves a half-replaced vault.
async function persistVault(meta, writes = {}) {
  const snapshot = {
    meta: localStorage.getItem(KEYS.META),
    phases: localStorage.getItem(KEYS.PHASES_OBF),
    salt: localStorage.getItem(KEYS.SALT),
    vault: localStorage.getItem(KEYS.VAULT),
  };
  try {
    if (writes.phasesObf !== undefined) savePhasesObfRaw(writes.phasesObf);
    if (writes.salt !== undefined) saveSalt(writes.salt);
    if (writes.vaultRaw !== undefined) saveVaultRaw(writes.vaultRaw);
    await saveMeta(meta);
  } catch (err) {
    const restore = [
      [KEYS.META, snapshot.meta],
      [KEYS.PHASES_OBF, snapshot.phases],
      [KEYS.SALT, snapshot.salt],
      [KEYS.VAULT, snapshot.vault],
    ];
    for (const [key, value] of restore) {
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {
        // storage itself is failing: keep restoring the other keys
      }
    }
    throw err;
  }
}

// ---- Clear all ----

function clearAll() {
  Object.values(KEYS).forEach(k => localStorage.removeItem(k));
}
