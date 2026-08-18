// === STORAGE LAYER ===
// All localStorage read/write operations for the 5 app keys.

const KEYS = {
  META: 'app:meta',
  PHASES_OBF: 'app:phases_obf',
  SALT: 'app:salt',
  VAULT: 'app:vault',
  EXPORT_BACKUP: 'app:export_backup',
};

// ---- Meta (plain text JSON) ----

function loadMeta() {
  const raw = localStorage.getItem(KEYS.META);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveMeta(meta) {
  localStorage.setItem(KEYS.META, JSON.stringify(meta));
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

// ---- Backup / Restore ----

function exportAll() {
  return {
    meta: loadMeta(),
    phases_obf: loadPhasesObfRaw(),
    salt: loadSalt(),
    vault: loadVaultRaw(),
  };
}

function importAll(json) {
  if (!json || typeof json !== 'object') {
    throw new Error('Formato inválido: objeto esperado.');
  }
  if (!json.meta || !json.phases_obf || !json.salt || !json.vault) {
    throw new Error('Arquivo incompleto: faltam chaves obrigatórias (meta, phases_obf, salt, vault).');
  }
  if (typeof json.meta !== 'object' || typeof json.phases_obf !== 'string' ||
      typeof json.salt !== 'string' || typeof json.vault !== 'string') {
    throw new Error('Tipos inválidos nas chaves do backup.');
  }
  // Validate meta structure minimally
  if (typeof json.meta.totalPhases !== 'number' || typeof json.meta.currentStep !== 'number') {
    throw new Error('Meta corrompida no backup.');
  }

  saveMeta(json.meta);
  savePhasesObfRaw(json.phases_obf);
  saveSalt(json.salt);
  saveVaultRaw(json.vault);

  // Imported vault starts fully locked: phase reveal progress is never
  // carried over — only Fase 0 stays visible on first load.
  const importedMeta = loadMeta();
  if (importedMeta) {
    importedMeta.maxUnlockedPhase = 0;
    saveMeta(importedMeta);
  }
}
