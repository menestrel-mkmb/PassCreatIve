// === UI EVENTS MODULE ===
// All event handlers and the main attach function.

// One top-level async action at a time: a double-click must never run a reveal,
// delete, import or attempt twice. Nested calls (e.g. attempt → delete) stay
// allowed because only the event bindings are serialized.
let uiActionBusy = false;

function serializeAction(handler) {
  return async (event) => {
    if (uiActionBusy) return;
    uiActionBusy = true;
    try {
      return await handler(event);
    } finally {
      uiActionBusy = false;
    }
  };
}

// ---- Event: Setup Form Submit ----

// Marks the phase input row that failed validation so the user can see at a
// glance which field was rejected and why.
function clearPhaseRowErrors() {
  document.querySelectorAll('.phase-input-row--error').forEach((row) => {
    row.classList.remove('phase-input-row--error');
  });
  document.querySelectorAll('.phase-input-row__error').forEach((el) => el.remove());
}

function markPhaseRowError(inputEl, message) {
  const row = inputEl ? inputEl.closest('.phase-input-row') : null;
  if (!row) return;
  row.classList.add('phase-input-row--error');
  const errEl = document.createElement('div');
  errEl.className = 'phase-input-row__error';
  errEl.innerHTML = `${iconSvg('alert')}<span>${escapeHtml(message)}</span>`;
  row.appendChild(errEl);
  row.scrollIntoView({ block: 'center' });
  if (inputEl.focus) inputEl.focus();
}

async function handleSetupSubmit(e) {
  e.preventDefault();
  clearPhaseRowErrors();

  const nameEl = document.getElementById('setup-vault-name');
  const name = nameEl ? nameEl.value.trim() : '';

  const count = parseInt(document.getElementById('setup-phase-count').value);
  const phases = [];

  // The count excludes Fase 0, so the fields go from Fase 0 to Fase count.
  for (let i = 0; i <= count; i++) {
    const el = document.getElementById(`setup-phase-${i}`);
    if (!el) continue;
    phases.push(el.value.trim());
  }

  const confirmEl = document.getElementById('setup-phase-confirm');
  const confirmValue = confirmEl ? confirmEl.value.trim() : '';

  // Validate last phase matches confirmation
  const lastPhase = phases[phases.length - 1];
  if (lastPhase !== confirmValue) {
    const message = t('toasts.setupMismatch');
    markPhaseRowError(confirmEl, message);
    showToast(message, 'error');
    return;
  }

  try {
    showLoading();
    const id = await createVault(phases, name);
    activeVaultId = id;
    currentScreen = 'dashboard';
    vaultStatus.set(id, true);
    sessionUnlocked = false;
    sessionPassword = null;
    sessionVault = null;
    resetAttemptSession();
    hideLoading();
    showToast(t('toasts.vaultCreated'), 'success');
    renderApp();
  } catch (err) {
    hideLoading();
    const message = translateError(err);
    if (err.phaseIndex !== undefined) {
      const el = document.getElementById(`setup-phase-${err.phaseIndex}`);
      if (el) markPhaseRowError(el, message);
    } else if (err.field === 'name' && nameEl) {
      markPhaseRowError(nameEl, message);
    }
    showToast(message, 'error');
  }
}

// ---- Navigation: list ↔ setup ↔ dashboard ----

function openSetup() {
  currentScreen = 'setup';
  activeVaultId = null;
  sessionUnlocked = false;
  sessionPassword = null;
  sessionVault = null;
  resetAttemptSession();

  const form = document.getElementById('setup-form');
  if (form && form.reset) form.reset();
  const countInput = document.getElementById('setup-phase-count');
  if (countInput) countInput.value = 3;
  const nameInput = document.getElementById('setup-vault-name');
  if (nameInput) nameInput.value = '';
  clearPhaseRowErrors();

  renderApp();
  const focusTarget = document.getElementById('setup-vault-name');
  if (focusTarget && focusTarget.focus) focusTarget.focus();
}

async function openVault(id) {
  if (!vaultExists(id)) {
    vaultStatus.delete(id);
    showToast(t('toasts.vaultNotFound'), 'error');
    renderApp();
    return;
  }

  showLoading();
  try {
    let intact = false;
    try {
      intact = await verifyVaultIntegrity(id);
    } catch {
      intact = false;
    }
    vaultStatus.set(id, intact);
    if (!intact) {
      showToast(t('toasts.integrityFailed'), 'error');
      renderApp();
      return;
    }

    // Opening a vault always starts fully locked, the same state a page
    // reload produces today.
    const meta = loadMeta(id);
    if (meta && meta.maxUnlockedPhase > 0) {
      meta.maxUnlockedPhase = 0;
      try {
        await saveMeta(meta, id);
      } catch (err) {
        vaultStatus.set(id, false);
        showToast(t('toasts.openFailed', { reason: translateError(err) }), 'error');
        renderApp();
        return;
      }
    }

    activeVaultId = id;
    currentScreen = 'dashboard';
    sessionUnlocked = false;
    sessionPassword = null;
    sessionVault = null;
    resetAttemptSession();
    renderApp();
  } finally {
    hideLoading();
  }
}

// Re-locks the active vault and drops the in-memory session. Returns false
// when the locked state could not be persisted (the caller must stay put).
async function lockActiveVault() {
  if (!activeVaultId) return true;

  const meta = loadMeta(activeVaultId);
  if (meta && meta.maxUnlockedPhase > 0) {
    meta.maxUnlockedPhase = 0;
    try {
      await saveMeta(meta, activeVaultId);
    } catch (err) {
      showToast(t('toasts.lockFailed', { reason: translateError(err) }), 'error');
      return false;
    }
  }

  sessionUnlocked = false;
  sessionPassword = null;
  sessionVault = null;
  resetAttemptSession();
  return true;
}

async function backToList() {
  if (!(await lockActiveVault())) return;

  activeVaultId = null;
  currentScreen = 'list';
  const feedbackEl = document.getElementById('attempt-feedback');
  if (feedbackEl) feedbackEl.innerHTML = '';
  renderApp();
}

// ---- Event: Unified Attempt (training or final password, auto-detected) ----

async function handleAttempt() {
  const input = document.getElementById('attempt-input').value.trim();
  const feedbackEl = document.getElementById('attempt-feedback');
  const btn = document.getElementById('btn-attempt');

  // Guard against double submits (rapid Enter) while verification is in flight
  if (btn.disabled) return;

  if (!input) {
    showToast(t('toasts.emptyInput'), 'warning');
    return;
  }

  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = t('attempt.verifying');

  try {
    const result = await attemptCombined(input);

    if (result.success) {
      sessionUnlocked = true;
      sessionPassword = input;
      // The vault was already decrypted and re-encrypted by applyUnlockSuccess;
      // reusing it avoids a second PBKDF2 derivation and keeps exportToken.
      sessionVault = result.vault;

      const message = result.advanced
        ? t('attempt.unlockedAdvanced', { step: result.currentStep })
        : t('attempt.unlockedKept');
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--success">
          ${iconSvg('check')} ${escapeHtml(message)}
        </span>
      `;
      showToast(t('toasts.unlocked'), 'success');
    } else if (result.surrendered) {
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--warn">
          ${iconSvg('alert')} ${escapeHtml(t('attempt.surrenderPool', { step: result.currentStep }))}
        </span>
      `;
      if (result.shouldRecommendDelete) {
        const shouldDelete = await showDeleteRecommendModal();
        if (shouldDelete) {
          await handleDelete();
          return;
        }
      }
    } else if (result.training) {
      const message = t('attempt.training', {
        phase: result.matchedPhase + 1,
        percent: formatPercent(result.ratio),
      });
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--success">
          ${iconSvg('check')} ${escapeHtml(message)}
        </span>
      `;
    } else if (result.close) {
      const message = t('attempt.close', {
        phase: result.matchedPhase + 1,
        percent: formatPercent(result.ratio),
        threshold: Math.round(SIMILARITY_RELEASE_THRESHOLD * 100),
      });
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--warn">
          ${iconSvg('x')} ${escapeHtml(message)}
        </span>
      `;
    } else {
      const message = t('attempt.noMatch', {
        percent: formatPercent(result.bestRatio),
        threshold: Math.round(SIMILARITY_THRESHOLD * 100),
      });
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--fail">
          ${iconSvg('x')} ${escapeHtml(message)}
        </span>
      `;

      if (result.stepDegraded) {
        showToast(t('toasts.penaltyApplied', { step: result.currentStep }), 'warning');
      }
      if (result.shouldRecommendDelete) {
        const shouldDelete = await showDeleteRecommendModal();
        if (shouldDelete) {
          await handleDelete();
          return;
        }
      }
    }

    renderApp();
  } catch (err) {
    showToast(translateError(err), 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
    document.getElementById('attempt-input').value = '';
    renderSurrenderArea();
  }
}

// ---- Event: Export ----

async function handleExport() {
  if (!sessionUnlocked) {
    showToast(t('toasts.exportFirst'), 'warning');
    return;
  }

  try {
    const { dataKey, json } = await exportBackup();
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = t('export.filename', { key: dataKey });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(t('toasts.exportSuccess'), 'success');
  } catch (err) {
    showToast(t('toasts.exportFailed', { reason: translateError(err) }), 'error');
  }
}

// ---- Shared Import (vault list) ----
// The backup is sealed: the password is required to decrypt meta/fases and to
// obtain the export token for the tamper-evident HMAC check. Importing always
// adds a vault; it never overwrites an existing one.

async function performImport(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const keys = Object.keys(data);
    if (keys.length !== 1) {
      throw Object.assign(new Error('Formato de backup inválido.'), {
        code: 'backupInvalidFormat',
      });
    }
    const dataKey = keys[0];
    const value = String(data[dataKey]);

    const password = await showPasswordPrompt(
      t('modals.importTitle'),
      t('modals.importBody')
    );
    if (!password) return; // cancelled

    showLoading();
    let result;
    try {
      result = await importBackup(value, dataKey, password);
    } finally {
      hideLoading();
    }

    vaultStatus.set(result.id, true);
    activeVaultId = null;
    currentScreen = 'list';
    sessionUnlocked = false;
    sessionPassword = null;
    sessionVault = null;
    resetAttemptSession();

    showToast(t('toasts.importSuccess', { name: result.meta.name }), 'success');
    renderApp();
  } catch (err) {
    showToast(translateError(err), 'error');
  }
}

// ---- Event: Delete ----
// Two-step flow: the destroy confirmation (retype Fase 0) opens as its own
// modal, following the delete-recommendation step. Only the chosen vault's
// four keys are removed.

async function handleDeleteVault(id = activeVaultId) {
  if (!id) return;

  const meta = loadMeta(id);
  let confirmed;
  if (meta && typeof meta.phase0 === 'string') {
    confirmed = await showDestroyConfirmModal(meta.phase0);
  } else {
    // Corrupt/orphaned vault: there is no readable Fase 0 to retype.
    confirmed = await showConfirm(
      t('modals.deleteCorruptTitle'),
      t('modals.deleteCorruptBody')
    );
  }
  if (!confirmed) return;

  try {
    clearVault(id);
  } catch (err) {
    showToast(t('toasts.deleteFailed', { reason: translateError(err) }), 'error');
    return;
  }

  vaultStatus.delete(id);
  if (activeVaultId === id) {
    activeVaultId = null;
    currentScreen = 'list';
    sessionUnlocked = false;
    sessionPassword = null;
    sessionVault = null;
    resetAttemptSession();
  }

  showToast(t('toasts.deleted'), 'info');
  renderApp();
}

async function handleDelete() {
  await handleDeleteVault(activeVaultId);
}

// ---- Event: Surrender (voluntary reveal of intermediate phases) ----

async function handleSurrender() {
  const meta = loadMeta();
  if (!meta || sessionUnlocked) return;

  const { remaining } = getRemainingAttempts();
  if (remaining <= 0) return;

  const confirmed = await showConfirm(
    t('modals.surrenderTitle'),
    t('modals.surrenderBody', { count: remaining, remaining })
  );

  if (!confirmed) return;

  try {
    const result = await revealIntermediatePhases();

    // Show feedback
    const feedbackEl = document.getElementById('attempt-feedback');
    feedbackEl.innerHTML = `
      <span class="feedback-badge feedback-badge--warn">
        ${iconSvg('alert')} ${escapeHtml(t('attempt.surrenderRevealed', { step: result.currentStep }))}
      </span>
    `;

    if (result.shouldRecommendDelete) {
      const shouldDelete = await showDeleteRecommendModal();
      if (shouldDelete) {
        await handleDelete();
        return;
      }
    }

    showToast(t('toasts.phasesRevealed'), 'warning');
    renderApp();
  } catch (err) {
    showToast(translateError(err), 'error');
  }
}

// ---- Event: Re-lock session (after unlock, without reloading) ----

async function handleRelock() {
  // Re-lock obfuscates the phases again: only Fase 0 stays visible.
  if (!(await lockActiveVault())) return;

  showToast(t('toasts.sessionLocked'), 'info');
  renderApp();
}

// ---- Attach All Event Handlers ----

function attachEventHandlers() {
  // Vault list: open, delete and the empty-state "create" action
  document.getElementById('btn-new-vault').addEventListener('click', serializeAction(openSetup));
  document.getElementById('vault-list').addEventListener('click', serializeAction(async (e) => {
    const actionEl = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!actionEl) return;

    const action = actionEl.dataset.action;
    if (action === 'new') {
      openSetup();
      return;
    }

    const card = actionEl.closest('[data-vault-id]');
    const id = card ? card.dataset.vaultId : null;
    if (!id) return;

    if (action === 'open') await openVault(id);
    else if (action === 'delete') await handleDeleteVault(id);
  }));

  // Import on the vault list (always adds, never overwrites)
  document.getElementById('btn-import-list').addEventListener('click', () => {
    document.getElementById('import-file-input-list').click();
  });
  document.getElementById('import-file-input-list').addEventListener('change', serializeAction(async (e) => {
    const file = e.target.files[0];
    if (file) await performImport(file);
    e.target.value = ''; // reset so same file can be re-selected
  }));

  // Back to the list from setup/dashboard (re-locks the active vault)
  document.getElementById('btn-back-list').addEventListener('click', serializeAction(backToList));

  // Setup form
  document.getElementById('setup-form').addEventListener('submit', serializeAction(handleSetupSubmit));

  // Phase count change → regenerate fields (preserving typed values)
  const countInput = document.getElementById('setup-phase-count');
  const countStepper = (delta) => {
    const next = Math.min(10, Math.max(3, (parseInt(countInput.value) || 3) + delta));
    countInput.value = next;
    generatePhaseFields();
  };
  document.getElementById('setup-phase-count-minus').addEventListener('click', () => countStepper(-1));
  document.getElementById('setup-phase-count-plus').addEventListener('click', () => countStepper(1));
  countInput.addEventListener('change', generatePhaseFields);
  countInput.addEventListener('input', generatePhaseFields);

  // Unified attempt button
  document.getElementById('btn-attempt').addEventListener('click', serializeAction(handleAttempt));
  document.getElementById('attempt-input').addEventListener('keydown', serializeAction((e) => {
    if (e.key === 'Enter') return handleAttempt();
  }));

  // Export
  document.getElementById('btn-export').addEventListener('click', serializeAction(handleExport));

  // Delete
  document.getElementById('btn-delete').addEventListener('click', serializeAction(handleDelete));
  document.getElementById('btn-delete-surrender').addEventListener('click', serializeAction(handleDelete));

  // Surrender
  document.getElementById('btn-surrender').addEventListener('click', serializeAction(handleSurrender));

  // Re-lock (unlocked session → locked session)
  document.getElementById('btn-relock').addEventListener('click', serializeAction(handleRelock));
}
