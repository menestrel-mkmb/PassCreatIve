# Implementation Plan: UX Improvements for Password Setup

## Objective
Enhance the password creation workflow with better input handling, password visibility controls, and improved user experience.

## Current Issues
1. **Step Count Mismatch**: User creates N phases but form generates N input fields instead of N+1 (with confirmation)
2. **No Password Fields**: All inputs use `type="text"` instead of `type="password"` with show/hide toggle
3. **No Paste Restriction**: No protection against pasting in confirmation field

## Files to Modify
- `src/js/ui.js` - Main UI logic (primary changes)
- `src/index.html` - Update setup form structure (if needed)

---

## Phase 1: Update Input Generation Logic

### 1.1 Modify `generatePhaseFields()` function

**Current behavior:**
```javascript
for (let i = 0; i < count; i++) {
  // Generates inputs for phases 0 to N-1
}
```

**Target behavior:**
```javascript
for (let i = 0; i < count; i++) {
  // Generate inputs for phases 0 to N-2 (intermediates)
}

// Add confirmation input (phase N-1 twice)
```

**Changes needed:**
1. Loop to N-2 instead of N
2. Add special handling for final phase (generate password input)
3. Add confirmation input with `type="password"`
4. Add password visibility toggle button

### 1.2 Add HTML structure for password toggle

**Add to the confirmation input:**
```html
<div class="password-input-wrapper">
  <input type="password" ... id="setup-phase-confirm">
  <button type="button" class="btn-password-toggle" data-target="setup-phase-confirm">
    <span class="toggle-icon">👁️</span>
  </button>
</div>
```

### 1.3 Add CSS for password input wrapper

**Add to `src/css/components.css`:**
```css
.password-input-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-password-toggle {
  background: transparent;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 4px 8px;
  cursor: pointer;
  transition: all var(--transition-fast);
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

## Phase 2: Add Password Visibility Toggle Logic

### 2.1 Create `togglePasswordVisibility()` function

**Location:** `src/js/ui.js` (attach to event handlers)

**Implementation:**
```javascript
function togglePasswordVisibility(button) {
  const input = button.getAttribute('data-target');
  const target = document.getElementById(input);
  const icon = button.querySelector('.toggle-icon');
  
  if (target.type === 'password') {
    target.type = 'text';
    icon.textContent = '🔒';
  } else {
    target.type = 'password';
    icon.textContent = '👁️';
  }
}
```

### 2.2 Attach event handler

**In `attachEventHandlers()` function:**
```javascript
document.querySelectorAll('.btn-password-toggle').forEach(button => {
  button.addEventListener('click', (e) => togglePasswordVisibility(e.currentTarget));
});
```

---

## Phase 3: Restrict Paste on Confirmation Field

### 3.1 Add paste prevention in `generatePhaseFields()`

**For confirmation input:**
```javascript
const confirmInput = document.createElement('input');
confirmInput.type = 'password';
confirmInput.id = 'setup-phase-confirm';
confirmInput.placeholder = 'Digite novamente a senha final…';
confirmInput.className = 'input input--mono';
confirmInput.autocomplete = 'off';
confirmInput.spellcheck = 'false';

// Prevent paste
confirmInput.addEventListener('paste', (e) => {
  e.preventDefault();
  showToast('Coleção não permitida nesta etapa.', 'warning');
});
```

---

## Phase 4: Update Validation Logic

### 4.1 Modify `handleSetupSubmit()` function

**Current check:**
```javascript
const lastPhase = phases[phases.length - 1];
if (lastPhase !== confirmValue) {
    showToast('A senha final e a confirmação não conferem.', 'error');
    return;
}
```

**Target check:**
```javascript
const confirmInput = document.getElementById('setup-phase-confirm');
const confirmValue = confirmInput.value.trim();

// Check confirmation matches the last phase (Fase N-1)
const lastPhase = phases[phases.length - 1];
if (lastPhase !== confirmValue) {
    showToast('A senha final e a confirmação não conferem.', 'error');
    return;
}
```

---

## Phase 5: Update HTML Form Structure

### 5.1 Verify and update `src/index.html` setup form

**Ensure setup-phases-container:**
- Has ID correctly set
- Can dynamically inject password input with toggle
- Supports paste prevention

---

## Testing Checklist

- [ ] Create a 7-phase vault (should show 8 inputs: Fases 0-6 + Confirm)
- [ ] Final two inputs use `type="password"`
- [ ] Password toggle works (shows/hides password)
- [ ] Paste is blocked in confirmation field
- [ ] Confirmation validation works correctly
- [ ] Error message appears when passwords don't match
- [ ] Success message appears when passwords match
- [ ] Form submission works end-to-end

---

## Rollback Plan

If issues arise, revert to:
1. Original `generatePhaseFields()` function (before adding confirmation input)
2. Remove password toggle CSS
3. Restore `handleSetupSubmit()` validation logic

---

## Estimated Implementation Time
- Phase 1: 30 minutes
- Phase 2: 15 minutes
- Phase 3: 10 minutes
- Phase 4: 10 minutes
- Phase 5: 5 minutes
- **Total: ~70 minutes**