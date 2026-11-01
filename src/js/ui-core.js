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
    vaultStatus.set(id, await verifyVaultIntegrity(id));
  }
  for (const id of [...vaultStatus.keys()]) {
    if (!ids.includes(id)) vaultStatus.delete(id);
  }
}

// ---- Toast ----

// Phosphor Icons SVG (Solid, branco)
const phosphorIcons = {
  error: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 256 256" fill="white"><path d="M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24Zm0 192a88 88 0 1 1 88-88A88.1 88.1 0 0 1 128 216Zm36-72a12 12 0 0 1-12 12h-12v12a12 12 0 0 1-24 0v-12h-12a12 12 0 0 1 0-24h12v-12a12 12 0 0 1 24 0v12h12a12 12 0 0 1 12 12Z"/></svg>',
  info: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 256 256" fill="white"><path d="M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24Zm0 192a88 88 0 1 1 88-88A88.1 88.1 0 0 1 128 216Zm12-88v48a12 12 0 0 1-24 0v-48a12 12 0 0 1 24 0Zm-12-56a14 14 0 1 1-14 14A14 14 0 0 1 128 72Z"/></svg>',
  success: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 256 256" fill="white"><path d="M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24Zm-4.8 148.8a12 12 0 0 1-17 0l-40-40a12 12 0 0 1 17-17L116 149l60.8-60.8a12 12 0 0 1 17 17Z"/></svg>',
  warning: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 256 256" fill="white"><path d="M138.8 16.8a28 28 0 0 0-41.6 0l-90 104a28 28 0 0 0 20.8 46.4h20v48a12 12 0 0 0 12 12h120a12 12 0 0 0 12-12v-48h20a28 28 0 0 0 20.8-46.4ZM128 228H72v-48a12 12 0 0 1 12-12h88a12 12 0 0 1 12 12v48Zm44-84H84l72-83.2Z"/></svg>',
};

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `<span class="toast__icon">${phosphorIcons[type] || phosphorIcons.info}</span> ${escapeHtml(message)}`;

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

function formatPercent(ratio) {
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
  const meta = currentScreen === 'dashboard' && activeVaultId ? loadMeta() : null;

  // Show only on the dashboard, locked, with an active vault
  if (!meta || sessionUnlocked) {
    area.style.display = 'none';
    return;
  }

  const { remaining, capped } = getRemainingAttempts();
  const input = document.getElementById('attempt-input');
  const btn = document.getElementById('btn-attempt');

  if (remaining <= 0) {
    // Surrendered: no more attempts this session. The user can only review the
    // revealed phases or delete the vault — show the delete action here too.
    area.style.display = 'flex';
    counter.textContent = 'Tentativas esgotadas — recarregue a página para uma nova sessão';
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
  area.style.display = 'flex';
  counter.textContent = capped
    ? `Tentativas restantes: ${remaining} de ${FINAL_ATTEMPTS_CAP}`
    : `Tentativas restantes: ${remaining} de ${MAX_ATTEMPTS_BEFORE_REVEAL}`;
}
