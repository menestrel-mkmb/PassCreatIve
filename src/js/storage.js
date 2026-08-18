// === STORAGE LAYER ===
// All localStorage read/write operations for the 5 app keys.

const KEYS = {
  META: 'app:meta',
  PHASES_OBF: 'app:phases_obf',
  SALT: 'app:salt',
  VAULT: 'app:vault',
  EXPORT_BACKUP: 'app:export_backup',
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

// Serialized save chain: saves run one after another so concurrent calls never
// interleave hash computation with setItem (stale meta could otherwise win).
let _metaSaveChain = Promise.resolve();

function saveMeta(meta) {
  _metaSaveChain = _metaSaveChain
    .then(() => doSaveMeta(meta))
    .catch(() => {});
  return _metaSaveChain;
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
// intact; adopts (computes + saves) when the field is missing so pre-refactor
// vaults transition smoothly; returns false when the data was tampered with.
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

// ---- Clear all ----

function clearAll() {
  Object.values(KEYS).forEach(k => localStorage.removeItem(k));
}
