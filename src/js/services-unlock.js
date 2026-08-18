// === SERVICE LAYER: UNLOCK MODULE ===
// Unified attempt (fuzzy training + decryption), success/failure accounting,
// full vault load, export/import.

// ---- Unified Attempt (single input, no mode selector) ----
// Every submission consumes one slot of the session attempt pool.
// The app decides automatically what the input is:
//   * fuzzy hit on an intermediate (>=75%, not the last one, <=80%) → training reveal;
//   * fuzzy hit on the LAST intermediate (>=75%) → could be the final password → decrypt;
//   * strong match (>80%) → worth a decrypt attempt;
//   * no fuzzy hit → password attempt → decrypt.
// Once the last intermediate (N-2) is released, remaining attempts cap at
// FINAL_ATTEMPTS_CAP. When the pool reaches 0 the user lost: surrender.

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
    best.ratio > 0.80;                                    // strong match → worth decrypting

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

  if (best.ratio >= SIMILARITY_THRESHOLD && best.index >= 0) {
    // ---- TRAINING SUCCESS (no penalty accounting) ----
    const newMax = Math.max(meta.maxUnlockedPhase, best.index + 1);
    if (newMax !== meta.maxUnlockedPhase) {
      meta.maxUnlockedPhase = newMax;
    }
    saveMeta(meta);
    pushSessionLog({
      date: todayStr(),
      mode: 'train',
      success: true,
      similarity: best.ratio,
      phaseMatched: best.index,
    });

    const end = finalizeAttempt(meta);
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

  // ---- PASSWORD FAILURE ----
  // Reveal all intermediates for review (last stage released → cap applies).
  meta.maxUnlockedPhase = Math.max(meta.maxUnlockedPhase, meta.totalPhases - 2);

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
  saveMeta(meta);

  pushSessionLog({ date: today, mode: 'unlock', success: false });

  const end = finalizeAttempt(meta);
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

function finalizeAttempt(meta) {
  const { remaining, capped } = getRemainingAttempts(meta);
  if (remaining > 0) {
    return { surrendered: false, remaining, capped };
  }
  const reveal = revealIntermediatePhases();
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

  // Check if can advance step
  let advanced = false;
  if (canAdvance(meta.currentStep, meta.lastStepChangeDate)) {
    meta.currentStep = Math.min(MAX_STEP, meta.currentStep + 1);
    meta.lastStepChangeDate = today;
    advanced = true;
  }

  saveMeta(meta);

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

  const vaultEncrypted = await encryptVaultAsync(vault, password, loadSalt());
  saveVaultRaw(vaultEncrypted);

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

// ---- Export / Import ----

function exportVault() {
  return exportAll();
}

function importVault(jsonData) {
  importAll(jsonData);
}
