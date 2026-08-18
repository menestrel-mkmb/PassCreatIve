// === SERVICE LAYER: UNLOCK MODULE ===
// Unified attempt (fuzzy training + decryption), success/failure accounting,
// full vault load, export/import.

// ---- Unified Attempt (single input, no mode selector) ----
// Every submission consumes one slot of the session attempt pool.
// The app decides automatically what the input is:
//   * strong match (>=80%) → release the matched intermediate AND every phase
//     before it (already released phases stay released until reload/relock);
//   * near match (75% to <80%) → phase recognized but stays blocked (no penalty);
//   * fuzzy hit on the LAST intermediate (>=75%) → could be the final password → decrypt;
//   * strong match (>80%) → worth a decrypt attempt;
//   * no fuzzy hit → password attempt → decrypt.
// Once the last intermediate (N-2) is released, remaining attempts cap at
// FINAL_ATTEMPTS_CAP. When the pool reaches 0 the user lost: surrender.

// Phases are only released when the input matches them this strongly.
const SIMILARITY_RELEASE_THRESHOLD = 0.80;

async function attemptCombined(input) {
  const meta = loadMeta();
  if (!meta) throw new Error('Nenhum cofre encontrado.');

  const salt = loadSalt();
  const vaultRaw = loadVaultRaw();
  if (!salt || !vaultRaw) throw new Error('Dados do cofre ausentes.');

  // Every attempt (training or password) consumes one slot.
  sessionAttemptCount++;

  const obfRaw = loadPhasesObfRaw();
  const intermediates = obfRaw ? JSON.parse(deobfuscate(obfRaw)) : [];
  const lastInterIndex = intermediates.length - 1;

  const best = findBestMatch(input, intermediates);
  const isLastInter = best.index === lastInterIndex;

  const needsDecrypt =
    best.ratio < SIMILARITY_THRESHOLD ||                  // no fuzzy hit → password attempt
    (best.ratio >= SIMILARITY_THRESHOLD && isLastInter) || // last intermediate → maybe the password
    best.ratio > SIMILARITY_RELEASE_THRESHOLD;             // strong match → worth decrypting

  let vault = null;
  if (needsDecrypt) {
    try {
      vault = await decryptVaultAsync(vaultRaw, input, salt);
    } catch {
      vault = null;
    }
  }

  if (vault) {
    // ---- SUCCESS ----
    return await applyUnlockSuccess(vault, input, meta, intermediates);
  }

  // ---- TRAINING: release the matched phase + every phase before it ----
  // maxUnlockedPhase is monotonic, so already-released phases are naturally
  // skipped — the guess only ever progresses to a phase that is still blocked.
  if (best.ratio >= SIMILARITY_RELEASE_THRESHOLD && best.index >= 0) {
    const newMax = Math.max(meta.maxUnlockedPhase, best.index + 1);
    if (newMax !== meta.maxUnlockedPhase) {
      meta.maxUnlockedPhase = newMax;
    }
    // Await the save: renderApp() reloads meta from storage right after this
    // promise resolves, so a fire-and-forget write would make the UI lag by one
    // attempt (phase unlocked in feedback but still shown blocked on the cards).
    await saveMeta(meta);
    pushSessionLog({
      date: todayStr(),
      mode: 'train',
      success: true,
      similarity: best.ratio,
      phaseMatched: best.index,
    });

    const end = await finalizeAttempt(meta);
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
    await saveMeta(meta);
    pushSessionLog({
      date: todayStr(),
      mode: 'train',
      success: false,
      similarity: best.ratio,
      phaseMatched: best.index,
    });

    const end = await finalizeAttempt(meta);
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
  if (meta.lastAttemptDate) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);
    if (meta.lastAttemptDate === yesterdayStr) {
      meta.consecutiveFailures++;
    } else {
      meta.consecutiveFailures = 1;
    }
  } else {
    meta.consecutiveFailures = 1;
  }
  meta.lastAttemptDate = today;
  await saveMeta(meta);

  pushSessionLog({ date: today, mode: 'unlock', success: false });

  const end = await finalizeAttempt(meta);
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
    saveMeta(meta);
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

async function finalizeAttempt(meta) {
  const { remaining, capped } = getRemainingAttempts(meta);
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

async function applyUnlockSuccess(vault, password, meta, intermediates) {
  const today = todayStr();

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

  // Merge any session logs into vault
  if (window._sessionLog && window._sessionLog.length > 0) {
    vault.stepLog.push(...window._sessionLog);
    window._sessionLog = [];
  }

  // Persist order matters: the vault ciphertext must be written BEFORE meta,
  // because meta.integrity hashes the stored vault raw.
  const vaultEncrypted = await encryptVaultAsync(vault, password, loadSalt());
  saveVaultRaw(vaultEncrypted);
  await saveMeta(meta);

  return {
    success: true,
    currentStep: meta.currentStep,
    advanced,
    allPhases: [meta.phase0, ...intermediates, password],
    maxUnlockedPhase: meta.maxUnlockedPhase,
  };
}

// ---- Full Vault Load (requires session unlock) ----

async function loadVaultDecrypted(password) {
  const salt = loadSalt();
  const vaultRaw = loadVaultRaw();
  if (!salt || !vaultRaw) throw new Error('Dados ausentes.');
  return decryptVaultAsync(vaultRaw, password, salt);
}

// ---- Sealed Backup Bundle ----
// JSON value layout (everything after the single date key):
//   [6 hex: len(vault)][vault_ct][6 hex: len(meta)][meta_ct][6 hex: len(fases)][fases_ct][salt][HMAC(64 hex)]
// Encrypted segments come first (as requested); the salt is public by design;
// the HMAC is keyed by the export token living inside the encrypted vault.

function hexLenPrefix(length) {
  return length.toString(16).padStart(6, '0');
}

function parseBackupBundle(value) {
  let pos = 0;
  const read = (n) => {
    if (pos + n > value.length) throw new Error('bundle curto');
    const s = value.slice(pos, pos + n);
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

  return { vaultCt, metaCt, fasesCt, salt, hmac };
}

// ---- Export (requires an unlocked session: sessionPassword + sessionVault) ----

async function exportBackup() {
  const meta = loadMeta();
  if (!meta || !sessionUnlocked || !sessionPassword || !sessionVault) {
    throw new Error('Desbloqueie o cofre para exportar.');
  }

  const dataKey = meta.createdAt; // day the vault was created (stable key)
  const metaSaltB64 = await deriveMetaSaltB64(dataKey);

  const metaCt = await encryptVaultAsync(meta, sessionPassword, metaSaltB64);

  const obfRaw = loadPhasesObfRaw();
  const fases = obfRaw ? JSON.parse(deobfuscate(obfRaw)) : [];
  const fasesCt = await encryptVaultAsync(fases, sessionPassword, metaSaltB64);

  const vaultCt = loadVaultRaw(); // exact current ciphertext (matches meta.integrity)
  const salt = loadSalt();

  const content =
    hexLenPrefix(vaultCt.length) + vaultCt +
    hexLenPrefix(metaCt.length) + metaCt +
    hexLenPrefix(fasesCt.length) + fasesCt +
    salt;

  const hmac = await hmacSha256Hex(sessionVault.exportToken, content);

  return { dataKey, json: { [dataKey]: content + hmac } };
}

// ---- Import (password required: meta/fases are sealed with the date-derived salt) ----

async function importBackup(value, dataKey, password) {
  let segments;
  try {
    segments = parseBackupBundle(value);
  } catch {
    throw new Error('Formato de backup inválido ou incompatível.');
  }
  const { vaultCt, metaCt, fasesCt, salt, hmac } = segments;

  const metaSaltB64 = await deriveMetaSaltB64(dataKey);

  let meta, vault, fases;
  try {
    meta = await decryptVaultAsync(metaCt, password, metaSaltB64);
    vault = await decryptVaultAsync(vaultCt, password, salt);
    fases = await decryptVaultAsync(fasesCt, password, metaSaltB64);
  } catch {
    throw new Error('Senha incorreta ou arquivo corrompido.');
  }

  // Tamper-evident check: the export token is only obtainable by decrypting
  // the vault — a dumped localStorage cannot re-forge the HMAC.
  const content = value.slice(0, value.length - 64);
  const expected = await hmacSha256Hex(vault.exportToken, content);
  if (expected !== hmac) {
    throw new Error('Arquivo adulterado: a verificação de integridade falhou.');
  }

  // Persist in the local format (meta plaintext, phases XOR-obfuscated,
  // vault reusing the exact ciphertext from the bundle — same key material).
  // Phase reveal progress (maxUnlockedPhase) is session-scoped, never stored
  // across sessions — a fresh import must start fully locked, the same state
  // a page reload produces (see main.js reset-on-load).
  meta.maxUnlockedPhase = 0;
  savePhasesObfRaw(obfuscate(JSON.stringify(fases)));
  saveSalt(salt);
  saveVaultRaw(vaultCt);
  await saveMeta(meta);

  return meta;
}
