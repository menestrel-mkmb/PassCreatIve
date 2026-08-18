// === INIT ===
// Bootstrap the application on DOM ready.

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
});
