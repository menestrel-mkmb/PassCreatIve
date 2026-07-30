// === INIT ===
// Bootstrap the application on DOM ready.

document.addEventListener('DOMContentLoaded', () => {
  // Generate initial phase fields for setup form
  generatePhaseFields();

  // Attach all event handlers
  attachEventHandlers();

  // Render the correct screen
  renderApp();
});
