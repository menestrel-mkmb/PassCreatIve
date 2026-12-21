// === UI CORE MODULE ===
// Session state, toast notifications, loading overlay, helpers.

// ---- Session State ----
let sessionUnlocked = false;
let sessionPassword = null;   // only held in memory during unlocked session
let sessionVault = null;      // decrypted vault data
let currentScreen = 'list';   // 'list' | 'setup' | 'dashboard'
const vaultStatus = new Map(); // vault id -> integrity result

// Verifies every vault shown in the list. Corrupt vaults stay visible with a
// badge so the user can delete them or import a valid backup.
async function refreshVaultIntegrity() {
  const ids = listVaultIds();
  for (const id of ids) {
    let intact = false;
    try {
      intact = await verifyVaultIntegrity(id);
    } catch {
      intact = false;
    }
    vaultStatus.set(id, intact);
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
  if (!isoStr) return '—';
  const d = new Date(isoStr + 'T12:00:00');
  const locale = typeof getCurrentLocale === 'function' ? getCurrentLocale() : 'pt-BR';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      return new Intl.DateTimeFormat(locale).format(d);
    }
    return d.toLocaleDateString(locale);
  } catch {
    return d.toLocaleDateString('pt-BR');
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
