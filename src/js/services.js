// === SERVICE LAYER: CREATE & TRAIN MODULE ===
// Vault creation, training mode, and surrender reveal.

const SIMILARITY_THRESHOLD = 0.75;
const MAX_ATTEMPTS_BEFORE_REVEAL = 10;

// Session-level attempt counter (resets on unlock or page reload)
let sessionAttemptCount = 0;

// ---- Create Vault ----

async function createVault(persona, phases) {
  // Validate
  if (!Array.isArray(phases) || phases.length < 3 || phases.length > 10) {
    throw new Error('O cofre precisa ter entre 3 e 10 fases.');
  }
  const lastPhase = phases[phases.length - 1];
  if (!lastPhase || lastPhase.trim().length === 0) {
    throw new Error('A última fase (senha final) não pode ser vazia.');
  }
  for (let i = 0; i < phases.length; i++) {
    if (!phases[i] || phases[i].trim().length === 0) {
      throw new Error(`A fase ${i} não pode ser vazia.`);
    }
  }

  const totalPhases = phases.length;
  const phase0 = phases[0];
  const intermediates = phases.slice(1, totalPhases - 1);
  const final = phases[totalPhases - 1];

  // Generate salt
  const salt = generateSalt();

  // Obfuscate intermediates
  const obfuscated = obfuscate(JSON.stringify(intermediates));

  // Create meta
  const today = todayStr();
  const meta = {
    persona,
    phase0,
    totalPhases,
    currentStep: 0,
    lastStepChangeDate: today,
    createdAt: today,
    maxUnlockedPhase: 0,
    consecutiveFailures: 0,
    lastAttemptDate: null,
  };

  // Create vault
  const vault = {
    stepLog: [],
    successfulUnlockTimestamps: [],
  };

  // Encrypt vault with final phase
  const vaultEncrypted = await encryptVault(vault, final, salt);

  // Persist
  saveMeta(meta);
  savePhasesObfRaw(obfuscated);
  saveSalt(salt);
  saveVaultRaw(vaultEncrypted);

  return { meta, intermediates };
}

// ---- Train Phase ----

function trainPhase(input) {
  const meta = loadMeta();
  if (!meta) throw new Error('Nenhum cofre encontrado.');

  const obfRaw = loadPhasesObfRaw();
  if (!obfRaw) throw new Error('Dados de fases ausentes.');

  const intermediates = JSON.parse(deobfuscate(obfRaw));
  const result = findBestMatch(input, intermediates);

  // Increment attempt counter for surrender tracking
  sessionAttemptCount++;

  if (result.ratio >= SIMILARITY_THRESHOLD && result.index >= 0) {
    const newMax = Math.max(meta.maxUnlockedPhase, result.index + 1);
    if (newMax !== meta.maxUnlockedPhase) {
      meta.maxUnlockedPhase = newMax;
      saveMeta(meta);
    }

    // Log the attempt
    if (typeof _sessionLog === 'undefined') {
      window._sessionLog = [];
    }
    _sessionLog.push({
      date: todayStr(),
      mode: 'train',
      success: true,
      similarity: result.ratio,
      phaseMatched: result.index,
    });

    sessionAttemptCount = 0; // reset on success
    return {
      success: true,
      matchedPhase: result.index,
      ratio: result.ratio,
      maxUnlockedPhase: meta.maxUnlockedPhase,
    };
  }

  // Log failed attempt
  if (typeof _sessionLog === 'undefined') {
    window._sessionLog = [];
  }
  _sessionLog.push({
    date: todayStr(),
    mode: 'train',
    success: false,
    similarity: result.ratio,
  });

  // Check if max attempts reached
  if (sessionAttemptCount >= MAX_ATTEMPTS_BEFORE_REVEAL) {
    const reveal = revealIntermediatePhases();
    return {
      success: false,
      bestRatio: result.ratio,
      maxUnlockedPhase: reveal.maxUnlockedPhase,
      surrendered: true,
      currentStep: reveal.currentStep,
      shouldRecommendDelete: reveal.shouldRecommendDelete,
      attemptCount: sessionAttemptCount,
    };
  }

  return {
    success: false,
    bestRatio: result.ratio,
    maxUnlockedPhase: meta.maxUnlockedPhase,
    surrendered: false,
    attemptCount: sessionAttemptCount,
  };
}

// ---- Reveal Intermediate Phases (surrender / max attempts) ----
// Reveals all intermediate phases (NOT the final password).
// Applies penalty (regresses step), logs defeat.
// The final phase remains encrypted — zero-knowledge preserved.

function revealIntermediatePhases() {
  const meta = loadMeta();
  if (!meta) throw new Error('Nenhum cofre encontrado.');

  // Reveal all intermediate phases (N-2 is the last intermediate, N-1 is final)
  meta.maxUnlockedPhase = Math.max(meta.maxUnlockedPhase, meta.totalPhases - 2);

  // Apply penalty: regress step by 1 (min 0), reset date, zero failures
  let shouldRecommendDelete = false;
  if (meta.currentStep > 0) {
    const penaltyResult = applyPenalty(meta);
    shouldRecommendDelete = penaltyResult.shouldRecommendDelete;
  }

  saveMeta(meta);

  // Log surrender in session log
  if (!window._sessionLog) window._sessionLog = [];
  window._sessionLog.push({
    date: todayStr(),
    mode: 'surrender',
    success: false,
    attemptCount: sessionAttemptCount,
  });

  // Reset counter
  sessionAttemptCount = 0;

  return {
    currentStep: meta.currentStep,
    maxUnlockedPhase: meta.maxUnlockedPhase,
    shouldRecommendDelete,
  };
}