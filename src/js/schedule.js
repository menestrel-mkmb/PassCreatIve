// === SCHEDULE MODULE ===
// Step progression matrix and penalty logic.

// Days required to advance from currentStep to the next
const STEP_SCHEDULE = {
  0: 1,   // Step 0 → 1: 1 day
  1: 1,   // Step 1 → 2: 1 day
  2: 3,   // Step 2 → 3: 3 days
  3: 10,  // Step 3 → 4: 10 days
  4: 15,  // Step 4 → 5: 15 days
  5: 15,  // Step 5 → 6: 15 days
  6: 15,  // Step 6 → 7: 15 days
};

const MAX_STEP = 7;
const MIN_STEP = 0;

/**
 * Returns the number of days the user must wait to advance from `currentStep`.
 */
function getDaysRequired(currentStep) {
  if (currentStep >= MAX_STEP) return null; // already completed
  return STEP_SCHEDULE[currentStep] ?? null;
}

/**
 * Returns today's date as a YYYY-MM-DD string.
 */
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Parses a YYYY-MM-DD string into a Date object (local timezone, noon to avoid
 * timezone edge cases).
 */
function parseDate(str) {
  if (!str) return null;
  const parts = str.split('-');
  return new Date(+parts[0], +parts[1] - 1, +parts[2], 12, 0, 0);
}

/**
 * Checks whether the user can advance to the next step.
 * Returns true if the required days have elapsed since `lastChangeDate`.
 */
function canAdvance(currentStep, lastChangeDate) {
  if (currentStep >= MAX_STEP) return false;
  const required = getDaysRequired(currentStep);
  if (required === null) return false;

  const lastDate = parseDate(lastChangeDate);
  if (!lastDate) return true; // no previous date → allow

  const today = new Date();
  today.setHours(12, 0, 0, 0);

  const diffMs = today.getTime() - lastDate.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  return diffDays >= required;
}

/**
 * Returns the next date when the user can advance, or null if already available.
 */
function getNextAdvanceDate(currentStep, lastChangeDate) {
  if (currentStep >= MAX_STEP) return null;

  const required = getDaysRequired(currentStep);
  if (required === null) return null;

  const lastDate = parseDate(lastChangeDate);
  if (!lastDate) return todayStr();

  const next = new Date(lastDate);
  next.setDate(next.getDate() + required);

  const today = new Date();
  today.setHours(12, 0, 0, 0);

  if (next <= today) return null; // already available
  return next.toISOString().slice(0, 10);
}

/**
 * Applies penalty: decrements currentStep (min 0), resets the change date,
 * and zeros consecutive failures.
 * Returns { meta, shouldRecommendDelete }.
 */
function applyPenalty(meta) {
  const newStep = Math.max(MIN_STEP, meta.currentStep - 1);
  const shouldRecommendDelete = newStep === MIN_STEP && meta.currentStep > MIN_STEP;

  meta.currentStep = newStep;
  meta.lastStepChangeDate = todayStr();
  meta.consecutiveFailures = 0;

  return { meta, shouldRecommendDelete };
}
