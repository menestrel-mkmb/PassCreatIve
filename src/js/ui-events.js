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
  errEl.textContent = message;
  row.appendChild(errEl);
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (inputEl.focus) inputEl.focus();
}

async function handleSetupSubmit(e) {
  e.preventDefault();
  clearPhaseRowErrors();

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
    if (hasAnyVaultData()) {
      const confirmed = await showConfirm(
        'Substituir cofre existente?',
        'Já existe um cofre (ou dados corrompidos) neste navegador. Criar um novo apagará todos os dados atuais. Continuar?'
      );
      if (!confirmed) return;
    }
    showLoading();
    await createVault(phases[0], phases);
    corruptedVault = false;
    hideLoading();
    showToast('Cofre criado com sucesso!', 'success');
    renderApp();
  } catch (err) {
    hideLoading();
    if (err.phaseIndex !== undefined) {
      const el = document.getElementById(`setup-phase-${err.phaseIndex}`);
      if (el) markPhaseRowError(el, err.message);
    }
    showToast(err.message, 'error');
  }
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
          ✓ Desbloqueado! ${result.advanced ? 'Avançou para Step ' + result.currentStep + '!' : 'Step mantido.'}
        </span>
      `;
      showToast('Cofre desbloqueado com sucesso!', 'success');
    } else if (result.surrendered) {
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--warn">
          ⚠️ Tentativas esgotadas! Fases intermediárias reveladas. Step regredido para ${result.currentStep}.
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
          ✓ Fase ${result.matchedPhase + 1} liberada — ${formatPercent(result.ratio)} similaridade
        </span>
      `;
    } else if (result.close) {
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--warn">
          ✗ Fase ${result.matchedPhase + 1} se aproxima (${formatPercent(result.ratio)}) — precisa de ≥${Math.round(SIMILARITY_RELEASE_THRESHOLD * 100)}% para liberar
        </span>
      `;
    } else {
      feedbackEl.innerHTML = `
        <span class="feedback-badge feedback-badge--fail">
          ✗ Não reconhecido — ${formatPercent(result.bestRatio)} similaridade (mín ${Math.round(SIMILARITY_THRESHOLD * 100)}%)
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

// ---- Shared Import (setup screen and dashboard) ----
// The backup is sealed: the password is required to decrypt meta/fases and to
// obtain the export token for the tamper-evident HMAC check.

async function performImport(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const keys = Object.keys(data);
    if (keys.length !== 1) throw new Error('Formato de backup inválido.');
    const dataKey = keys[0];
    const value = String(data[dataKey]);

    const password = await showPasswordPrompt(
      'Importar Cofre',
      'Digite a senha final deste cofre para liberar o backup.'
    );
    if (!password) return; // cancelled

    showLoading();
    try {
      await importBackup(value, dataKey, password);
    } finally {
      hideLoading();
    }

    corruptedVault = false;
    sessionUnlocked = false;
    sessionPassword = null;
    sessionVault = null;
    sessionAttemptCount = 0;
    capStartCount = null;

    showToast('Cofre importado com sucesso! Faça o desbloqueio para continuar.', 'success');
    renderApp();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ---- Event: Import on the Setup screen (fresh computer / new browser) ----

async function handleSetupImport(file) {
  if (hasAnyVaultData()) {
    const confirmed = await showConfirm(
      'Importar Cofre',
      'Já existe um cofre salvo (ou dados corrompidos). Importar substituirá TODOS os dados atuais por este backup. Continuar?'
    );
    if (!confirmed) return;
  }
  await performImport(file);
}

// ---- Event: Import (dashboard, after unlock) ----

async function handleImport(file) {
  if (!sessionUnlocked) {
    showToast('Desbloqueie o cofre primeiro para importar.', 'warning');
    return;
  }

  const confirmed = await showConfirm(
    'Importar Cofre',
    'Isso substituirá TODOS os dados atuais pelo backup importado. Esta ação não pode ser desfeita. Continuar?'
  );
  if (!confirmed) return;

  await performImport(file);
}

// ---- Event: Delete ----
// Two-step flow: the destroy confirmation (retype Fase 0) opens as its own
// modal, following the delete-recommendation step.

async function handleDelete() {
  const meta = loadMeta();
  if (!meta) return;

  const confirmed = await showDestroyConfirmModal(meta.phase0);
  if (!confirmed) return;

  clearAll();
  corruptedVault = false;
  sessionUnlocked = false;
  sessionPassword = null;
  sessionVault = null;
  sessionAttemptCount = 0;
  capStartCount = null;

  showToast('Cofre excluído com sucesso.', 'info');
  renderApp();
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
        ⚠️ Fases intermediárias reveladas! Step regredido para ${result.currentStep}.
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
  const meta = loadMeta();
  if (meta) {
    meta.maxUnlockedPhase = 0;
    try {
      // Await the save: renderApp() reloads meta from storage, and unlocking
      // the session must not leave every phase visible.
      await saveMeta(meta);
    } catch (err) {
      showToast('Não foi possível bloquear a sessão: ' + err.message, 'error');
      return;
    }
  }

  sessionUnlocked = false;
  sessionPassword = null;
  sessionVault = null;
  sessionAttemptCount = 0; // fresh attempt pool for the new locked session
  capStartCount = null;

  showToast('Sessão bloqueada. Fases bloqueadas novamente.', 'info');
  renderApp();
}

// ---- Attach All Event Handlers ----

function attachEventHandlers() {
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

  // Import on the setup screen
  document.getElementById('import-file-input-setup').addEventListener('change', serializeAction(async (e) => {
    const file = e.target.files[0];
    if (file) await handleSetupImport(file);
    e.target.value = ''; // reset so same file can be re-selected
  }));

  // Unified attempt button
  document.getElementById('btn-attempt').addEventListener('click', serializeAction(handleAttempt));
  document.getElementById('attempt-input').addEventListener('keydown', serializeAction((e) => {
    if (e.key === 'Enter') return handleAttempt();
  }));

  // Export
  document.getElementById('btn-export').addEventListener('click', serializeAction(handleExport));

  // Import
  document.getElementById('import-file-input').addEventListener('change', serializeAction(async (e) => {
    const file = e.target.files[0];
    if (file) await handleImport(file);
    e.target.value = ''; // reset so same file can be re-selected
  }));

  // Delete
  document.getElementById('btn-delete').addEventListener('click', serializeAction(handleDelete));
  document.getElementById('btn-delete-surrender').addEventListener('click', serializeAction(handleDelete));

  // Surrender
  document.getElementById('btn-surrender').addEventListener('click', serializeAction(handleSurrender));

  // Re-lock (unlocked session → locked session)
  document.getElementById('btn-relock').addEventListener('click', serializeAction(handleRelock));
}
