// === UI EVENTS MODULE ===
// All event handlers and the main attach function.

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

// ---- Attach All Event Handlers ----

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
