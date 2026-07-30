// === SERVICE LAYER: UNLOCK MODULE ===
// Attempt unlock, load decrypted vault, export/import.

// ---- Attempt Unlock ----

async function attemptUnlock(password) {
  const meta = loadMeta();
  if (!meta) throw new Error('Nenhum cofre encontrado.');

  const salt = loadSalt();
  if (!salt) throw new Error('Salt não encontrado.');

  const vaultRaw = loadVaultRaw();
  if (!vaultRaw) throw new Error('Cofre criptografado não encontrado.');

  const obfRaw = loadPhasesObfRaw();
  const intermediates = obfRaw ? JSON.parse(deobfuscate(obfRaw)) : [];

  let vault;
  try {
    vault = await decryptVault(vaultRaw, password, salt);
  } catch {
    // ---- FAILURE ----
    const today = todayStr();

    // Increment attempt counter
    sessionAttemptCount++;

    // Update maxUnlockedPhase
    meta.maxUnlockedPhase = Math.max(0, meta.totalPhases - 2);

    // Handle consecutive failures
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

    let shouldRecommendDelete = false;
    let stepDegraded = false;
    let surrendered = false;

    // Check max attempts first (surrender regardless of consecutive failures)
    if (sessionAttemptCount >= MAX_ATTEMPTS_BEFORE_REVEAL) {
      const reveal = revealIntermediatePhases();
      shouldRecommendDelete = reveal.shouldRecommendDelete;
      stepDegraded = true;
      surrendered = true;
    } else {
      // Penalty check only if not already surrendered
      if (meta.consecutiveFailures >= 2) {
        const penaltyResult = applyPenalty(meta);
        shouldRecommendDelete = penaltyResult.shouldRecommendDelete;
        stepDegraded = true;
      }
    }

    saveMeta(meta);

    // We can't update vault (it's encrypted), but we want to log.
    // Store failure log in a session-only array.
    if (typeof _sessionLog === 'undefined') {
      window._sessionLog = [];
    }
    _sessionLog.push({
      date: today,
      mode: 'unlock',
      success: false,
    });

    return {
      success: false,
      phasesVisible: [meta.phase0, ...intermediates],
      maxUnlockedPhase: meta.maxUnlockedPhase,
      currentStep: meta.currentStep,
      shouldRecommendDelete,
      stepDegraded,
      surrendered,
      attemptCount: sessionAttemptCount,
    };
  }

  // ---- SUCCESS ----
  const today = todayStr();

  meta.consecutiveFailures = 0;
  meta.lastAttemptDate = today;
  meta.maxUnlockedPhase = meta.totalPhases - 1;
  sessionAttemptCount = 0; // reset on successful unlock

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

  const vaultEncrypted = await encryptVault(vault, password, salt);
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
  return decryptVault(vaultRaw, password, salt);
}

// ---- Export / Import ----

function exportVault() {
  return exportAll();
}

function importVault(jsonData) {
  importAll(jsonData);
}
