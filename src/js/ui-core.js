// === UI CORE MODULE ===
// Session state, toast notifications, loading overlay, helpers.

// ---- Session State ----
let sessionUnlocked = false;
let sessionPassword = null;   // only held in memory during unlocked session
let sessionVault = null;      // decrypted vault data
let currentScreen = 'list';   // 'list' | 'setup' | 'dashboard'
const vaultStatus = new Map(); // vault id -> 'ok' | 'tampered' | 'error'

// Verifies every vault shown in the list. Tampered vaults stay visible with a
// badge so the user can delete them or import a valid backup; verification
// failures get a distinct 'error' status (not proof of tampering).
async function refreshVaultIntegrity() {
  const ids = listVaultIds();
  for (const id of ids) {
    let status = 'ok';
    try {
      status = (await verifyVaultIntegrity(id)) ? 'ok' : 'tampered';
    } catch {
      status = 'error';
    }
    vaultStatus.set(id, status);
  }
  for (const id of [...vaultStatus.keys()]) {
    if (!ids.includes(id)) vaultStatus.delete(id);
  }
}

// ---- Icons ----

// References the inline SVG sprite in index.html.
const iconIds = {
  check: 'i-check',
  x: 'i-x',
  alert: 'i-alert',
  info: 'i-info',
  lock: 'i-lock',
  unlock: 'i-unlock',
};

function iconSvg(name) {
  const id = iconIds[name] || iconIds.info;
  return `<svg class="icon" aria-hidden="true" focusable="false"><use href="#${id}"></use></svg>`;
}

// ---- Toast ----

const toastIcons = {
  error: 'x',
  info: 'info',
  success: 'check',
  warning: 'alert',
};

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `<span class="toast__icon">${iconSvg(toastIcons[type] || 'info')}</span> <span>${escapeHtml(message)}</span>`;

  container.appendChild(toast);

  const dismiss = () => {
    toast.classList.add('toast--exiting');
    setTimeout(() => toast.remove(), 200);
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

// ---- Helpers ----

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

function formatDate(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoStr);
  if (!match) return '—';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day, 12);
  if (
    d.getFullYear() !== year
    || d.getMonth() !== month - 1
    || d.getDate() !== day
  ) {
    return '—';
  }
  const locale = typeof getCurrentLocale === 'function' ? getCurrentLocale() : 'pt-BR';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      return new Intl.DateTimeFormat(locale).format(d);
    }
    return d.toLocaleDateString(locale);
  } catch {
    try {
      return d.toLocaleDateString('pt-BR');
    } catch {
      return '—';
    }
  }
}

function formatPercent(ratio) {
  const locale = typeof getCurrentLocale === 'function' ? getCurrentLocale() : 'pt-BR';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.NumberFormat === 'function') {
      return new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: 0,
      }).format(ratio);
    }
  } catch {
    // fall back to the plain rounding below
  }
  return Math.round(ratio * 100) + '%';
}

// ---- Header Badge ----

function updateHeaderBadge(unlocked) {
  const badge = document.getElementById('header-badge');
  if (!badge) return;
  const meta = currentScreen === 'dashboard' && activeVaultId ? loadMeta() : null;
  if (!meta) {
    badge.style.display = 'none';
    return;
  }
  badge.style.display = '';
  if (unlocked) {
    badge.innerHTML = `${iconSvg('unlock')} ${t('header.unlocked')}`;
    badge.className = 'app-header__badge';
  } else {
    badge.innerHTML = `${iconSvg('lock')} ${t('header.locked')}`;
    badge.className = 'app-header__badge app-header__badge--locked';
  }
}

// ---- Error Reporting / Classification ----

const ERROR_MODAL_FALLBACKS = {
  title: 'Algo deu errado',
  backupTitle: 'Importação bloqueada',
  close: 'Entendi',
  detailsSummary: 'Detalhes técnicos',
  unexpected: 'Ocorreu um erro inesperado. Se o problema continuar, recarregue a página.',
  uncertain: 'Algo deu errado e não foi possível confirmar o estado dos dados. Recarregue a página antes de continuar ou importe um backup.',
  startup: 'Não foi possível iniciar. Recarregue a página.',
  unlockScreen: 'O cofre foi desbloqueado, mas a tela não pôde ser atualizada. Seus dados foram salvos. Recarregue a página.',
  saveAttempt: 'Não foi possível concluir a tentativa. Nada foi salvo ou alterado.',
  setup: 'Não foi possível criar o cofre. Nada foi salvo ou alterado.',
  setupSaved: 'O cofre foi criado, mas a tela não pôde ser atualizada. Recarregue a página.',
  surrender: 'Não foi possível concluir a desistência. Nada foi salvo ou alterado.',
  openVault: 'Não foi possível abrir o cofre. Nada foi alterado. Tente novamente ou recarregue a página.',
  openVaultSaved: 'O cofre foi aberto, mas a tela não pôde ser atualizada. Recarregue a página.',
  lockVault: 'Não foi possível bloquear a sessão. Nada foi alterado.',
  export: 'Não foi possível exportar o cofre. Nenhum arquivo foi gerado.',
  import: 'Não foi possível importar o backup. Nada foi salvo ou alterado.',
  importSaved: 'O cofre foi importado, mas a tela não pôde ser atualizada. Recarregue a página.',
  delete: 'Não foi possível excluir o cofre. Nada foi alterado.',
  rename: 'Não foi possível renomear o cofre. Nada foi alterado.',
  renameSaved: 'O nome foi salvo, mas a tela não pôde ser atualizada. Recarregue a página.',
  render: 'A tela não pôde ser atualizada. Recarregue a página.',
  landing: 'Não foi possível carregar a página. Recarregue ou tente novamente.',
};

const DOMAIN_ERROR_CODES = new Set([
  'nameTooLong',
  'nameEmpty',
  'phaseCountRange',
  'finalEmpty',
  'phaseEmpty',
  'phaseContainsFinal',
  'phaseTooSimilar',
  'lastIntermediateSimilarity',
  'setupMismatch',
  'vaultNotFound',
  'vaultDataMissing',
  'unlockToExport',
]);

function isKnownError(err) {
  return !!(err && typeof err.code === 'string' && hasI18nMessage(`errors.${err.code}`));
}

function isDomainError(err) {
  return !!(err && typeof err.code === 'string' && DOMAIN_ERROR_CODES.has(err.code));
}

function formatErrorDetails(err) {
  if (!err) return 'Error';
  if (typeof err === 'object') {
    const name = err.name || 'Error';
    const message = err.message !== undefined ? err.message : String(err);
    return `${name}: ${message}`;
  }
  return String(err);
}

function errorModalText(contextKey) {
  const key = `errorModal.${contextKey}`;
  const fallback = ERROR_MODAL_FALLBACKS[contextKey] || ERROR_MODAL_FALLBACKS.unexpected;
  return tOr(key, fallback);
}

function reportUnexpectedError(err, contextKey = 'unexpected') {
  if (err && typeof err === 'object') {
    if (err.__reported) return Promise.resolve();
    try { err.__reported = true; } catch { /* frozen error object */ }
  }
  const key = err && err.rollbackFailed ? 'uncertain' : contextKey;
  const message = errorModalText(key);
  const details = formatErrorDetails(err);
  return showErrorModal({
    title: tOr('errorModal.title', ERROR_MODAL_FALLBACKS.title),
    message,
    details,
  });
}

function showBlockingErrorModal(err) {
  const known = err && typeof err.code === 'string' && hasI18nMessage(`errors.${err.code}`);
  const message = known
    ? translateError(err)
    : errorModalText('unexpected');
  return showErrorModal({
    title: tOr('errorModal.backupTitle', ERROR_MODAL_FALLBACKS.backupTitle),
    message,
    details: known ? '' : formatErrorDetails(err),
  });
}

function safeRenderApp(contextKey = 'render') {
  if (typeof renderApp !== 'function') return;
  try {
    renderApp();
  } catch (err) {
    reportUnexpectedError(err, contextKey);
  }
}

// ---- Render: Surrender Area (remaining attempts + surrender button) ----

function renderSurrenderArea() {
  const area = document.getElementById('surrender-area');
  const counter = document.getElementById('attempt-counter');
  const meta = currentScreen === 'dashboard' && activeVaultId ? loadMeta() : null;

  // Show only on the dashboard, locked, with an active vault
  if (!meta || sessionUnlocked) {
    area.hidden = true;
    return;
  }

  const { remaining, capped } = getRemainingAttempts();
  const input = document.getElementById('attempt-input');
  const btn = document.getElementById('btn-attempt');

  if (remaining <= 0) {
    // Surrendered: no more attempts this session. The user can only review the
    // revealed phases or delete the vault — show the delete action here too.
    area.hidden = false;
    counter.textContent = t('surrenderArea.exhausted');
    if (input) input.disabled = true;
    if (btn) btn.disabled = true;
    const deleteBtn = document.getElementById('btn-delete-surrender');
    if (deleteBtn) deleteBtn.style.display = '';
    return;
  }

  const deleteBtn = document.getElementById('btn-delete-surrender');
  if (deleteBtn) deleteBtn.style.display = 'none';
  if (input) input.disabled = false;
  if (btn) btn.disabled = false;
  area.hidden = false;
  const total = capped ? FINAL_ATTEMPTS_CAP : MAX_ATTEMPTS_BEFORE_REVEAL;
  counter.textContent = t('surrenderArea.remaining', { remaining, total });
}
