// === UI CORE MODULE ===
// Session state, toast notifications, loading overlay, helpers.

// ---- Session State ----
let sessionUnlocked = false;
let sessionPassword = null;   // only held in memory during unlocked session
let sessionVault = null;      // decrypted vault data
let corruptedVault = false;   // set when the stored data fails the integrity check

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

// ---- Header Badge ----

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

// ---- Render: Surrender Area (remaining attempts + surrender button) ----

function renderSurrenderArea() {
  const area = document.getElementById('surrender-area');
  const counter = document.getElementById('attempt-counter');
  const meta = loadMeta();

  // Show only when locked and there's a cofre
  if (!meta || sessionUnlocked) {
    area.style.display = 'none';
    return;
  }

  const { remaining, capped } = getRemainingAttempts(meta);
  const input = document.getElementById('attempt-input');
  const btn = document.getElementById('btn-attempt');

  if (remaining <= 0) {
    // Surrendered: no more attempts this session
    area.style.display = 'flex';
    counter.textContent = 'Tentativas esgotadas — recarregue a página para uma nova sessão';
    if (input) input.disabled = true;
    if (btn) btn.disabled = true;
    return;
  }

  if (input) input.disabled = false;
  if (btn) btn.disabled = false;
  area.style.display = 'flex';
  counter.textContent = capped
    ? `Tentativas restantes: ${remaining} de ${FINAL_ATTEMPTS_CAP} (senha final liberada)`
    : `Tentativas restantes: ${remaining} de ${MAX_ATTEMPTS_BEFORE_REVEAL}`;
}
