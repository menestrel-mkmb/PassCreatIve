// === SERVICE LAYER: CREATE & TRAIN MODULE ===
// Vault creation, unified attempt accounting, and surrender reveal.

const SIMILARITY_THRESHOLD = 0.75;
const MAX_ATTEMPTS_BEFORE_REVEAL = 10; // total attempt pool per session
const FINAL_ATTEMPTS_CAP = 3;          // max final-password tries once the last intermediate is released

// Session-level attempt counter (consumed by every attempt; resets on page reload or unlock)
let sessionAttemptCount = 0;

// ---- Session log helper (kept in memory until a successful unlock persists it) ----

function pushSessionLog(entry) {
  if (typeof _sessionLog === 'undefined') {
    window._sessionLog = [];
  }
  window._sessionLog.push(entry);
}

// ---- Remaining attempts ----
// The pool starts at MAX_ATTEMPTS_BEFORE_REVEAL. Once the last intermediate
// phase (N-2) has been released, the remaining pool is capped at FINAL_ATTEMPTS_CAP:
// there is nothing left to train, only the final password remains.

function getRemainingAttempts(meta) {
  let remaining = MAX_ATTEMPTS_BEFORE_REVEAL - sessionAttemptCount;
  const lastReleased = !!(
    meta &&
    typeof meta.totalPhases === 'number' &&
    meta.totalPhases >= 2 &&
    meta.maxUnlockedPhase >= meta.totalPhases - 2
  );
  if (lastReleased && remaining > FINAL_ATTEMPTS_CAP) {
    remaining = FINAL_ATTEMPTS_CAP;
  }
  return { remaining: Math.max(0, remaining), capped: lastReleased };
}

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

  // Creation-time inferences (the fuzzy unlock flow depends on them):
  // 1. The final password must NOT appear inside any previous stage.
  // 2. The last intermediate (N-2) must be >= 75% similar to the final password,
  //    so typing the password is recognized as "the last stage" and triggers decryption.
  const final = phases[phases.length - 1];
  const lastIntermediate = phases[phases.length - 2];
  for (let i = 0; i < phases.length - 1; i++) {
    if (phases[i].includes(final)) {
      throw new Error('A senha final não pode estar contida em nenhuma fase anterior (fases devem ser abreviações, não repetições).');
    }
  }
  if (similarity(lastIntermediate, final) < SIMILARITY_THRESHOLD) {
    throw new Error(
      'A última fase intermediária precisa ter ao menos 75% de similaridade com a senha final (ex.: remover espaços/pontuação mantém alta similaridade).'
    );
  }

  const totalPhases = phases.length;
  const phase0 = phases[0];
  const intermediates = phases.slice(1, totalPhases - 1);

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

  // Create vault (exportToken lives inside the encrypted vault: it only
  // becomes reachable after a successful unlock and keys the backup HMAC).
  const vault = {
    stepLog: [],
    successfulUnlockTimestamps: [],
    exportToken: generateTokenB64(),
  };

  // Encrypt vault with final phase (worker-backed, falls back to main thread)
  const vaultEncrypted = await encryptVaultAsync(vault, final, salt);

  // Persist order matters: phases/salt/vault BEFORE meta, because
  // meta.integrity hashes the stored values of the other three keys.
  savePhasesObfRaw(obfuscated);
  saveSalt(salt);
  saveVaultRaw(vaultEncrypted);
  await saveMeta(meta);

  return { meta, intermediates };
}

// ---- Reveal Intermediate Phases (surrender / max attempts) ----
// Reveals all intermediate phases (NOT the final password).
// Applies penalty (regresses step), logs defeat, and exhausts the attempt pool:
// after surrendering there are no more attempts this session.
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
  // If the user is already (or ended) at Step 0, the password is clearly not
  // being memorized → recommend deleting the vault.
  if (meta.currentStep === 0) {
    shouldRecommendDelete = true;
  }

  saveMeta(meta);

  pushSessionLog({
    date: todayStr(),
    mode: 'surrender',
    success: false,
    attemptCount: sessionAttemptCount,
  });

  // Pool exhausted: stays at 0, no more attempts this session.
  sessionAttemptCount = MAX_ATTEMPTS_BEFORE_REVEAL;

  return {
    currentStep: meta.currentStep,
    maxUnlockedPhase: meta.maxUnlockedPhase,
    shouldRecommendDelete,
  };
}
