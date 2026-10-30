// === UI MODALS MODULE ===
// Confirm and recommendation modal dialogs.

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
      _confirmOpen = false;
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-confirm-cancel').removeEventListener('click', onCancel);
      document.getElementById('modal-confirm-ok').removeEventListener('click', onOk);
    };

    const onCancel = () => { cleanup(); resolve(false); };
    const onOk = () => { cleanup(); resolve(true); };

    document.getElementById('modal-confirm-cancel').addEventListener('click', onCancel);
    document.getElementById('modal-confirm-ok').addEventListener('click', onOk);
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
    setTimeout(() => input.focus(), 60);

    const cleanup = (result) => {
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
      else if (e.key === 'Escape') onCancel();
    };

    document.getElementById('modal-password-cancel').addEventListener('click', onCancel);
    document.getElementById('modal-password-ok').addEventListener('click', onOk);
    input.addEventListener('keydown', onKey);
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
    setTimeout(() => input.focus(), 60);

    const cleanup = (result) => {
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-destroy-cancel').removeEventListener('click', onCancel);
      document.getElementById('modal-destroy-ok').removeEventListener('click', onOk);
      input.removeEventListener('keydown', onKey);
      input.removeEventListener('paste', onPaste);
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
      else if (e.key === 'Escape') onCancel();
    };
    const onPaste = (e) => {
      e.preventDefault();
      showToast('Colar não é permitido neste campo — digite a Fase 0 novamente.', 'warning');
    };
    const onInput = () => input.classList.remove('destroy-input--error');

    document.getElementById('modal-destroy-cancel').addEventListener('click', onCancel);
    document.getElementById('modal-destroy-ok').addEventListener('click', onOk);
    input.addEventListener('keydown', onKey);
    input.addEventListener('paste', onPaste);
    input.addEventListener('input', onInput);
  });
}

// ---- Delete Recommend Modal ----

function showDeleteRecommendModal() {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('modal-delete-recommend');
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = () => {
      backdrop.classList.remove('modal-backdrop--visible');
      document.getElementById('modal-delete-recommend-dismiss').removeEventListener('click', onDismiss);
      document.getElementById('modal-delete-recommend-delete').removeEventListener('click', onDelete);
    };

    const onDismiss = () => { cleanup(); resolve(false); };
    const onDelete = () => { cleanup(); resolve(true); };

    document.getElementById('modal-delete-recommend-dismiss').addEventListener('click', onDismiss);
    document.getElementById('modal-delete-recommend-delete').addEventListener('click', onDelete);
  });
}
