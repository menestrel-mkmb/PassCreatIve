// === UI RENDERING MODULE ===
// Render functions for the dashboard: steps, phases, history, setup fields.

// ---- Render: App Shell ----
// Three screens: the vault list, the setup form and the active vault
// dashboard. Locked dashboard: Fases Visíveis + input único (tentativas).
// Unlocked dashboard: Progresso do Calendário + fases colapsadas + histórico.

function setScreenVisible(el, visible) {
  if (!el) return;
  if (visible) el.classList.add('section--visible');
  else el.classList.remove('section--visible');
}

function renderApp() {
  const listScreen = document.getElementById('vault-list-screen');
  const setupScreen = document.getElementById('setup-screen');
  const dashboard = document.getElementById('dashboard');
  const lockedView = document.getElementById('locked-view');
  const unlockedView = document.getElementById('unlocked-view');
  const relockBtn = document.getElementById('btn-relock');
  const backBtn = document.getElementById('btn-back-list');
  const vaultNameEl = document.getElementById('header-vault-name');

  // An active vault without a readable meta can never be rendered safely.
  if (currentScreen === 'dashboard' && (!activeVaultId || !loadMeta())) {
    currentScreen = 'list';
    activeVaultId = null;
  }

  if (currentScreen === 'list') {
    activeVaultId = null;
    setScreenVisible(listScreen, true);
    setScreenVisible(setupScreen, false);
    setScreenVisible(dashboard, false);
    if (relockBtn) relockBtn.style.display = 'none';
    if (backBtn) backBtn.style.display = 'none';
    if (vaultNameEl) vaultNameEl.textContent = '';
    updateHeaderBadge(false);
    renderVaultList();
    return;
  }

  if (currentScreen === 'setup') {
    activeVaultId = null;
    setScreenVisible(listScreen, false);
    setScreenVisible(setupScreen, true);
    setScreenVisible(dashboard, false);
    if (relockBtn) relockBtn.style.display = 'none';
    if (backBtn) backBtn.style.display = '';
    if (vaultNameEl) vaultNameEl.textContent = '';
    updateHeaderBadge(false);
    generatePhaseFields();
    return;
  }

  const meta = loadMeta();
  setScreenVisible(listScreen, false);
  setScreenVisible(setupScreen, false);
  setScreenVisible(dashboard, true);
  if (backBtn) backBtn.style.display = '';
  if (vaultNameEl) vaultNameEl.textContent = meta.name || 'Cofre';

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
}

// ---- Render: Vault List ----

function renderVaultList() {
  const container = document.getElementById('vault-list');
  if (!container) return;

  const vaults = listVaults();

  if (vaults.length === 0) {
    container.innerHTML = `
      <div class="vault-list__empty">
        <p>Nenhum cofre ainda. Crie o primeiro para começar a treinar sua senha.</p>
        <button class="btn btn--primary" data-action="new">Criar meu primeiro cofre</button>
      </div>
    `;
    return;
  }

  container.innerHTML = vaults.map(({ id, meta }) => {
    const corrupt = !meta || vaultStatus.get(id) === false;
    const name = meta && meta.name ? meta.name : 'Cofre corrompido';
    const created = meta && meta.createdAt ? formatDate(meta.createdAt) : '—';
    const step = meta && Number.isInteger(meta.currentStep) ? meta.currentStep : 0;
    const statusBadge = corrupt
      ? `<span class="vault-card__badge">${iconSvg('alert')} Integridade comprometida</span>`
      : '';

    return `
      <article class="vault-card ${corrupt ? 'vault-card--corrupt' : ''}"
               data-vault-id="${escapeHtml(id)}">
        <div class="vault-card__info">
          <h3 class="vault-card__name">${escapeHtml(name)}</h3>
          <p class="vault-card__meta">
            ${corrupt ? 'Dados ilegíveis' : `Step ${step} de ${MAX_STEP}`}
            · Criado em ${created}
          </p>
          ${statusBadge}
        </div>
        <div class="vault-card__actions">
          ${corrupt ? '' : '<button class="btn btn--primary btn--sm" data-action="open">Abrir</button>'}
          <button class="btn btn--outline btn--sm" data-action="delete">Excluir</button>
        </div>
      </article>
    `;
  }).join('');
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
  const bar = document.getElementById('step-progress-bar');
  if (bar) {
    bar.setAttribute('aria-valuenow', String(meta.currentStep));
    bar.setAttribute('aria-valuetext', `Step ${meta.currentStep} de ${MAX_STEP}`);
  }
  const statusEl = document.getElementById('step-status-text');
  if (meta.currentStep >= MAX_STEP) {
    statusEl.innerHTML = `${iconSvg('check')} Concluído`;
    statusEl.classList.add('text-ok');
  } else {
    statusEl.textContent = `Step ${meta.currentStep} de ${MAX_STEP}`;
    statusEl.classList.remove('text-ok');
  }

  // Next advance
  const nextAdvance = document.getElementById('step-next-advance');
  nextAdvance.classList.remove('text-ok', 'text-accent');
  if (meta.currentStep >= MAX_STEP) {
    nextAdvance.textContent = 'Calendário completo — parabéns!';
    nextAdvance.classList.add('text-ok');
  } else {
    const nextDate = getNextAdvanceDate(meta.currentStep, meta.lastStepChangeDate);
    if (nextDate) {
      const days = getDaysRequired(meta.currentStep);
      nextAdvance.textContent = `Próximo avanço disponível em: ${nextDate} (${days} dias após último avanço)`;
    } else {
      nextAdvance.textContent = 'Avanço disponível agora! Faça o desbloqueio com a senha final.';
      nextAdvance.classList.add('text-accent');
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
        <div class="phase-card__index">Fase 0 — história</div>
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
        <div class="phase-card__index">Fase ${finalIdx} — senha final</div>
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
      <div class="phase-card__index">Fase 0 — história</div>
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
        <div class="phase-card__content">${isUnlocked ? escapeHtml(intermediates[i]) : `<span class="locked-label">${iconSvg('lock')} Bloqueada</span>`}</div>
      </div>
    `;
  }

  // Final phase (N-1) — locked view never reaches it: maxUnlockedPhase tops out
  // at the last intermediate (N-2).
  html += `
    <div class="phase-card phase-card--locked">
      <div class="phase-card__index">Fase ${finalIdx} — senha final</div>
      <div class="phase-card__content"><span class="locked-label">${iconSvg('lock')} Indisponível</span></div>
    </div>
  `;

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
    const resultIcon = entry.success ? iconSvg('check') : iconSvg('x');
    const resultLabel = entry.success ? 'Sucesso' : 'Falha';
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
        <td><span class="feedback-badge ${resultClass}">${resultIcon} ${resultLabel}</span></td>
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
        <label class="phase-input-row__number" for="setup-phase-${i}">${numberHtml}</label>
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
      <label class="phase-input-row__number" for="setup-phase-confirm">Confirmar senha</label>
      <input type="text" class="input input--mono"
             id="setup-phase-confirm"
             placeholder="Digite novamente a senha final…"
             maxlength="200" required>
    </div>
  `;

  container.innerHTML = html;

  // Restore preserved values (only fields that still exist keep their value)
  container.querySelectorAll('input, textarea').forEach((el) => {
    if (el.id && existing[el.id] !== undefined) {
      el.value = existing[el.id];
    }
  });
}
