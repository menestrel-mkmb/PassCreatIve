// === INIT ===
// Bootstrap the application on DOM ready.

// Header title scramble effect
const HEADER_TITLE = 'PassCreatIve';
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+-=[]{}|;:,.<>?';

function scrambleHeaderEffect() {
  const titleElement = document.getElementById('header-title');
  if (!titleElement) return;
  
  let iterations = 0;
  const maxIterations = 30;
  const targetText = HEADER_TITLE;
  
  const interval = setInterval(() => {
    titleElement.textContent = targetText
      .split('')
      .map((char, index) => {
        if (index < iterations) {
          return targetText[index];
        }
        return CHARS[Math.floor(Math.random() * CHARS.length)];
      })
      .join('');
    
    iterations += Math.floor(maxIterations / 10);
    
    if (iterations >= maxIterations) {
      clearInterval(interval);
      titleElement.textContent = targetText;
    }
  }, 50);
}

function installGlobalErrorBarrier() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  window.addEventListener('error', (event) => {
    const err = event && event.error
      ? event.error
      : new Error(event && event.message ? event.message : 'Unexpected error');
    reportUnexpectedError(err, 'unexpected');
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event && event.reason
      ? event.reason
      : new Error('Unhandled rejection');
    reportUnexpectedError(reason, 'unexpected');
  });
}

installGlobalErrorBarrier();

document.addEventListener('DOMContentLoaded', async () => {
  try {
    // Apply the stored theme preference; the inline head boot already painted it.
    if (typeof initTheme === 'function') initTheme();

    // Resolve the locale and translate the static DOM before rendering screens.
    if (typeof initI18n === 'function') await initI18n();

    // A reload always starts at the vault list: no vault is active until the
    // user opens one, so no session state can leak between vaults.
    activeVaultId = null;
    currentScreen = 'list';
    resetAttemptSession();

    // Generate initial phase fields for the setup form
    generatePhaseFields();

    // Attach all event handlers
    attachEventHandlers();

    // Check every stored vault before painting the list. Corrupt vaults stay
    // visible with a badge so the user can delete them or import a backup.
    await refreshVaultIntegrity();

    // Render the correct screen
    renderApp();

    // Initialize header scramble effect
    scrambleHeaderEffect();

    // Another tab changed the vaults: this tab's session is stale. Drop the
    // active vault and return to the list, never inheriting another tab's
    // revealed phases or unlocked session.
    window.addEventListener('storage', async (event) => {
      if (!isVaultStorageKey(event.key)) return;
      try {
        activeVaultId = null;
        currentScreen = 'list';
        sessionUnlocked = false;
        sessionPassword = null;
        sessionVault = null;
        resetAttemptSession();

        await refreshVaultIntegrity();
        safeRenderApp('render');
      } catch (err) {
        reportUnexpectedError(err, 'render');
      }
    });
  } catch (err) {
    reportUnexpectedError(err, 'startup');
  }
});
