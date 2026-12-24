// === SERVICE LAYER: CREATE & TRAIN MODULE ===
// Vault creation, unified attempt accounting, and surrender reveal.

const SIMILARITY_THRESHOLD = 0.75;
const MAX_ATTEMPTS_BEFORE_REVEAL = 10; // total attempt pool per session
const FINAL_ATTEMPTS_CAP = 3;          // max final-password tries once the last intermediate is released
const SIMILARITY_BLOCK_THRESHOLD = 0.8; // creation-time: previous phases must not resemble the password this much

function serviceError(code, message, params, extra = {}) {
  const err = new Error(message);
  err.code = code;
  if (params) err.params = params;
  return Object.assign(err, extra);
}

// Session-level attempt counter (consumed by every attempt; resets on page reload or unlock)
let sessionAttemptCount = 0;

// Snapshot of sessionAttemptCount when the final-password cap engages (the last
// intermediate N-2 is released). Once engaged, only FINAL_ATTEMPTS_CAP tries
// remain — the counter actually decrements from that budget.
let capStartCount = null;

// Switching vaults starts a fresh session for the newly opened vault, the same
// way a page reload does today.
function resetAttemptSession() {
  sessionAttemptCount = 0;
  capStartCount = null;
}

function normalizeVaultName(name) {
  const value = typeof name === 'string' ? name.trim() : '';
  if (value.length > MAX_VAULT_NAME_LENGTH) {
    throw serviceError(
      'nameTooLong',
      `O nome do cofre deve ter no máximo ${MAX_VAULT_NAME_LENGTH} caracteres.`,
      { max: MAX_VAULT_NAME_LENGTH },
      { field: 'name' }
    );
  }
  return value;
}

// Automatic name for imports with an invalid/missing name. Keeps the local
// date/time and fits inside the 60-character vault name limit.
function autoVaultName(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const date = `${year}-${month}-${day} ${hours}:${minutes}`;
  return t('common.autoImportedName', { date });
}

// Rename re-validates integrity first: saving meta recomputes integrity, so a
// rename on a tampered vault would overwrite the evidence with a valid hash.
async function renameVault(id, name) {
  const normalized = normalizeVaultName(name);
  if (!normalized) {
    throw serviceError('nameEmpty', 'Digite um nome para o cofre.');
  }
  const meta = loadMeta(id);
  if (!meta) {
    throw serviceError('vaultNotFound', 'Nenhum cofre encontrado.');
  }
  const intact = await verifyVaultIntegrity(id);
  if (!intact) {
    throw serviceError(
      'vaultIntegrityFailed',
      'A integridade deste cofre não pôde ser confirmada. Nada foi alterado.'
    );
  }
  meta.name = normalized;
  await saveMeta(meta, id);
  return meta;
}

// Throws an error that also carries the phase index, so the UI can highlight
// the exact input that was rejected.
function phaseError(phaseIndex, code, message, params) {
  const err = new Error(message);
  err.code = code;
  err.phaseIndex = phaseIndex;
  if (params) err.params = params;
  return err;
}

// ---- Attempt log (bounded, plaintext meta; merged into the vault on unlock) ----
// Meta is not encrypted, so entries must stay non-sensitive: date, mode,
// similarity and step data only — never the typed input.
const MAX_ATTEMPT_LOG = 50;

function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  return (
    date.getFullYear() === year
    && date.getMonth() === month - 1
    && date.getDate() === day
  );
}

function isValidLogEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  if (!isValidDateString(entry.date)) return false;
  if (!['unlock', 'train', 'surrender'].includes(entry.mode)) return false;
  if (entry.success !== undefined && typeof entry.success !== 'boolean') return false;
  if (
    entry.similarity !== undefined
    && (typeof entry.similarity !== 'number'
      || !Number.isFinite(entry.similarity)
      || entry.similarity < 0
      || entry.similarity > 1)
  ) {
    return false;
  }
  for (const key of ['phaseMatched', 'attemptCount']) {
    if (
      entry[key] !== undefined
      && (!Number.isInteger(entry[key]) || entry[key] < 0)
    ) {
      return false;
    }
  }
  if (
    entry.newStep !== undefined
    && (!Number.isInteger(entry.newStep) || entry.newStep < MIN_STEP || entry.newStep > MAX_STEP)
  ) {
    return false;
  }
  return true;
}

function pushMetaLog(meta, entry) {
  if (!Array.isArray(meta.attemptLog)) meta.attemptLog = [];
  meta.attemptLog.push(entry);
  if (meta.attemptLog.length > MAX_ATTEMPT_LOG) {
    meta.attemptLog.splice(0, meta.attemptLog.length - MAX_ATTEMPT_LOG);
  }
}

// ---- Remaining attempts ----
// The pool starts at MAX_ATTEMPTS_BEFORE_REVEAL. Once the last intermediate
// phase (N-2) has been released, the remaining pool is capped at
// FINAL_ATTEMPTS_CAP: there is nothing left to train, only the final password.
// getRemainingAttempts is a pure read; engageFinalCap is the only place that
// starts the cap, so rendering can never change session state.

function engageFinalCap(meta) {
  const lastReleased = !!(
    meta &&
    typeof meta.totalPhases === 'number' &&
    meta.totalPhases >= 2 &&
    meta.maxUnlockedPhase >= meta.totalPhases - 2
  );
  if (lastReleased && capStartCount === null) {
    capStartCount = sessionAttemptCount;
  }
}

function getRemainingAttempts() {
  let remaining;
  if (capStartCount === null) {
    remaining = MAX_ATTEMPTS_BEFORE_REVEAL - sessionAttemptCount;
  } else {
    const capBudget = Math.min(
      MAX_ATTEMPTS_BEFORE_REVEAL - capStartCount,
      FINAL_ATTEMPTS_CAP
    );
    remaining = capBudget - (sessionAttemptCount - capStartCount);
  }
  return { remaining: Math.max(0, remaining), capped: capStartCount !== null };
}

// ---- Create Vault ----

function assertPhaseCountRange(phases) {
  // Phases always include Fase 0 (story) plus the count the user picked
  // (3 to 10), so the array holds 4 to 11 entries.
  if (!Array.isArray(phases) || phases.length < 4 || phases.length > 11) {
    throw serviceError(
      'phaseCountRange',
      'O cofre precisa ter entre 3 e 10 fases além da Fase 0 (história).'
    );
  }
}

// Creation-time rules shared by createVault, the build scripts (demo/landing)
// and tests. Throws phaseError/serviceError with code and phaseIndex.
function validateVaultPhases(phases) {
  assertPhaseCountRange(phases);
  const lastPhase = phases[phases.length - 1];
  if (!lastPhase || lastPhase.trim().length === 0) {
    throw serviceError('finalEmpty', 'A última fase (senha final) não pode ser vazia.');
  }
  for (let i = 0; i < phases.length; i++) {
    if (!phases[i] || phases[i].trim().length === 0) {
      throw phaseError(i, 'phaseEmpty', `A fase ${i} não pode ser vazia.`, { index: i });
    }
  }

  // Creation-time inferences (the fuzzy unlock flow depends on them):
  // 1. The final password must NOT appear inside any previous stage.
  // 2. The last intermediate (N-2) must be >= 75% similar to the final password,
  //    so typing the password is recognized as "the last stage" and triggers decryption.
  // 3. Every other previous stage (0 to N-3) must NOT strongly resemble the
  //    final password — otherwise typing an abbreviation would be confused with
  //    a password attempt. The last intermediate (N-2) is the exception, since
  //    it is required to be >= 75% similar by design.
  const final = phases[phases.length - 1];
  const lastIntermediate = phases[phases.length - 2];
  for (let i = 0; i < phases.length - 1; i++) {
    if (phases[i].includes(final)) {
      throw phaseError(
        i,
        'phaseContainsFinal',
        `A Fase ${i} contém a senha final (Fase ${phases.length - 1}) como parte do texto. ` +
          'Fases anteriores devem ser abreviações, não repetições da senha.',
        { index: i, finalIndex: phases.length - 1 }
      );
    }
  }
  for (let i = 0; i < phases.length - 2; i++) {
    const ratio = similarity(phases[i], final);
    if (ratio >= SIMILARITY_BLOCK_THRESHOLD) {
      throw phaseError(
        i,
        'phaseTooSimilar',
        `A Fase ${i} se parece demais com a senha final (${formatPercent(ratio)} de similaridade). ` +
          'As fases anteriores precisam ser bem diferentes da senha — use uma abreviação mais curta ou palavras distintas.',
        { index: i, similarity: formatPercent(ratio) }
      );
    }
  }
  if (similarity(lastIntermediate, final) < SIMILARITY_THRESHOLD) {
    throw phaseError(
      phases.length - 2,
      'lastIntermediateSimilarity',
      'A última fase intermediária precisa ter ao menos 75% de similaridade com a senha final (ex.: remover espaços/pontuação mantém alta similaridade).'
    );
  }
}

async function createVault(phases, name) {
  assertPhaseCountRange(phases);
  const vaultName = normalizeVaultName(name)
    || t('common.defaultVaultName', { number: listVaultIds().length + 1 });
  validateVaultPhases(phases);

  const final = phases[phases.length - 1];
  const totalPhases = phases.length;
  const phase0 = phases[0];
  const intermediates = phases.slice(1, totalPhases - 1);

  // Each vault is an independent set of four localStorage keys.
  const id = generateVaultId();

  // Generate salt
  const salt = generateSalt();

  // Obfuscate intermediates
  const obfuscated = obfuscate(JSON.stringify(intermediates));

  // Create meta
  const today = todayStr();
  const meta = {
    version: 2,
    name: vaultName,
    kdfIterations: PBKDF2_ITERATIONS,
    phase0,
    totalPhases,
    currentStep: 0,
    lastStepChangeDate: today,
    createdAt: today,
    maxUnlockedPhase: 0,
    consecutiveFailures: 0,
    lastAttemptDate: null,
    attemptLog: [],
  };

  // Create vault (exportToken lives inside the encrypted vault: it only
  // becomes reachable after a successful unlock and keys the backup HMAC).
  const vault = {
    stepLog: [],
    successfulUnlockTimestamps: [],
    exportToken: generateTokenB64(),
  };

  // Encrypt vault with final phase (worker-backed, falls back to main thread)
  const vaultEncrypted = await encryptVaultAsync(vault, final, salt, meta.kdfIterations);

  // Persist order matters: phases/salt/vault BEFORE meta, because
  // meta.integrity hashes the stored values of the other three keys.
  // persistVault rolls all keys back if any write fails.
  await persistVault(meta, {
    phasesObf: obfuscated,
    salt,
    vaultRaw: vaultEncrypted,
  }, id);

  return id;
}

// ---- Reveal Intermediate Phases (surrender / max attempts) ----
// Reveals all intermediate phases (NOT the final password).
// Applies penalty (regresses step), logs defeat, and exhausts the attempt pool:
// after surrendering there are no more attempts this session.
// The final phase remains encrypted — zero-knowledge preserved.

async function revealIntermediatePhases() {
  const meta = loadMeta();
  if (!meta) throw serviceError('vaultNotFound', 'Nenhum cofre encontrado.');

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

  // Record the surrender before saving so it survives a reload even if the
  // user never unlocks again.
  pushMetaLog(meta, {
    date: todayStr(),
    mode: 'surrender',
    success: false,
    attemptCount: sessionAttemptCount,
  });

  // Await the save so the UI re-renders with the revealed phases immediately.
  await saveMeta(meta);

  // Pool exhausted: stays at 0, no more attempts this session.
  sessionAttemptCount = MAX_ATTEMPTS_BEFORE_REVEAL;

  return {
    currentStep: meta.currentStep,
    maxUnlockedPhase: meta.maxUnlockedPhase,
    shouldRecommendDelete,
  };
}
