// === INIT ===
// Bootstrap the application on DOM ready.

document.addEventListener('DOMContentLoaded', () => {
  // Any fresh page load starts fully locked: phase reveal progress is
  // session-scoped, never persisted — only Fase 0 stays visible.
  const meta = loadMeta();
  if (meta && meta.maxUnlockedPhase > 0) {
    meta.maxUnlockedPhase = 0;
    saveMeta(meta);
  }

  // Generate initial phase fields for setup form
  generatePhaseFields();

  // Attach all event handlers
  attachEventHandlers();

  // Render the correct screen
  renderApp();
});
