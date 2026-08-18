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
  if (meta) {
    const intact = await verifyVaultIntegrity();
    corruptedVault = !intact;
    if (intact && meta.maxUnlockedPhase > 0) {
      // Any fresh page load starts fully locked: phase reveal progress is
      // session-scoped, never persisted — only Fase 0 stays visible.
      meta.maxUnlockedPhase = 0;
      await saveMeta(meta);
    }
  }

  // Generate initial phase fields for setup form
  generatePhaseFields();

  // Attach all event handlers
  attachEventHandlers();

  // Render the correct screen
  renderApp();
  
  // Initialize header scramble effect
  scrambleHeaderEffect();
});
