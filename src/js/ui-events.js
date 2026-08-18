// === UI EVENTS MODULE ===
// All event handlers and the main attach function.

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
    showLoading();
    await createVault(phases[0], phases);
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

      // Load decrypted vault for history
      try {
        sessionVault = await loadVaultDecrypted(input);
      } catch {
        sessionVault = { stepLog: [], successfulUnlockTimestamps: [] };
      }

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
    window._sessionLog = [];

    showToast('Cofre importado com sucesso! Faça o desbloqueio para continuar.', 'success');
    renderApp();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ---- Event: Import on the Setup screen (fresh computer / new browser) ----

async function handleSetupImport(file) {
  if (loadMeta()) {
    const confirmed = await showConfirm(
      'Importar Cofre',
      'Já existe um cofre salvo. Importar substituirá TODOS os dados atuais por este backup. Continuar?'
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

// Inline "confirm to destroy" panel (Nord themed, no native prompt/browser
// dialog). Rendered right below the delete button action. The user must retype
// Fase 0 exactly; paste is blocked on this danger-zone input.
function showDestroyConfirm(container, phase0) {
  return new Promise((resolve) => {
    const existing = container.querySelector('.destroy-confirm');
    if (existing) existing.remove();

    const panel = document.createElement('div');
    panel.className = 'destroy-confirm';
    panel.innerHTML = `
      <p class="destroy-confirm__text">
        Para remover o cofre, por favor, reinsira a frase da história para confirmar a ação:
      </p>
      <strong class="destroy-confirm__phrase">${escapeHtml(phase0)}</strong>
      <input type="text" class="input input--mono destroy-confirm__input"
             placeholder="Reinsira a Fase 0 (história)…" autocomplete="off" spellcheck="false">
      <div class="destroy-confirm__actions">
        <button type="button" class="btn btn--outline destroy-confirm__cancel">Cancelar</button>
        <button type="button" class="btn btn--danger destroy-confirm__ok">Destruir Cofre</button>
      </div>
    `;

    const input = panel.querySelector('.destroy-confirm__input');
    const cancelBtn = panel.querySelector('.destroy-confirm__cancel');
    const okBtn = panel.querySelector('.destroy-confirm__ok');

    input.addEventListener('paste', (e) => {
      e.preventDefault();
      showToast('Colar não é permitido neste campo — digite a Fase 0 novamente.', 'warning');
    });

    const cleanup = (result) => {
      panel.remove();
      cancelBtn.removeEventListener('click', onCancel);
      okBtn.removeEventListener('click', onOk);
      input.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onCancel = () => cleanup(false);
    const onOk = () => {
      if (input.value.trim() !== phase0) {
        panel.classList.add('destroy-confirm--error');
        showToast('Texto não confere. Exclusão cancelada.', 'warning');
        return;
      }
      cleanup(true);
    };
    const onKey = (e) => {
      if (e.key === 'Enter') onOk();
      else if (e.key === 'Escape') onCancel();
    };

    cancelBtn.addEventListener('click', onCancel);
    okBtn.addEventListener('click', onOk);
    input.addEventListener('keydown', onKey);

    container.appendChild(panel);
    input.focus();
  });
}

async function handleDelete(container) {
  const meta = loadMeta();
  if (!meta) return;

  // The panel is rendered below the delete button in whichever view is visible.
  // An event object (from a click listener) is not a container — fall back.
  if (!container || typeof container.nodeType !== 'number') {
    container = sessionUnlocked
      ? document.getElementById('advanced-panel')
      : document.getElementById('surrender-area');
  }

  const confirmed = await showDestroyConfirm(container, meta.phase0);
  if (!confirmed) return;

  clearAll();
  corruptedVault = false;
  sessionUnlocked = false;
  sessionPassword = null;
  sessionVault = null;
  sessionAttemptCount = 0;
  window._sessionLog = [];

  showToast('Cofre excluído com sucesso.', 'info');
  renderApp();
}

// ---- Event: Surrender (voluntary reveal of intermediate phases) ----

async function handleSurrender() {
  const meta = loadMeta();
  if (!meta || sessionUnlocked) return;

  const { remaining } = getRemainingAttempts(meta);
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

function handleRelock() {
  // Re-lock obfuscates the phases again: only Fase 0 stays visible.
  const meta = loadMeta();
  if (meta) {
    meta.maxUnlockedPhase = 0;
    saveMeta(meta);
  }

  sessionUnlocked = false;
  sessionPassword = null;
  sessionVault = null;
  sessionAttemptCount = 0; // fresh attempt pool for the new locked session
  window._sessionLog = [];

  showToast('Sessão bloqueada. Fases bloqueadas novamente.', 'info');
  renderApp();
}

// ---- Attach All Event Handlers ----

function attachEventHandlers() {
  // Setup form
  document.getElementById('setup-form').addEventListener('submit', handleSetupSubmit);

  // Phase count change → regenerate fields (preserving typed values)
  document.getElementById('setup-phase-count').addEventListener('change', generatePhaseFields);
  document.getElementById('setup-phase-count').addEventListener('input', generatePhaseFields);

  // Import on the setup screen
  document.getElementById('import-file-input-setup').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleSetupImport(file);
    e.target.value = ''; // reset so same file can be re-selected
  });

  // Unified attempt button
  document.getElementById('btn-attempt').addEventListener('click', handleAttempt);
  document.getElementById('attempt-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAttempt();
  });

  // Export
  document.getElementById('btn-export').addEventListener('click', handleExport);

  // Import
  document.getElementById('import-file-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleImport(file);
    e.target.value = ''; // reset so same file can be re-selected
  });

  // Delete
  document.getElementById('btn-delete').addEventListener('click', handleDelete);
  document.getElementById('btn-delete-surrender').addEventListener('click', () => {
    handleDelete(document.getElementById('surrender-area'));
  });

  // Surrender
  document.getElementById('btn-surrender').addEventListener('click', handleSurrender);

  // Re-lock (unlocked session → locked session)
  document.getElementById('btn-relock').addEventListener('click', handleRelock);
}
