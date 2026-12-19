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
    markPhaseRowError(confirmEl, 'A senha final e a confirmação não conferem.');
    showToast('A senha final e a confirmação não conferem.', 'error');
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
    showToast('Cofre criado com sucesso!', 'success');
    renderApp();
  } catch (err) {
    hideLoading();
    if (err.phaseIndex !== undefined) {
      const el = document.getElementById(`setup-phase-${err.phaseIndex}`);
      if (el) markPhaseRowError(el, err.message);
    } else if (err.field === 'name' && nameEl) {
      markPhaseRowError(nameEl, err.message);
    }
    showToast(err.message, 'error');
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
    showToast('Este cofre não existe mais.', 'error');
    renderApp();
    return;
  }

  showLoading();
  try {
    const intact = await verifyVaultIntegrity(id);
    vaultStatus.set(id, intact);
    if (!intact) {
      showToast('Este cofre não passou na verificação de integridade.', 'error');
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
        showToast('Não foi possível abrir o cofre: ' + err.message, 'error');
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
      showToast('Não foi possível bloquear a sessão: ' + err.message, 'error');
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
    showToast('Digite algo antes de enviar.', 'warning');
    return;
  }

  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Verificando…';

  try {
    const result = await attemptCombined(input);

    if (result.success) {
      sessionUnlocked = true;
      sessionPassword = input;
      // The vault was already decrypted and re-encrypted by applyUnlockSuccess;
      // reusing it avoids a second PBKDF2 derivation and keeps exportToken.
      sessionVault = result.vault;

      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--success">
          ${iconSvg('check')} Desbloqueado! ${result.advanced ? 'Avançou para Step ' + result.currentStep + '!' : 'Step mantido.'}
        </span>
      `;
      showToast('Cofre desbloqueado com sucesso!', 'success');
    } else if (result.surrendered) {
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--warn">
          ${iconSvg('alert')} Tentativas esgotadas! Fases intermediárias reveladas. Step regredido para ${result.currentStep}.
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
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--success">
          ${iconSvg('check')} Fase ${result.matchedPhase + 1} liberada — ${formatPercent(result.ratio)} similaridade
        </span>
      `;
    } else if (result.close) {
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--warn">
          ${iconSvg('x')} Fase ${result.matchedPhase + 1} se aproxima (${formatPercent(result.ratio)}) — precisa de ≥${Math.round(SIMILARITY_RELEASE_THRESHOLD * 100)}% para liberar
        </span>
      `;
    } else {
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--fail">
          ${iconSvg('x')} Não reconhecido — ${formatPercent(result.bestRatio)} similaridade (mín ${Math.round(SIMILARITY_THRESHOLD * 100)}%)
        </span>
      `;

      if (result.stepDegraded) {
        showToast(`Penalidade aplicada: Step reduzido para ${result.currentStep}.`, 'warning');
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
    showToast(err.message, 'error');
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
    showToast('Desbloqueie o cofre primeiro para exportar.', 'warning');
    return;
  }

  try {
    const { dataKey, json } = await exportBackup();
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `cofre-senhas-backup-${dataKey}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Backup exportado com sucesso!', 'success');
  } catch (err) {
    showToast('Erro ao exportar: ' + err.message, 'error');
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
    if (keys.length !== 1) throw new Error('Formato de backup inválido.');
    const dataKey = keys[0];
    const value = String(data[dataKey]);

    const password = await showPasswordPrompt(
      'Importar cofre',
      'Digite a senha final deste cofre para liberar o backup.'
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

    showToast(`Cofre "${result.meta.name}" importado com sucesso!`, 'success');
    renderApp();
  } catch (err) {
    showToast(err.message, 'error');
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
      'Excluir cofre corrompido?',
      'Os dados deste cofre estão ilegíveis. Excluir remove definitivamente as chaves dele. Continuar?'
    );
  }
  if (!confirmed) return;

  try {
    clearVault(id);
  } catch (err) {
    showToast('Não foi possível excluir o cofre: ' + err.message, 'error');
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

  showToast('Cofre excluído com sucesso.', 'info');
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
    'Revelar fases intermediárias?',
    `Você ainda tem ${remaining} tentativas restantes. Ao desistir, as fases intermediárias serão reveladas, a senha final permanecerá criptografada e o Step será regredido como penalidade. Você não poderá mais tentar nesta sessão (recarregue a página para uma nova sessão).`
  );

  if (!confirmed) return;

  try {
    const result = await revealIntermediatePhases();

    // Show feedback
    const feedbackEl = document.getElementById('attempt-feedback');
    feedbackEl.innerHTML = `
      <span class="feedback-badge feedback-badge--warn">
        ${iconSvg('alert')} Fases intermediárias reveladas! Step regredido para ${result.currentStep}.
      </span>
    `;

    if (result.shouldRecommendDelete) {
      const shouldDelete = await showDeleteRecommendModal();
      if (shouldDelete) {
        await handleDelete();
        return;
      }
    }

    showToast('Fases intermediárias reveladas.', 'warning');
    renderApp();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ---- Event: Re-lock session (after unlock, without reloading) ----

async function handleRelock() {
  // Re-lock obfuscates the phases again: only Fase 0 stays visible.
  if (!(await lockActiveVault())) return;

  showToast('Sessão bloqueada. Fases bloqueadas novamente.', 'info');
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
