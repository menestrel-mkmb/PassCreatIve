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

document.addEventListener('DOMContentLoaded', async () => {
  // Integrity check on first load: if the stored data was tampered with,
  // the vault is marked as corrupted (nothing is deleted automatically —
  // the user can import a valid backup or create a new vault).
  const meta = loadMeta();
  if (!meta && hasAnyVaultData()) {
    // meta is missing/corrupt but phases/salt/vault remain: warn instead of
    // offering a normal setup that would overwrite the only recoverable copy.
    corruptedVault = true;
  }
  if (meta) {
    const intact = await verifyVaultIntegrity();
    corruptedVault = !intact;
    if (intact && meta.maxUnlockedPhase > 0) {
      // Any fresh page load starts fully locked: phase reveal progress is
      // session-scoped, never persisted — only Fase 0 stays visible.
      meta.maxUnlockedPhase = 0;
      try {
        await saveMeta(meta);
      } catch {
        // Could not persist the locked state: fail closed instead of rendering
        // stale revealed phases from the old meta.
        corruptedVault = true;
      }
    }
  }

  // Generate initial phase fields for setup form
  generatePhaseFields();

  // Attach all event handlers
  attachEventHandlers();

  // Another tab changed the vault: this tab's session is stale. Drop the
  // unlocked session, fail closed on corruption and never inherit another
  // tab's revealed phases into this tab's locked view.
  window.addEventListener('storage', async (event) => {
    if (event.key !== null && !Object.values(KEYS).includes(event.key)) return;

    const current = loadMeta();
    const intact = current ? await verifyVaultIntegrity() : false;
    corruptedVault = current ? !intact : hasAnyVaultData();
    sessionUnlocked = false;
    sessionPassword = null;
    sessionVault = null;
    sessionAttemptCount = 0;
    capStartCount = null;

    if (intact && current.maxUnlockedPhase > 0) {
      // Re-read right before writing: other storage events from the same
      // foreign write may have been handled with an older meta snapshot.
      const latest = loadMeta();
      if (latest && latest.maxUnlockedPhase > 0) {
        latest.maxUnlockedPhase = 0;
        try {
          await saveMeta(latest);
        } catch {
          corruptedVault = true;
        }
      }
    }
    renderApp();
  });

  // Render the correct screen
  renderApp();
  
  // Initialize header scramble effect
  scrambleHeaderEffect();
});
