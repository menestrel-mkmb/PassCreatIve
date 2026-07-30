// === UI MODALS MODULE ===
// Confirm and recommendation modal dialogs.

// ---- Confirm Modal ----

function showConfirm(title, body) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('modal-confirm');
    document.getElementById('modal-confirm-title').textContent = title;
    document.getElementById('modal-confirm-body').textContent = body;
    backdrop.classList.add('modal-backdrop--visible');

    const cleanup = () => {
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
