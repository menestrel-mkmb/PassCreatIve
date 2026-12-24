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
  const vaultBar = document.getElementById('vault-bar');
  const vaultNameEl = document.getElementById('dashboard-title');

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
    if (vaultBar) vaultBar.hidden = true;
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
    if (vaultBar) vaultBar.hidden = false;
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
  if (vaultBar) vaultBar.hidden = false;
  if (backBtn) backBtn.style.display = '';
  if (vaultNameEl) vaultNameEl.textContent = meta.name || t('common.vault');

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
        <p>${escapeHtml(t('vaultList.empty'))}</p>
        <button class="btn btn--primary" data-action="new">${escapeHtml(t('vaultList.emptyAction'))}</button>
      </div>
    `;
    return;
  }

  container.innerHTML = vaults.map(({ id, meta }) => {
    const rawStatus = vaultStatus.get(id);
    const status = rawStatus === true ? 'ok' : (rawStatus === false ? 'tampered' : (rawStatus || 'ok'));
    const corrupt = !meta || status === 'tampered';
    const verifyError = !corrupt && status === 'error';
    const name = meta && meta.name ? meta.name : t('vaultList.corruptName');
    const created = meta && meta.createdAt ? formatDate(meta.createdAt) : '—';
    const step = meta && Number.isInteger(meta.currentStep) ? meta.currentStep : 0;
    let statusBadge = '';
    if (corrupt) {
      statusBadge = `<span class="vault-card__badge">${iconSvg('alert')} ${escapeHtml(t('vaultList.corruptBadge'))}</span>`;
    } else if (verifyError) {
      statusBadge = `<span class="vault-card__badge">${iconSvg('alert')} ${escapeHtml(t('vaultList.verifyErrorBadge'))}</span>`;
    }
    const progress = corrupt
      ? t('vaultList.unreadable')
      : (verifyError ? t('vaultList.verifyErrorProgress') : t('common.stepOf', { step, max: MAX_STEP }));

    return `
      <article class="vault-card ${corrupt ? 'vault-card--corrupt' : ''}"
               data-vault-id="${escapeHtml(id)}">
        <div class="vault-card__info">
          <h3 class="vault-card__name">${escapeHtml(name)}</h3>
          <p class="vault-card__meta">
            ${escapeHtml(progress)}
            · ${escapeHtml(t('vaultList.createdOn', { date: created }))}
          </p>
          ${statusBadge}
        </div>
        <div class="vault-card__actions">
          ${corrupt ? '' : `<button class="btn btn--primary btn--sm" data-action="open">${escapeHtml(t('vaultList.open'))}</button>`}
          ${!corrupt && !verifyError ? `<button class="btn btn--outline btn--sm" data-action="rename">${escapeHtml(t('vaultList.rename'))}</button>` : ''}
          <button class="btn btn--outline btn--sm" data-action="delete">${escapeHtml(t('vaultList.delete'))}</button>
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
    bar.setAttribute('aria-valuetext', t('common.stepOf', { step: meta.currentStep, max: MAX_STEP }));
  }
  const statusEl = document.getElementById('step-status-text');
  if (meta.currentStep >= MAX_STEP) {
    statusEl.innerHTML = `${iconSvg('check')} ${escapeHtml(t('progress.completed'))}`;
    statusEl.classList.add('text-ok');
  } else {
    statusEl.textContent = t('common.stepOf', { step: meta.currentStep, max: MAX_STEP });
    statusEl.classList.remove('text-ok');
  }

  // Next advance
  const nextAdvance = document.getElementById('step-next-advance');
  nextAdvance.classList.remove('text-ok', 'text-accent');
  if (meta.currentStep >= MAX_STEP) {
    nextAdvance.textContent = t('progress.completeMessage');
    nextAdvance.classList.add('text-ok');
  } else {
    const nextDate = getNextAdvanceDate(meta.currentStep, meta.lastStepChangeDate);
    if (nextDate) {
      const days = getDaysRequired(meta.currentStep);
      nextAdvance.textContent = t('progress.nextAdvance', {
        count: days,
        days,
        date: formatDate(nextDate),
      });
    } else {
      nextAdvance.textContent = t('progress.available');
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
        <div class="phase-card__index">${escapeHtml(t('phases.phase0Label'))}</div>
        <div class="phase-card__content">${escapeHtml(meta.phase0)}</div>
      </div>
    `;

    html += `
      <details class="phases-collapse">
        <summary>${escapeHtml(t('phases.collapsedSummary', { count: intermediates.length }))}</summary>
    `;
    intermediates.forEach((phase, i) => {
      html += `
        <div class="phase-card">
          <div class="phase-card__index">${escapeHtml(t('phases.phaseLabel', { index: i + 1 }))}</div>
          <div class="phase-card__content">${escapeHtml(phase)}</div>
        </div>
      `;
    });
    html += `</details>`;

    html += `
      <div class="phase-card phase-card--final">
        <div class="phase-card__index">${escapeHtml(t('phases.finalLabel', { index: finalIdx }))}</div>
        <div class="phase-card__content">${escapeHtml(sessionPassword)}</div>
      </div>
    `;

    container.innerHTML = html;
    countEl.textContent = t('phases.visibleCount', {
      visible: meta.totalPhases,
      total: meta.totalPhases,
    });
    return;
  }

  // Locked view: Fase 0 (always visible)
  let html = `
    <div class="phase-card">
      <div class="phase-card__index">${escapeHtml(t('phases.phase0Label'))}</div>
      <div class="phase-card__content">${escapeHtml(meta.phase0)}</div>
    </div>
  `;

  // Intermediates
  for (let i = 0; i < intermediates.length; i++) {
    const phaseIdx = i + 1;
    const isUnlocked = phaseIdx <= unlockedUpTo;
    html += `
      <div class="phase-card ${isUnlocked ? '' : 'phase-card--locked'}">
        <div class="phase-card__index">${escapeHtml(t('phases.phaseLabel', { index: phaseIdx }))}</div>
        <div class="phase-card__content">${isUnlocked ? escapeHtml(intermediates[i]) : `<span class="locked-label">${iconSvg('lock')} ${escapeHtml(t('phases.locked'))}</span>`}</div>
      </div>
    `;
  }

  // Final phase (N-1) — locked view never reaches it: maxUnlockedPhase tops out
  // at the last intermediate (N-2).
  html += `
    <div class="phase-card phase-card--locked">
      <div class="phase-card__index">${escapeHtml(t('phases.finalLabel', { index: finalIdx }))}</div>
      <div class="phase-card__content"><span class="locked-label">${iconSvg('lock')} ${escapeHtml(t('phases.unavailable'))}</span></div>
    </div>
  `;

  container.innerHTML = html;
  countEl.textContent = t('phases.visibleCount', {
    visible: Math.min(unlockedUpTo + 1, meta.totalPhases),
    total: meta.totalPhases,
  });
}

// ---- Render: History ----

function renderHistory() {
  const tbody = document.getElementById('history-tbody');

  if (!sessionUnlocked || !sessionVault) {
    tbody.innerHTML = `<tr><td colspan="4" class="table__empty">
      ${escapeHtml(t('history.locked'))}
    </td></tr>`;
    return;
  }

  const rawLog = Array.isArray(sessionVault.stepLog) ? sessionVault.stepLog : [];
  const log = rawLog.filter(
    (entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
  );
  if (log.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="table__empty">
      ${escapeHtml(t('history.empty'))}
    </td></tr>`;
    return;
  }

  // Show most recent first
  const reversed = [...log].reverse();
  tbody.innerHTML = reversed.map(entry => {
    let modeLabel;
    if (entry.mode === 'train') modeLabel = t('history.modeTrain');
    else if (entry.mode === 'surrender') modeLabel = t('history.modeSurrender');
    else modeLabel = t('history.modeUnlock');
    const resultIcon = entry.success ? iconSvg('check') : iconSvg('x');
    const resultLabel = entry.success ? t('history.success') : t('history.failure');
    const resultClass = entry.success ? 'feedback-badge--success' : 'feedback-badge--fail';
    let detail = '—';
    if (entry.mode === 'train' && entry.similarity !== undefined) {
      const percent = formatPercent(entry.similarity);
      detail = entry.phaseMatched !== undefined
        ? t('history.similarityPhase', { percent, index: entry.phaseMatched + 1 })
        : t('history.similarity', { percent });
    } else if (entry.mode === 'surrender') {
      detail = t('history.surrenderDetail', { count: entry.attemptCount || '?' });
    } else if (entry.mode === 'unlock' && entry.success && entry.newStep !== undefined) {
      detail = t('history.advanceDetail', { step: entry.newStep });
    } else if (entry.mode === 'unlock' && !entry.success) {
      detail = t('history.decryptFailure');
    }

    return `
      <tr>
        <td>${formatDate(entry.date)}</td>
        <td>${escapeHtml(modeLabel)}</td>
        <td><span class="feedback-badge ${resultClass}">${resultIcon} ${escapeHtml(resultLabel)}</span></td>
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
      numberHtml = t('setup.storyLabel');
      placeholder = t('setup.storyPlaceholder');
    } else if (i === count) {
      numberHtml = t('setup.phaseLabel', { index: i });
      placeholder = t('setup.finalPlaceholder');
    } else {
      numberHtml = t('setup.phaseLabel', { index: i });
      placeholder = t('setup.intermediatePlaceholder');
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
      <label class="phase-input-row__number" for="setup-phase-confirm">${escapeHtml(t('setup.confirmLabel'))}</label>
      <input type="text" class="input input--mono"
             id="setup-phase-confirm"
             placeholder="${escapeHtml(t('setup.confirmPlaceholder'))}"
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
