// === UI MODALS MODULE ===
// Confirm and recommendation modal dialogs.

// ---- Dialog accessibility ----
// Adds dialog semantics, traps Tab inside the modal, closes on Escape and
// restores focus to the element that opened it. Callers get a deactivate
// function and must call it in their cleanup path.
const DIALOG_FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function activateDialog(backdrop, initialFocus, onEscape) {
  const dialog = backdrop.querySelector('.modal');
  if (dialog) {
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const title = dialog.querySelector('.modal__title');
    if (title) {
      if (!title.id) title.id = `${backdrop.id}-title`;
      dialog.setAttribute('aria-labelledby', title.id);
    }
  }

  const previousFocus = document.activeElement;
  const focusables = () =>
    dialog ? Array.from(dialog.querySelectorAll(DIALOG_FOCUSABLE)) : [];

  const onKeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (onEscape) onEscape();
      return;
    }
    if (e.key !== 'Tab') return;

    const items = focusables();
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  backdrop.addEventListener('keydown', onKeydown);
  setTimeout(() => {
    const target = initialFocus || focusables()[0] || dialog;
    if (target && target.focus) target.focus();
  }, 0);

  return () => {
    backdrop.removeEventListener('keydown', onKeydown);
    if (previousFocus && previousFocus.focus) previousFocus.focus();
  };
}

// ---- Confirm Modal ----

// A second concurrent confirm would add a second pair of listeners and resolve
// twice (the old double-click bug). One modal at a time.
let _confirmOpen = false;

function showConfirm(title, body) {
  return new Promise((resolve) => {
    if (_confirmOpen) {
      resolve(false);
      return;
    }
    _confirmOpen = true;

    const backdrop = document.getElementById('modal-confirm');
    document.getElementById('modal-confirm-title').textContent = title;
    document.getElementById('modal-confirm-body').textContent = body;
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = () => {
      deactivate();
      _confirmOpen = false;
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-confirm-cancel').removeEventListener('click', onCancel);
      document.getElementById('modal-confirm-ok').removeEventListener('click', onOk);
    };

    const onCancel = () => { cleanup(); resolve(false); };
    const onOk = () => { cleanup(); resolve(true); };

    document.getElementById('modal-confirm-cancel').addEventListener('click', onCancel);
    document.getElementById('modal-confirm-ok').addEventListener('click', onOk);
    const deactivate = activateDialog(
      backdrop,
      document.getElementById('modal-confirm-cancel'),
      onCancel
    );
  });
}

// ---- Password Prompt Modal (used by the sealed backup import) ----

function showPasswordPrompt(title, body) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('modal-password');
    document.getElementById('modal-password-title').textContent = title || 'Senha do cofre';
    document.getElementById('modal-password-body').textContent = body || 'Digite a senha final para continuar.';
    const input = document.getElementById('modal-password-input');
    input.value = '';
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = (result) => {
      deactivate();
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-password-cancel').removeEventListener('click', onCancel);
      document.getElementById('modal-password-ok').removeEventListener('click', onOk);
      input.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onCancel = () => cleanup(null);
    const onOk = () => cleanup(input.value || null);
    const onKey = (e) => {
      if (e.key === 'Enter') onOk();
    };

    document.getElementById('modal-password-cancel').addEventListener('click', onCancel);
    document.getElementById('modal-password-ok').addEventListener('click', onOk);
    input.addEventListener('keydown', onKey);
    const deactivate = activateDialog(backdrop, input, onCancel);
  });
}

// ---- Destroy Confirmation Modal (retype Fase 0; danger-zone input) ----

function showDestroyConfirmModal(phase0) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('modal-destroy');
    document.getElementById('modal-destroy-phase0').textContent = phase0;
    const input = document.getElementById('modal-destroy-input');
    input.value = '';
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = (result) => {
      deactivate();
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-destroy-cancel').removeEventListener('click', onCancel);
      document.getElementById('modal-destroy-ok').removeEventListener('click', onOk);
      input.removeEventListener('keydown', onKey);
      input.removeEventListener('input', onInput);
      resolve(result);
    };
    const onCancel = () => cleanup(false);
    const onOk = () => {
      if (input.value.trim() !== phase0) {
        input.classList.add('destroy-input--error');
        showToast('Texto não confere. Exclusão cancelada.', 'warning');
        return;
      }
      cleanup(true);
    };
    const onKey = (e) => {
      if (e.key === 'Enter') onOk();
    };
    const onInput = () => input.classList.remove('destroy-input--error');

    document.getElementById('modal-destroy-cancel').addEventListener('click', onCancel);
    document.getElementById('modal-destroy-ok').addEventListener('click', onOk);
    input.addEventListener('keydown', onKey);
    input.addEventListener('input', onInput);
    const deactivate = activateDialog(backdrop, input, onCancel);
  });
}

// ---- Delete Recommend Modal ----

function showDeleteRecommendModal() {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('modal-delete-recommend');
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = () => {
      deactivate();
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-delete-recommend-dismiss').removeEventListener('click', onDismiss);
      document.getElementById('modal-delete-recommend-delete').removeEventListener('click', onDelete);
    };

    const onDismiss = () => { cleanup(); resolve(false); };
    const onDelete = () => { cleanup(); resolve(true); };

    document.getElementById('modal-delete-recommend-dismiss').addEventListener('click', onDismiss);
    document.getElementById('modal-delete-recommend-delete').addEventListener('click', onDelete);
    const deactivate = activateDialog(
      backdrop,
      document.getElementById('modal-delete-recommend-dismiss'),
      onDismiss
    );
  });
}
