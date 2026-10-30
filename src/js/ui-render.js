// === UI RENDERING MODULE ===
// Render functions for the dashboard: steps, phases, history, setup fields.

// ---- Render: App Shell ----
// Locked:  Fases Visíveis + input único (tentativas)
// Unlocked: Progresso do Calendário + fases colapsadas + histórico + avançadas

function renderApp() {
  const meta = loadMeta();
  const setupScreen = document.getElementById('setup-screen');
  const dashboard = document.getElementById('dashboard');
  const lockedView = document.getElementById('locked-view');
  const unlockedView = document.getElementById('unlocked-view');
  const relockBtn = document.getElementById('btn-relock');
  const corruptionWarn = document.getElementById('corruption-warning');

  if (!meta || corruptedVault) {
    setupScreen.classList.add('section--visible');
    dashboard.classList.remove('section--visible');
    updateHeaderBadge(false);
    if (corruptionWarn) corruptionWarn.style.display = corruptedVault ? 'block' : 'none';
    return;
  }

  if (corruptionWarn) corruptionWarn.style.display = 'none';
  setupScreen.classList.remove('section--visible');
  dashboard.classList.add('section--visible');

  if (sessionUnlocked) {
    lockedView.style.display = 'none';
    unlockedView.style.display = 'flex';
    relockBtn.style.display = '';
  } else {
    lockedView.style.display = 'flex';
    unlockedView.style.display = 'none';
    relockBtn.style.display = 'none';
  }

  updateHeaderBadge(sessionUnlocked);
  renderStepProgress(meta);
  renderPhases(meta);
  renderHistory();
  renderSurrenderArea();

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
// Locked:   Fase 0 + intermediárias até maxUnlockedPhase + senha final bloqueada
// Unlocked: Fase 0 + Fase final, com as intermediárias colapsadas em <details>

function renderPhases(meta) {
  const container = document.getElementById('phases-list-container');
  const countEl = document.getElementById('phases-unlocked-count');

  const obfRaw = loadPhasesObfRaw();
  const intermediates = obfRaw ? JSON.parse(deobfuscate(obfRaw)) : [];
  const unlockedUpTo = meta.maxUnlockedPhase;
  const finalIdx = meta.totalPhases - 1;

  if (sessionUnlocked && sessionPassword) {
    // Compact view: Fase 0 + Senha Final, intermediates collapsed
    let html = `
      <div class="phase-card">
        <div class="phase-card__index">Fase 0 — História</div>
        <div class="phase-card__content">${escapeHtml(meta.phase0)}</div>
      </div>
    `;

    html += `
      <details class="phases-collapse">
        <summary>Fases intermediárias (${intermediates.length}) — expandir</summary>
    `;
    intermediates.forEach((phase, i) => {
      html += `
        <div class="phase-card">
          <div class="phase-card__index">Fase ${i + 1}</div>
          <div class="phase-card__content">${escapeHtml(phase)}</div>
        </div>
      `;
    });
    html += `</details>`;

    html += `
      <div class="phase-card phase-card--final">
        <div class="phase-card__index">Fase ${finalIdx} — Senha Final</div>
        <div class="phase-card__content">${escapeHtml(sessionPassword)}</div>
      </div>
    `;

    container.innerHTML = html;
    countEl.textContent = `${meta.totalPhases} de ${meta.totalPhases} visíveis`;
    return;
  }

  // Locked view: Fase 0 (always visible)
  let html = `
    <div class="phase-card">
      <div class="phase-card__index">Fase 0 — História</div>
      <div class="phase-card__content">${escapeHtml(meta.phase0)}</div>
    </div>
  `;

  // Intermediates
  for (let i = 0; i < intermediates.length; i++) {
    const phaseIdx = i + 1;
    const isUnlocked = phaseIdx <= unlockedUpTo;
    html += `
      <div class="phase-card ${isUnlocked ? '' : 'phase-card--locked'}">
        <div class="phase-card__index">Fase ${phaseIdx}</div>
        <div class="phase-card__content">${isUnlocked ? escapeHtml(intermediates[i]) : 'Bloqueada'}</div>
      </div>
    `;
  }

  // Final phase (N-1) — only if unlocked
  if (unlockedUpTo >= finalIdx) {
    html += `
      <div class="phase-card phase-card--locked">
        <div class="phase-card__index">Fase ${finalIdx} — Senha Final</div>
        <div class="phase-card__content">Faça o desbloqueio para ver</div>
      </div>
    `;
  } else {
    html += `
      <div class="phase-card phase-card--locked">
        <div class="phase-card__index">Fase ${finalIdx} — Senha Final</div>
        <div class="phase-card__content">Indisponível</div>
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
        <td>${escapeHtml(detail)}</td>
      </tr>
    `;
  }).join('');
}

// ---- Render: Setup Phase Fields ----

function generatePhaseFields() {
  const countInput = document.getElementById('setup-phase-count');
  const container = document.getElementById('setup-phases-container');
  // The count input represents the phases from 1 to N (the chain of
  // intermediates + final password). Fase 0 (the story) is outside the count.
  const count = Math.min(10, Math.max(3, parseInt(countInput.value) || 3));
  countInput.value = count;

  // Sync stepper button states with the current (clamped) count
  const minusBtn = document.getElementById('setup-phase-count-minus');
  const plusBtn = document.getElementById('setup-phase-count-plus');
  if (minusBtn) minusBtn.disabled = count <= 3;
  if (plusBtn) plusBtn.disabled = count >= 10;

  // Preserve typed values when the phase count changes (less destructive:
  // increasing the count keeps everything already filled in).
  const existing = {};
  container.querySelectorAll('input, textarea').forEach((el) => {
    if (el.id) existing[el.id] = el.value;
  });

  let html = '';
  for (let i = 0; i <= count; i++) {
    let numberHtml, placeholder;
    if (i === 0) {
      numberHtml = `História`;
      placeholder = 'A história ou frase completa…';
    } else if (i === count) {
      numberHtml = `Fase ${i}`;
      placeholder = 'A senha final (será confirmada abaixo)…';
    } else {
      numberHtml = `Fase ${i}`;
      placeholder = `Digite a abreviação/substituição da fase anterior…`;
    }

    // Use textarea only for phase 0 (story)
    const isTextarea = (i === 0);
    html += `
      <div class="phase-input-row">
        <span class="phase-input-row__number">${numberHtml}</span>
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

  // Confirmation field for the final password (must match Fase count)
  html += `
    <div class="phase-input-row">
      <span class="phase-input-row__number">Confirmar senha</span>
      <input type="text" class="input input--mono"
             id="setup-phase-confirm"
             placeholder="Digite novamente a senha final…"
             maxlength="200" required>
    </div>
  `;

  container.innerHTML = html;

  // Block pasting into the confirmation field: the goal is to force the user
  // to actually retype the final password (offline-first SPA, no issue).
  const confirmInput = document.getElementById('setup-phase-confirm');
  if (confirmInput) {
    confirmInput.addEventListener('paste', (e) => {
      e.preventDefault();
      showToast('Colar não é permitido neste campo — digite a senha final novamente.', 'warning');
    });
  }

  // Restore preserved values (only fields that still exist keep their value)
  container.querySelectorAll('input, textarea').forEach((el) => {
    if (el.id && existing[el.id] !== undefined) {
      el.value = existing[el.id];
    }
  });
}
