// === SERVICE LAYER: UNLOCK MODULE ===
// Unified attempt (fuzzy training + decryption), success/failure accounting,
// full vault load, export/import.

// ---- Unified Attempt (single input, no mode selector) ----
// Every submission consumes one slot of the session attempt pool.
// The input is always tried as the final password first: a successful decrypt
// is the only reliable proof. If decryption fails, the input falls back to
// training:
//   * strong match (>=80%) → release the matched intermediate AND every phase
//     before it (already released phases stay released until reload/relock);
//   * near match (75% to <80%) → phase recognized but stays blocked (no penalty);
//   * no fuzzy hit → not recognized.
// Once the last intermediate (N-2) is released, remaining attempts cap at
// FINAL_ATTEMPTS_CAP. When the pool reaches 0 the user lost: surrender.

// Phases are only released when the input matches them this strongly.
const SIMILARITY_RELEASE_THRESHOLD = 0.80;

// Keep the encrypted history bounded: every unlock can merge up to 50 training
// entries, so an unbounded stepLog is the only part of a vault that grows
// forever. 500 entries keep 20 vaults comfortably inside localStorage quota.
const MAX_VAULT_LOG = 500;

function unlockError(code, message, params) {
  const err = new Error(message);
  err.code = code;
  if (params) err.params = params;
  return err;
}

async function attemptCombined(input) {
  const meta = loadMeta();
  if (!meta) throw unlockError('vaultNotFound', 'Nenhum cofre encontrado.');

  const salt = loadSalt();
  const vaultRaw = loadVaultRaw();
  if (!salt || !vaultRaw) throw unlockError('vaultDataMissing', 'Dados do cofre ausentes.');

  // Every attempt (training or password) consumes one slot.
  sessionAttemptCount++;
  engageFinalCap(meta);

  const obfRaw = loadPhasesObfRaw();
  const intermediates = obfRaw ? JSON.parse(deobfuscate(obfRaw)) : [];

  const best = findBestMatch(input, intermediates);

  // Decryption is the only reliable proof: always try the input as the final
  // password first, then fall back to training when it fails.
  let vault = null;
  try {
    vault = await decryptVaultAsync(
      vaultRaw,
      input,
      salt,
      meta.kdfIterations || PBKDF2_ITERATIONS
    );
  } catch {
    vault = null;
  }

  if (vault) {
    // ---- SUCCESS ----
    return await applyUnlockSuccess(vault, input, meta);
  }

  // ---- TRAINING: release the matched phase + every phase before it ----
  // maxUnlockedPhase is monotonic, so already-released phases are naturally
  // skipped — the guess only ever progresses to a phase that is still blocked.
  if (best.ratio >= SIMILARITY_RELEASE_THRESHOLD && best.index >= 0) {
    const newMax = Math.max(meta.maxUnlockedPhase, best.index + 1);
    if (newMax !== meta.maxUnlockedPhase) {
      meta.maxUnlockedPhase = newMax;
    }
    engageFinalCap(meta);
    // Await the save: renderApp() reloads meta from storage right after this
    // promise resolves, so a fire-and-forget write would make the UI lag by one
    // attempt (phase unlocked in feedback but still shown blocked on the cards).
    pushMetaLog(meta, {
      date: todayStr(),
      mode: 'train',
      success: true,
      similarity: best.ratio,
      phaseMatched: best.index,
    });
    await saveMeta(meta);

    const end = await finalizeAttempt();
    return {
      success: false,
      training: true,
      matchedPhase: best.index,
      ratio: best.ratio,
      maxUnlockedPhase: meta.maxUnlockedPhase,
      surrendered: end.surrendered,
      currentStep: end.surrendered ? end.currentStep : meta.currentStep,
      shouldRecommendDelete: end.shouldRecommendDelete || false,
      remaining: end.remaining,
      capped: end.capped,
    };
  }

  // ---- NEAR MATCH: recognized but below the release threshold ----
  // Not a password failure: no reveal and no penalty — the phase just stays
  // blocked until the input reaches >=80% similarity.
  if (best.ratio >= SIMILARITY_THRESHOLD && best.index >= 0) {
    pushMetaLog(meta, {
      date: todayStr(),
      mode: 'train',
      success: false,
      similarity: best.ratio,
      phaseMatched: best.index,
    });
    await saveMeta(meta);

    const end = await finalizeAttempt();
    return {
      success: false,
      training: false,
      close: true,
      matchedPhase: best.index,
      ratio: best.ratio,
      maxUnlockedPhase: meta.maxUnlockedPhase,
      surrendered: end.surrendered,
      currentStep: end.surrendered ? end.currentStep : meta.currentStep,
      shouldRecommendDelete: end.shouldRecommendDelete || false,
      remaining: end.remaining,
      capped: end.capped,
    };
  }

  // ---- PASSWORD FAILURE ----
  // No phase reveal here: intermediates only unlock through a >=80% match
  // (gradual progression) or the explicit surrender action. A wrong attempt
  // must never reveal everything at once — the pool and penalties still apply.

  const today = todayStr();
  if (meta.lastAttemptDate && isYesterday(meta.lastAttemptDate)) {
    meta.consecutiveFailures++;
  } else {
    meta.consecutiveFailures = 1;
  }
  meta.lastAttemptDate = today;
  pushMetaLog(meta, { date: today, mode: 'unlock', success: false });
  await saveMeta(meta);

  const end = await finalizeAttempt();
  if (end.surrendered) {
    return {
      success: false,
      training: false,
      surrendered: true,
      currentStep: end.currentStep,
      shouldRecommendDelete: end.shouldRecommendDelete,
      remaining: 0,
      capped: end.capped,
    };
  }

  let stepDegraded = false;
  if (meta.consecutiveFailures >= 2) {
    const penalty = applyPenalty(meta);
    await saveMeta(meta);
    stepDegraded = true;
    return {
      success: false,
      training: false,
      surrendered: false,
      stepDegraded: true,
      currentStep: meta.currentStep,
      shouldRecommendDelete: penalty.shouldRecommendDelete,
      bestRatio: best.ratio,
      remaining: end.remaining,
      capped: end.capped,
    };
  }

  return {
    success: false,
    training: false,
    surrendered: false,
    stepDegraded: false,
    currentStep: meta.currentStep,
    shouldRecommendDelete: false,
    bestRatio: best.ratio,
    remaining: end.remaining,
    capped: end.capped,
  };
}

// ---- Post-accounting: cap remaining attempts, surrender when pool hits 0 ----

async function finalizeAttempt() {
  const { remaining, capped } = getRemainingAttempts();
  if (remaining > 0) {
    return { surrendered: false, remaining, capped };
  }
  const reveal = await revealIntermediatePhases();
  return {
    surrendered: true,
    currentStep: reveal.currentStep,
    shouldRecommendDelete: reveal.shouldRecommendDelete,
    remaining: 0,
    capped,
  };
}

// ---- Apply successful unlock (shared by the unified flow) ----

async function applyUnlockSuccess(vault, password, meta) {
  const today = todayStr();

  // Legacy vaults predate the stored KDF parameters: they used the 600k default.
  if (!meta.version) meta.version = 2;
  if (!Number.isInteger(meta.kdfIterations) || meta.kdfIterations <= 0) {
    meta.kdfIterations = PBKDF2_ITERATIONS;
  }

  meta.consecutiveFailures = 0;
  meta.lastAttemptDate = today;
  meta.maxUnlockedPhase = meta.totalPhases - 1;
  sessionAttemptCount = 0; // fresh pool for a future re-lock session
  capStartCount = null;

  // Check if can advance step
  let advanced = false;
  if (canAdvance(meta.currentStep, meta.lastStepChangeDate)) {
    meta.currentStep = Math.min(MAX_STEP, meta.currentStep + 1);
    meta.lastStepChangeDate = today;
    advanced = true;
  }

  // Migrate: vaults created before the export token existed get one generated
  // on the first successful unlock (the vault is about to be re-encrypted).
  if (!vault.exportToken) {
    vault.exportToken = generateTokenB64();
  }

  // Update vault
  vault.successfulUnlockTimestamps.push(new Date().toISOString());
  vault.stepLog.push({
    date: today,
    mode: 'unlock',
    success: true,
    newStep: meta.currentStep,
  });

  // Move the bounded pre-unlock log (failures included) into the encrypted
  // vault now that it can be opened. Malformed legacy entries are dropped so
  // they cannot break the history renderer.
  if (Array.isArray(meta.attemptLog)) {
    const validEntries = meta.attemptLog.filter(isValidLogEntry);
    if (validEntries.length > 0) vault.stepLog.push(...validEntries);
  }
  meta.attemptLog = [];

  if (vault.stepLog.length > MAX_VAULT_LOG) {
    vault.stepLog.splice(0, vault.stepLog.length - MAX_VAULT_LOG);
  }
  if (vault.successfulUnlockTimestamps.length > MAX_VAULT_LOG) {
    vault.successfulUnlockTimestamps.splice(
      0,
      vault.successfulUnlockTimestamps.length - MAX_VAULT_LOG
    );
  }

  // The vault ciphertext is written before meta (meta.integrity hashes it);
  // persistVault rolls both back if any write fails.
  const vaultEncrypted = await encryptVaultAsync(
    vault,
    password,
    loadSalt(),
    meta.kdfIterations
  );
  await persistVault(meta, { vaultRaw: vaultEncrypted });

  return {
    success: true,
    currentStep: meta.currentStep,
    advanced,
    vault,
  };
}

// ---- Sealed Backup Bundle ----
// JSON value layout (everything after the single date key):
//   legacy: [6 hex: len(vault)][vault_ct][6 hex: len(meta)][meta_ct]
//           [6 hex: len(fases)][fases_ct][salt][HMAC(64 hex)]
//   v2:     "v2:" [6 hex: PBKDF2 iterations] + the legacy layout above
// Encrypted segments come first (as requested); the salt is public by design;
// the HMAC is keyed by the export token living inside the encrypted vault.
// Legacy backups used 600k iterations; the header lets future counts stay readable.

function hexLenPrefix(length) {
  return length.toString(16).padStart(6, '0');
}

const MIN_KDF_ITERATIONS = 100_000; // reject crafted v2 headers that weaken the KDF

function parseBackupBundle(value) {
  if (typeof value !== 'string') throw new Error('bundle inválido');

  let iterations = PBKDF2_ITERATIONS;
  let body = value;
  if (value.startsWith('v2:')) {
    const hex = value.slice(3, 9);
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) throw new Error('versão inválida');
    iterations = parseInt(hex, 16);
    if (!Number.isInteger(iterations) || iterations < MIN_KDF_ITERATIONS) {
      throw new Error('iterações inválidas');
    }
    body = value.slice(9);
  }

  let pos = 0;
  const read = (n) => {
    if (pos + n > body.length) throw new Error('bundle curto');
    const s = body.slice(pos, pos + n);
    pos += n;
    return s;
  };
  const readLen = () => {
    const hex = read(6);
    const n = parseInt(hex, 16);
    if (!isFinite(n)) throw new Error('prefixo inválido');
    return n;
  };

  const vaultCt = read(readLen());
  const metaCt = read(readLen());
  const fasesCt = read(readLen());
  const salt = read(24);  // base64 of the 16-byte salt
  const hmac = read(64);  // hex HMAC-SHA256

  return { vaultCt, metaCt, fasesCt, salt, hmac, iterations };
}

// Rejects decryptable but malformed backups before they overwrite a working vault.
function validateImportedData(meta, vault, fases) {
  if (!meta || typeof meta !== 'object') {
    throw unlockError('backupMetadataInvalid', 'Backup sem metadados válidos.');
  }
  if (typeof meta.phase0 !== 'string' || !meta.phase0.trim()) {
    throw unlockError('backupPhase0Invalid', 'Backup com Fase 0 inválida.');
  }
  if (meta.name !== undefined) {
    if (
      typeof meta.name !== 'string' ||
      !meta.name.trim() ||
      meta.name.trim().length > MAX_VAULT_NAME_LENGTH
    ) {
      throw unlockError('backupNameInvalid', 'Backup com nome de cofre inválido.');
    }
  }
  if (!Number.isInteger(meta.totalPhases) || meta.totalPhases < 4 || meta.totalPhases > 11) {
    throw unlockError('backupPhaseCountInvalid', 'Backup com número de fases inválido.');
  }
  if (!Number.isInteger(meta.currentStep) || meta.currentStep < MIN_STEP || meta.currentStep > MAX_STEP) {
    throw unlockError('backupStepInvalid', 'Backup com Step inválido.');
  }
  if (!isValidDateString(meta.createdAt)) {
    throw unlockError('backupDateInvalid', 'Backup com data inválida.');
  }
  if (
    meta.lastStepChangeDate !== undefined
    && !isValidDateString(meta.lastStepChangeDate)
  ) {
    throw unlockError('backupDateInvalid', 'Backup com data inválida.');
  }
  if (
    meta.lastAttemptDate !== undefined
    && meta.lastAttemptDate !== null
    && !isValidDateString(meta.lastAttemptDate)
  ) {
    throw unlockError('backupDateInvalid', 'Backup com data inválida.');
  }
  if (
    meta.consecutiveFailures !== undefined
    && (!Number.isInteger(meta.consecutiveFailures) || meta.consecutiveFailures < 0)
  ) {
    throw unlockError('backupTrackingInvalid', 'Backup com estado de tentativas inválido.');
  }
  if (
    meta.maxUnlockedPhase !== undefined
    && (!Number.isInteger(meta.maxUnlockedPhase) || meta.maxUnlockedPhase < 0)
  ) {
    throw unlockError('backupTrackingInvalid', 'Backup com estado de tentativas inválido.');
  }
  if (
    meta.attemptLog !== undefined
    && (!Array.isArray(meta.attemptLog) || !meta.attemptLog.every(isValidLogEntry))
  ) {
    throw unlockError('backupHistoryInvalid', 'Backup com histórico inválido.');
  }
  if (!Array.isArray(fases) || fases.length !== meta.totalPhases - 2) {
    throw unlockError('backupPhasesInconsistent', 'Backup com fases intermediárias inconsistentes.');
  }
  if (!fases.every((fase) => typeof fase === 'string' && fase.trim())) {
    throw unlockError('backupPhaseEmpty', 'Backup com fase intermediária vazia.');
  }
  if (!vault || typeof vault !== 'object') {
    throw unlockError('backupVaultInvalid', 'Backup sem cofre válido.');
  }
  if (
    !Array.isArray(vault.stepLog)
    || !vault.stepLog.every(isValidLogEntry)
    || !Array.isArray(vault.successfulUnlockTimestamps)
    || !vault.successfulUnlockTimestamps.every((ts) => typeof ts === 'string')
  ) {
    throw unlockError('backupHistoryInvalid', 'Backup com histórico inválido.');
  }
  if (typeof vault.exportToken !== 'string' || !vault.exportToken) {
    throw unlockError('backupTokenMissing', 'Backup sem token de exportação.');
  }
}

// ---- Export (requires an unlocked session: sessionPassword + sessionVault) ----

async function exportBackup() {
  const meta = loadMeta();
  if (!meta || !activeVaultId || !sessionUnlocked || !sessionPassword || !sessionVault) {
    throw unlockError('unlockToExport', 'Desbloqueie o cofre para exportar.');
  }

  const iterations =
    Number.isInteger(meta.kdfIterations) && meta.kdfIterations >= MIN_KDF_ITERATIONS
      ? meta.kdfIterations
      : PBKDF2_ITERATIONS;
  // The vault id keys the JSON and doubles as the second salt for meta/fases.
  // Changing it invalidates the encryption, so it is authenticated by design.
  const dataKey = activeVaultId;
  const metaSaltB64 = await deriveMetaSaltB64(dataKey);

  const metaCt = await encryptVaultAsync(meta, sessionPassword, metaSaltB64, iterations);

  const obfRaw = loadPhasesObfRaw();
  const fases = obfRaw ? JSON.parse(deobfuscate(obfRaw)) : [];
  const fasesCt = await encryptVaultAsync(fases, sessionPassword, metaSaltB64, iterations);

  const vaultCt = loadVaultRaw(); // exact current ciphertext (matches meta.integrity)
  const salt = loadSalt();

  const content =
    'v2:' + hexLenPrefix(iterations) +
    hexLenPrefix(vaultCt.length) + vaultCt +
    hexLenPrefix(metaCt.length) + metaCt +
    hexLenPrefix(fasesCt.length) + fasesCt +
    salt;

  const hmac = await hmacSha256Hex(sessionVault.exportToken, content);

  return {
    dataKey,
    createdAt: meta.createdAt,
    json: { [dataKey]: content + hmac },
  };
}

// ---- Import (password required: meta/fases are sealed with the data key) ----

// New backups carry the vault id as the JSON key. Reuse it when it is free so
// restoring a deleted vault keeps its identity; otherwise generate a new id and
// never overwrite an existing vault.
function resolveImportId(dataKey) {
  if (VAULT_ID_PATTERN.test(dataKey) && !vaultExists(dataKey)) return dataKey;
  return generateVaultId();
}

async function importBackup(value, dataKey, password) {
  let segments;
  try {
    segments = parseBackupBundle(value);
  } catch {
    throw unlockError('backupInvalidFormat', 'Formato de backup inválido ou incompatível.');
  }
  const { vaultCt, metaCt, fasesCt, salt, hmac, iterations } = segments;

  const metaSaltB64 = await deriveMetaSaltB64(dataKey);

  let meta, vault, fases;
  try {
    meta = await decryptVaultAsync(metaCt, password, metaSaltB64, iterations);
    vault = await decryptVaultAsync(vaultCt, password, salt, iterations);
    fases = await decryptVaultAsync(fasesCt, password, metaSaltB64, iterations);
  } catch {
    throw unlockError('backupWrongPassword', 'Senha incorreta ou arquivo corrompido.');
  }

  validateImportedData(meta, vault, fases);

  // Tamper-evident check: the export token is only obtainable by decrypting
  // the vault — a dumped localStorage cannot re-forge the HMAC.
  const content = value.slice(0, value.length - 64);
  const expected = await hmacSha256Hex(vault.exportToken, content);
  if (expected !== hmac) {
    throw unlockError('backupTampered', 'Arquivo adulterado: a verificação de integridade falhou.');
  }

  // Persist in the local format (meta plaintext, phases XOR-obfuscated,
  // vault reusing the exact ciphertext from the bundle — same key material).
  // Phase reveal progress (maxUnlockedPhase) is session-scoped, never stored
  // across sessions — a fresh import must start fully locked, the same state
  // a page reload produces.
  const id = resolveImportId(dataKey);
  meta.version = 2;
  meta.kdfIterations = iterations;
  meta.name = meta.name ? meta.name.trim() : t('common.importedVaultName');
  if (!Array.isArray(meta.attemptLog)) meta.attemptLog = [];
  meta.maxUnlockedPhase = 0;
  await persistVault(meta, {
    phasesObf: obfuscate(JSON.stringify(fases)),
    salt,
    vaultRaw: vaultCt,
  }, id);

  return { id, meta };
}
