# Implementation Plan: UX Improvements for Password Setup

> **Historical document.** Original implementation plan, kept for context. It does not necessarily describe the current code; see `README.md` and `docs/security-audit/`.

## Updated Objective
Enhance the password creation workflow with better input handling, password visibility controls, and improved user experience (modularized for maintainability).

## Current Issues (Updated)
1. **Step Count Mismatch**: User creates N phases but form generates N input fields instead of N+1 (with confirmation)
2. **No Password Fields**: All inputs use `type="text"` instead of `type="password"` with show/hide toggle
3. **No Paste Restriction**: No protection against pasting in confirmation field

## Files to Modify (Updated)
- `src/js/ui-core.js` - Main UI logic (primary changes)
- `src/js/ui-events.js` - Event handlers
- `src/css/components.css` - Add password input wrapper styles
- `src/index.html` - Update setup form structure (if needed)

---

## Phase 1: Update Input Generation Logic

### 1.1 Modify `generatePhaseFields()` function

**Location:** `src/js/ui-core.js`

**Changes needed:**
```javascript
// Before (simplified)
function generatePhaseFields(count) {
  for (let i = 0; i < count; i++) {
    // Generates inputs for phases 0 to N-1
  }
}

// After
function generatePhaseFields(count) {
  const container = document.getElementById('setup-phases-container');
  container.innerHTML = '';

  // Generate intermediate phases (0 to N-2)
  for (let i = 0; i < count - 1; i++) {
    createPhaseInput(container, i);
  }

  // Add confirmation input (final phase)
  createPhaseInput(container, count - 1, true);
}
```

**Add new helper function:**
```javascript
function createPhaseInput(container, phaseIndex, isConfirm = false) {
  const input = document.createElement('div');
  input.className = 'password-input-wrapper';
  
  input.innerHTML = `
    <input type="password" 
           id="setup-phase-${phaseIndex}" 
           class="input input--mono" 
           placeholder="${isConfirm ? 'Digite novamente a senha final…' : 'Fase ' + phaseIndex + '...'}"
           autocomplete="off"
           spellcheck="false">
    <button type="button" class="btn-password-toggle" data-target="setup-phase-${phaseIndex}">
      <span class="toggle-icon">👁️</span>
    </button>
  `;
  
  container.appendChild(input);
  
  // Add paste prevention for confirmation
  if (isConfirm) {
    const confirmInput = input.querySelector('input');
    confirmInput.addEventListener('paste', (e) => {
      e.preventDefault();
      showToast('Coleção não permitida nesta etapa.', 'warning');
    });
  }
}
```

---

## Phase 2: Add Password Visibility Toggle Logic

### 2.1 Create `togglePasswordVisibility()` function

**Location:** `src/js/ui-events.js`

**Implementation:**
```javascript
export function togglePasswordVisibility(button) {
  const inputId = button.getAttribute('data-target');
  const input = document.getElementById(inputId);
  const icon = button.querySelector('.toggle-icon');
  
  if (input.type === 'password') {
    input.type = 'text';
    icon.textContent = '🔒';
  } else {
    input.type = 'password';
    icon.textContent = '👁️';
  }
}
```

### 2.2 Attach event handler

**Location:** `src/js/ui-events.js` (in `attachEventHandlers` function)
```javascript
// Add this to the event handlers initialization
document.querySelectorAll('.btn-password-toggle').forEach(button => {
  button.addEventListener('click', (e) => togglePasswordVisibility(e.currentTarget));
});
```

---

## Phase 3: Update Validation Logic

### 3.1 Modify `handleSetupSubmit()` function

**Location:** `src/js/ui-core.js`

**Changes needed:**
```javascript
function handleSetupSubmit(e) {
  e.preventDefault();
  // ... existing validation ...
  
  // Get confirmation value from updated input
  const confirmValue = document.getElementById('setup-phase-' + (phases.length - 1)).value.trim();
  
  // Check confirmation matches last phase
  if (phases[phases.length - 1] !== confirmValue) {
    showToast('A senha final e a confirmação não conferem.', 'error');
    return;
  }
  
  // ... rest of the function ...
}
```

---

## Phase 4: Add CSS for Password Input Wrapper

**Location:** `src/css/components.css`
```css
.password-input-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.btn-password-toggle {
  background: transparent;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 4px 8px;
  cursor: pointer;
  transition: all var(--transition-fast);
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-password-toggle:hover {
  border-color: var(--color-accent);
  background: rgba(56, 189, 248, 0.05);
}

.toggle-icon {
  font-size: 1rem;
  user-select: none;
}
```

---

## Phase 5: Verify HTML Structure

**Location:** `src/index.html`
```html
<div id="setup-phases-container" class="phases-container"></div>
```

Ensure this container exists and is properly referenced in `ui-core.js`.

---

## Testing Checklist (unchanged)
- [ ] Create a 7-phase vault (should show 8 inputs: Fases 0-6 + Confirm)
- [ ] Final two inputs use `type="password"`
- [ ] Password toggle works (shows/hides password)
- [ ] Paste is blocked in confirmation field
- [ ] Confirmation validation works correctly
- [ ] Error message appears when passwords don't match
- [ ] Success message appears when passwords match
- [ ] Form submission works end-to-end

---

## Rollback Plan (unchanged)
Revert to previous files with:
1. Original `generatePhaseFields()` in `ui-core.js`
2. Remove password toggle CSS
3. Restore `handleSetupSubmit()` validation logic

---

## Estimated Implementation Time (updated)
- Phase 1: 25 minutes (split across ui-core.js)
- Phase 2: 10 minutes (ui-events.js)
- Phase 3: 5 minutes (ui-core.js)
- Phase 4: 5 minutes (CSS)
- Phase 5: 5 minutes (HTML verification)
- **Total: ~50 minutes**