// === UI LAYER ===
// DOM rendering, event handling, toasts, modals.

// ---- Session State ----
let sessionUnlocked = false;
let sessionPassword = null;   // only held in memory during unlocked session
let sessionVault = null;      // decrypted vault data

// ---- Toast ----

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const icons = {
    info: 'ℹ️',
    success: '✅',
    error: '❌',
    warning: '⚠️',
  };

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `<span class="toast__icon">${icons[type] || ''}</span> ${escapeHtml(message)}`;

  container.appendChild(toast);

  const dismiss = () => {
    toast.classList.add('toast--exiting');
    setTimeout(() => toast.remove(), 300);
  };

  setTimeout(dismiss, 4000);

  // Click to dismiss early
  toast.addEventListener('click', dismiss);
}

// ---- Loading Overlay ----

function showLoading() {
  document.getElementById('loading-overlay').classList.add('loading-overlay--visible');
}

function hideLoading() {
  document.getElementById('loading-overlay').classList.remove('loading-overlay--visible');
}

// ---- Confirm Modal ----

function showConfirm(title, body) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('modal-confirm');
    document.getElementById('modal-confirm-title').textContent = title;
    document.getElementById('modal-confirm-body').textContent = body;
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = () => {
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-confirm-cancel').removeEventListener('click', onCancel);
      document.getElementById('modal-confirm-ok').removeEventListener('click', onOk);
    };

    const onCancel = () => { cleanup(); resolve(false); };
    const onOk = () => { cleanup(); resolve(true); };

    document.getElementById('modal-confirm-cancel').addEventListener('click', onCancel);
    document.getElementById('modal-confirm-ok').addEventListener('click', onOk);
  });
}

// ---- Delete Recommend Modal ----

function showDeleteRecommendModal() {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('modal-delete-recommend');
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = () => {
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-delete-recommend-dismiss').removeEventListener('click', onDismiss);
      document.getElementById('modal-delete-recommend-delete').removeEventListener('click', onDelete);
    };

    const onDismiss = () => { cleanup(); resolve(false); };
    const onDelete = () => { cleanup(); resolve(true); };

    document.getElementById('modal-delete-recommend-dismiss').addEventListener('click', onDismiss);
    document.getElementById('modal-delete-recommend-delete').addEventListener('click', onDelete);
  });
}

// ---- Helpers ----

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatDate(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr + 'T12:00:00');
  return d.toLocaleDateString('pt-BR');
}

function formatDateTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  return d.toLocaleString('pt-BR');
}

function formatPercent(ratio) {
  return Math.round(ratio * 100) + '%';
}

// ---- Render: App Shell ----

function renderApp() {
  const meta = loadMeta();
  const setupScreen = document.getElementById('setup-screen');
  const dashboard = document.getElementById('dashboard');
  const advancedPanel = document.getElementById('advanced-panel');

  if (!meta) {
    setupScreen.classList.add('section--visible');
    dashboard.classList.remove('section--visible');
    updateHeaderBadge(false);
    return;
  }

  setupScreen.classList.remove('section--visible');
  dashboard.classList.add('section--visible');

  updateHeaderBadge(sessionUnlocked);
  renderStepProgress(meta);
  renderPhases(meta);
  renderHistory();
  updateModeHint();
  renderSurrenderArea();

  // Advanced panel visibility
  if (sessionUnlocked) {
    advancedPanel.style.display = '';
  } else {
    advancedPanel.style.display = 'none';
  }

  // Generate setup phase fields (always keep them ready)
  generatePhaseFields();
}

function updateHeaderBadge(unlocked) {
  const badge = document.getElementById('header-badge');
  if (!loadMeta()) {
    badge.style.display = 'none';
    return;
  }
  badge.style.display = '';
  if (unlocked) {
    badge.textContent = 'Desbloqueado';
    badge.className = 'app-header__badge';
  } else {
    badge.textContent = 'Bloqueado';
    badge.className = 'app-header__badge app-header__badge--locked';
  }
}

// ---- Render: Step Progress ----

function renderStepProgress(meta) {
  const dots = document.querySelectorAll('#step-progress-bar .step-progress__dot');
  dots.forEach((dot, i) => {
    dot.className = 'step-progress__dot';
    if (i < meta.currentStep) {
      dot.classList.add('step-progress__dot--done');
    } else if (i === meta.currentStep) {
      dot.classList.add('step-progress__dot--current');
    }
  });

  // Status text
  const statusEl = document.getElementById('step-status-text');
  if (meta.currentStep >= MAX_STEP) {
    statusEl.textContent = '✅ Concluído';
    statusEl.style.color = 'var(--color-success)';
  } else {
    statusEl.textContent = `Step ${meta.currentStep} de ${MAX_STEP}`;
    statusEl.style.color = '';
  }

  // Next advance
  const nextAdvance = document.getElementById('step-next-advance');
  if (meta.currentStep >= MAX_STEP) {
    nextAdvance.textContent = 'Calendário completo — parabéns!';
    nextAdvance.style.color = 'var(--color-success)';
  } else {
    const nextDate = getNextAdvanceDate(meta.currentStep, meta.lastStepChangeDate);
    if (nextDate) {
      const days = getDaysRequired(meta.currentStep);
      nextAdvance.textContent = `Próximo avanço disponível em: ${nextDate} (${days} dias após último avanço)`;
      nextAdvance.style.color = '';
    } else {
      nextAdvance.textContent = 'Avanço disponível agora! Faça o desbloqueio com a senha final.';
      nextAdvance.style.color = 'var(--color-accent)';
    }
  }
}

// ---- Render: Phases ----

function renderPhases(meta) {
  const container = document.getElementById('phases-list-container');
  const countEl = document.getElementById('phases-unlocked-count');

  // Fase 0 (always visible)
  let html = `
    <div class="phase-card">
      <div class="phase-card__index">Fase 0 — História</div>
      <div class="phase-card__content">${escapeHtml(meta.phase0)}</div>
    </div>
  `;

  // Intermediates
  const obfRaw = loadPhasesObfRaw();
  let intermediates = [];
  if (obfRaw) {
    intermediates = JSON.parse(deobfuscate(obfRaw));
  }

  const unlockedUpTo = meta.maxUnlockedPhase;

  for (let i = 0; i < intermediates.length; i++) {
    const phaseIdx = i + 1;
    const isUnlocked = phaseIdx <= unlockedUpTo;
    html += `
      <div class="phase-card ${isUnlocked ? '' : 'phase-card--locked'}">
        <div class="phase-card__index">Fase ${phaseIdx}</div>
        <div class="phase-card__content">${isUnlocked ? escapeHtml(intermediates[i]) : '🔒 Bloqueada'}</div>
      </div>
    `;
  }

  // Final phase (N-1) — only if unlocked
  const finalIdx = meta.totalPhases - 1;
  if (sessionUnlocked && sessionPassword) {
    html += `
      <div class="phase-card phase-card--final">
        <div class="phase-card__index">Fase ${finalIdx} — Senha Final</div>
        <div class="phase-card__content">${escapeHtml(sessionPassword)}</div>
      </div>
    `;
  } else if (unlockedUpTo >= finalIdx && !sessionUnlocked) {
    html += `
      <div class="phase-card phase-card--locked">
        <div class="phase-card__index">Fase ${finalIdx} — Senha Final</div>
        <div class="phase-card__content">🔒 Faça o desbloqueio para ver</div>
      </div>
    `;
  } else {
    html += `
      <div class="phase-card phase-card--locked">
        <div class="phase-card__index">Fase ${finalIdx} — Senha Final</div>
        <div class="phase-card__content">🔒 Indisponível</div>
      </div>
    `;
  }

  container.innerHTML = html;
  countEl.textContent = `${Math.min(unlockedUpTo + 1, meta.totalPhases)} de ${meta.totalPhases} visíveis`;
}

// ---- Render: History ----

function renderHistory() {
  const tbody = document.getElementById('history-tbody');

  if (!sessionUnlocked || !sessionVault) {
    tbody.innerHTML = `<tr><td colspan="4" class="table__empty">
      Desbloqueie o cofre para ver o histórico
    </td></tr>`;
    return;
  }

  const log = sessionVault.stepLog || [];
  if (log.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="table__empty">
      Nenhuma tentativa registrada ainda
    </td></tr>`;
    return;
  }

  // Show most recent first
  const reversed = [...log].reverse();
  tbody.innerHTML = reversed.map(entry => {
    let modeLabel;
    if (entry.mode === 'train') modeLabel = 'Treino';
    else if (entry.mode === 'surrender') modeLabel = 'Desistência';
    else modeLabel = 'Senha Final';
    const successIcon = entry.success ? '✓' : '✗';
    const resultClass = entry.success ? 'feedback-badge--success' : 'feedback-badge--fail';
    let detail = '—';
    if (entry.mode === 'train' && entry.similarity !== undefined) {
      detail = `Similaridade: ${formatPercent(entry.similarity)}`;
      if (entry.phaseMatched !== undefined) {
        detail += ` → Fase ${entry.phaseMatched + 1}`;
      }
    } else if (entry.mode === 'surrender') {
      detail = `Desistiu após ${entry.attemptCount || '?'} tentativas`;
    } else if (entry.mode === 'unlock' && entry.success && entry.newStep !== undefined) {
      detail = `Avançou para Step ${entry.newStep}`;
    } else if (entry.mode === 'unlock' && !entry.success) {
      detail = 'Falha na descriptografia';
    }

    return `
      <tr>
        <td>${formatDate(entry.date)}</td>
        <td>${modeLabel}</td>
        <td><span class="feedback-badge ${resultClass}">${successIcon}</span></td>
        <td>${detail}</td>
      </tr>
    `;
  }).join('');
}

// ---- Render: Setup Phase Fields ----

function generatePhaseFields() {
  const countInput = document.getElementById('setup-phase-count');
  const container = document.getElementById('setup-phases-container');
  const count = Math.min(10, Math.max(3, parseInt(countInput.value) || 3));
  countInput.value = count;

  let html = '';
  for (let i = 0; i < count; i++) {
    let label, placeholder;
    if (i === 0) {
      label = 'Fase 0 — História / Contexto';
      placeholder = 'A história ou frase completa…';
    } else if (i === count - 1) {
      label = `Fase ${i} — Senha Final`;
      placeholder = 'A senha final (será confirmada abaixo)…';
    } else {
      label = `Fase ${i} — Intermediária`;
      placeholder = `Digite a abreviação/substituição da fase anterior…`;
    }

    // Use textarea only for phase 0 (story)
    const isTextarea = (i === 0);
    html += `
      <div class="phase-input-row">
        <span class="phase-input-row__number">Fase ${i}</span>
        ${isTextarea ? `
          <textarea class="input input--textarea"
                    id="setup-phase-${i}"
                    placeholder="${escapeHtml(placeholder)}"
                    maxlength="500" required></textarea>
        ` : `
          <input type="text" class="input input--mono"
                 id="setup-phase-${i}"
                 placeholder="${escapeHtml(placeholder)}"
                 maxlength="200" required>
        `}
      </div>
    `;
  }

  // Confirmation field for last phase
  html += `
    <div class="phase-input-row">
      <span class="phase-input-row__number">Confirmar</span>
      <input type="text" class="input input--mono"
             id="setup-phase-confirm"
             placeholder="Digite novamente a senha final…"
             maxlength="200" required>
    </div>
  `;

  container.innerHTML = html;
}

// ---- Update Mode Hint ----

function updateModeHint() {
  const mode = document.getElementById('mode-selector').value;
  const hint = document.getElementById('mode-hint');
  const input = document.getElementById('attempt-input');
  const btn = document.getElementById('btn-attempt');

  if (mode === 'train') {
    hint.textContent = 'Digite uma fase intermediária para treinar';
    input.placeholder = 'Tente reproduzir uma fase intermediária…';
    btn.textContent = 'Treinar';
    btn.className = 'btn btn--primary';
  } else {
    hint.textContent = 'Digite a senha final para desbloquear';
    input.placeholder = 'Digite a senha final…';
    btn.textContent = 'Desbloquear';
    btn.className = 'btn btn--primary';
  }
}

// ---- Event: Setup Form Submit ----

async function handleSetupSubmit(e) {
  e.preventDefault();

  const count = parseInt(document.getElementById('setup-phase-count').value);
  const phases = [];

  for (let i = 0; i < count; i++) {
    const el = document.getElementById(`setup-phase-${i}`);
    if (!el) continue;
    phases.push(el.value.trim());
  }

  const confirmEl = document.getElementById('setup-phase-confirm');
  const confirmValue = confirmEl ? confirmEl.value.trim() : '';

  // Validate last phase matches confirmation
  const lastPhase = phases[phases.length - 1];
  if (lastPhase !== confirmValue) {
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
    showToast(err.message, 'error');
  }
}

// ---- Event: Attempt (Train or Unlock) ----

async function handleAttempt() {
  const mode = document.getElementById('mode-selector').value;
  const input = document.getElementById('attempt-input').value.trim();
  const feedbackEl = document.getElementById('attempt-feedback');

  if (!input) {
    showToast('Digite algo antes de enviar.', 'warning');
    return;
  }

  if (mode === 'train') {
    try {
      const result = trainPhase(input);
      if (result.success) {
        feedbackEl.innerHTML = `
          <span class="feedback-badge feedback-badge--success">
            ✓ Acertou! Fase ${result.matchedPhase + 1} — ${formatPercent(result.ratio)} similaridade
          </span>
        `;
        renderPhases(loadMeta());
      } else if (result.surrendered) {
        feedbackEl.innerHTML = `
          <span class="feedback-badge feedback-badge--warn">
            ⚠️ ${MAX_ATTEMPTS_BEFORE_REVEAL} tentativas sem sucesso! Fases intermediárias reveladas. Step regredido para ${result.currentStep}.
          </span>
        `;
        if (result.shouldRecommendDelete) {
          const shouldDelete = await showDeleteRecommendModal();
          if (shouldDelete) {
            await handleDelete();
            return;
          }
        }
        renderApp();
      } else {
        feedbackEl.innerHTML = `
          <span class="feedback-badge feedback-badge--fail">
            ✗ Não reconhecido — ${formatPercent(result.bestRatio)} similaridade (mín 75%)
          </span>
        `;
      }

      // Update surrender area (attempt count changed)
      renderSurrenderArea();
    } catch (err) {
      showToast(err.message, 'error');
    }
  } else {
    // Unlock mode
    showLoading();
    try {
      const result = await attemptUnlock(input);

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
      } else {
        if (result.surrendered) {
          feedbackEl.innerHTML = `
            <span class="feedback-badge feedback-badge--warn">
              ⚠️ ${MAX_ATTEMPTS_BEFORE_REVEAL} tentativas sem sucesso! Fases intermediárias reveladas. Step regredido para ${result.currentStep}.
            </span>
          `;
        } else {
          feedbackEl.innerHTML = `
            <span class="feedback-badge feedback-badge--fail">
              ✗ Senha incorreta
            </span>
          `;

          if (result.stepDegraded) {
            showToast(`Penalidade aplicada: Step reduzido para ${result.currentStep}.`, 'warning');
          }
        }

        if (result.shouldRecommendDelete) {
          const shouldDelete = await showDeleteRecommendModal();
          if (shouldDelete) {
            await handleDelete();
            return;
          }
        }
      }

      hideLoading();
      renderApp();
    } catch (err) {
      hideLoading();
      showToast(err.message, 'error');
    }
  }

  // Clear input
  document.getElementById('attempt-input').value = '';
}

// ---- Event: Export ----

function handleExport() {
  if (!sessionUnlocked) {
    showToast('Desbloqueie o cofre primeiro para exportar.', 'warning');
    return;
  }

  try {
    const data = exportVault();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `cofre-senhas-backup-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Backup exportado com sucesso!', 'success');
  } catch (err) {
    showToast('Erro ao exportar: ' + err.message, 'error');
  }
}

// ---- Event: Import ----

async function handleImport(file) {
  if (!sessionUnlocked) {
    showToast('Desbloqueie o cofre primeiro para importar.', 'warning');
    return;
  }

  try {
    const text = await file.text();
    const data = JSON.parse(text);

    const confirmed = await showConfirm(
      'Importar Cofre',
      'Isso substituirá TODOS os dados atuais pelo backup importado. Esta ação não pode ser desfeita. Continuar?'
    );

    if (!confirmed) return;

    importVault(data);
    sessionUnlocked = false;
    sessionPassword = null;
    sessionVault = null;
    window._sessionLog = [];

    showToast('Cofre importado com sucesso! Faça o desbloqueio novamente.', 'success');
    renderApp();
  } catch (err) {
    showToast('Erro ao importar: ' + err.message, 'error');
  }
}

// ---- Event: Delete ----

async function handleDelete() {
  const meta = loadMeta();
  if (!meta) return;

  // Require typing phase 0 exactly
  const phase0Input = prompt('Para excluir o cofre, digite exatamente a Fase 0 (história):');
  if (phase0Input !== meta.phase0) {
    showToast('Texto não confere. Exclusão cancelada.', 'warning');
    return;
  }

  const confirmed = await showConfirm(
    'Excluir Cofre',
    'Todos os dados serão perdidos permanentemente. Esta ação é IRREVERSÍVEL. Continuar?'
  );

  if (!confirmed) return;

  clearAll();
  sessionUnlocked = false;
  sessionPassword = null;
  sessionVault = null;
  window._sessionLog = [];

  showToast('Cofre excluído com sucesso.', 'info');
  renderApp();
}

// ---- Render: Surrender Area (attempt counter + surrender button) ----

function renderSurrenderArea() {
  const area = document.getElementById('surrender-area');
  const counter = document.getElementById('attempt-counter');
  const meta = loadMeta();

  // Show only when locked and there's a cofre
  if (!meta || sessionUnlocked) {
    area.style.display = 'none';
    return;
  }

  area.style.display = 'flex';
  const remaining = Math.max(0, MAX_ATTEMPTS_BEFORE_REVEAL - sessionAttemptCount);
  counter.textContent = `Tentativas restantes: ${remaining} de ${MAX_ATTEMPTS_BEFORE_REVEAL}`;
}

// ---- Event: Surrender (reveal intermediate phases) ----

async function handleSurrender() {
  const meta = loadMeta();
  if (!meta || sessionUnlocked) return;

  const confirmed = await showConfirm(
    'Revelar fases intermediárias?',
    `Você ainda tem ${Math.max(0, MAX_ATTEMPTS_BEFORE_REVEAL - sessionAttemptCount)} tentativas restantes. Ao desistir, as fases intermediárias serão reveladas, mas a senha final permanecerá criptografada. O Step será regredido como penalidade.`
  );

  if (!confirmed) return;

  try {
    const result = revealIntermediatePhases();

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

function attachEventHandlers() {
  // Setup form
  document.getElementById('setup-form').addEventListener('submit', handleSetupSubmit);

  // Phase count change → regenerate fields
  document.getElementById('setup-phase-count').addEventListener('change', generatePhaseFields);
  document.getElementById('setup-phase-count').addEventListener('input', generatePhaseFields);

  // Attempt button
  document.getElementById('btn-attempt').addEventListener('click', handleAttempt);
  document.getElementById('attempt-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAttempt();
  });

  // Mode selector
  document.getElementById('mode-selector').addEventListener('change', updateModeHint);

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

  // Surrender
  document.getElementById('btn-surrender').addEventListener('click', handleSurrender);
}
