// === UI RENDERING MODULE ===
// Render functions for the dashboard: steps, phases, history, setup fields.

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
