const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function modalDocument(extraIds = []) {
  const elements = new Map();
  const listeners = {};

  const makeEl = (id) => {
    const el = {
      id,
      textContent: '',
      innerHTML: '',
      value: '',
      disabled: false,
      hidden: false,
      style: {},
      dataset: {},
      classList: {
        _set: new Set(),
        add(name) { this._set.add(name); },
        remove(name) { this._set.delete(name); },
        contains(name) { return this._set.has(name); },
      },
      setAttribute() {},
      getAttribute() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener(type, fn) {
        listeners[`${id}:${type}`] = fn;
      },
      removeEventListener(type) {
        delete listeners[`${id}:${type}`];
      },
      focus() {},
      closest() { return null; },
    };
    return el;
  };

  for (const id of [
    'modal-error', 'modal-error-title', 'modal-error-body', 'modal-error-details',
    'modal-error-details-summary', 'modal-error-details-text', 'modal-error-close',
    'modal-reset-import', 'modal-reset-import-cancel', 'modal-reset-import-ok',
    'modal-reset-import-name-note',
    'modal-rename', 'modal-rename-input', 'modal-rename-error',
    'modal-rename-cancel', 'modal-rename-ok',
    'attempt-input', 'attempt-feedback', 'btn-attempt',
    ...extraIds,
  ]) {
    elements.set(id, makeEl(id));
  }

  for (const backdropId of ['modal-error', 'modal-reset-import', 'modal-rename']) {
    const backdrop = elements.get(backdropId);
    backdrop.querySelector = (selector) => {
      if (selector !== '.modal') return null;
      return {
        setAttribute() {},
        querySelector(sel) {
          return sel === '.modal__title' ? elements.get(`${backdropId}-title`) : null;
        },
        querySelectorAll() { return []; },
      };
    };
  }

  return {
    document: {
      documentElement: { lang: '' },
      getElementById: (id) => elements.get(id) || null,
      createElement: () => makeEl('created'),
      activeElement: null,
    },
    elements,
    click: (id) => listeners[`${id}:click`]?.(),
    keydown: (id, event) => listeners[`${id}:keydown`]?.(event),
  };
}

test('showErrorModal shows details, closes on button/Escape and does not stack', async () => {
  const { document, elements, click, keydown } = modalDocument();
  const app = createApp(['ui-core.js', 'ui-modals.js'], { document });

  const first = app.sandbox.showErrorModal({
    title: 'Erro',
    message: 'Falhou',
    details: 'TypeError: boom',
  });
  assert.equal(elements.get('modal-error').classList.contains('modal-backdrop--visible'), true);
  assert.equal(elements.get('modal-error-body').textContent, 'Falhou');
  assert.equal(elements.get('modal-error-details').hidden, false);
  assert.equal(elements.get('modal-error-details-text').textContent, 'TypeError: boom');

  // Second call updates the same open modal instead of stacking another.
  const second = app.sandbox.showErrorModal({ title: 'Outro', message: 'Novo', details: '' });
  assert.equal(first, second);
  assert.equal(elements.get('modal-error-body').textContent, 'Novo');
  assert.equal(elements.get('modal-error-details').hidden, true);

  keydown('modal-error', { key: 'Escape', preventDefault() {} });
  await first;

  assert.equal(elements.get('modal-error').classList.contains('modal-backdrop--visible'), false);

  const third = app.sandbox.showErrorModal({ title: 'Erro', message: 'Ok' });
  click('modal-error-close');
  await third;
});

test('reportUnexpectedError uses human context text and hides raw message in details', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['ui-core.js', 'ui-modals.js'], { document });
  const err = new TypeError('Cannot read properties of null');

  const pending = app.sandbox.reportUnexpectedError(err, 'unlockScreen');
  assert.equal(
    elements.get('modal-error-body').textContent,
    'O cofre foi desbloqueado, mas a tela não pôde ser atualizada. Seus dados foram salvos. Recarregue a página.'
  );
  assert.equal(
    elements.get('modal-error-details-text').textContent,
    'TypeError: Cannot read properties of null'
  );
  click('modal-error-close');
  await pending;

  // Already reported errors do not open a second modal.
  await app.sandbox.reportUnexpectedError(err, 'unlockScreen');
  assert.equal(elements.get('modal-error').classList.contains('modal-backdrop--visible'), false);
});

test('boot errors use literal fallback text when the i18n catalog is unavailable', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['ui-core.js', 'ui-modals.js'], {
    document,
    I18N_MESSAGES: {},
    I18N_CONFIG: { defaultLocale: 'pt-BR', locales: [] },
  });

  const pending = app.sandbox.reportUnexpectedError(new Error('fetch failed'), 'startup');
  assert.equal(elements.get('modal-error-body').textContent, 'Não foi possível iniciar. Recarregue a página.');
  assert.equal(elements.get('modal-error-title').textContent, 'Algo deu errado');
  click('modal-error-close');
  await pending;
});

test('showBlockingErrorModal translates known backup errors', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['ui-core.js', 'ui-modals.js'], { document });
  const err = new Error('formato inválido');
  err.code = 'backupInvalidFormat';

  const pending = app.sandbox.showBlockingErrorModal(err);
  assert.equal(elements.get('modal-error-title').textContent, 'Importação bloqueada');
  assert.equal(elements.get('modal-error-body').textContent, 'Formato de backup inválido ou incompatível.');
  click('modal-error-close');
  await pending;
});

test('serializeAction turns an unhandled handler rejection into an error modal', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['ui-core.js', 'ui-modals.js', 'ui-events.js'], { document });
  const action = app.sandbox.serializeAction(async () => {
    throw new Error('boom');
  });

  const pending = action();
  await flush();
  assert.equal(elements.get('modal-error').classList.contains('modal-backdrop--visible'), true);
  assert.match(elements.get('modal-error-details-text').textContent, /boom/);
  click('modal-error-close');
  await pending;
});

test('handleAttempt reports render failures as saved and service failures as not saved', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['ui-core.js', 'ui-modals.js', 'ui-events.js'], { document });
  app.sandbox.showToast = () => {};
  app.sandbox.renderSurrenderArea = () => {};
  app.sandbox.attemptCombined = async () => {
    const err = new Error('hash failed');
    err.code = 'integrityFailed';
    throw err;
  };
  elements.get('attempt-input').value = 'senha';

  const failed = app.sandbox.handleAttempt();
  await flush();
  assert.match(elements.get('modal-error-body').textContent, /Nada foi salvo ou alterado/);
  click('modal-error-close');
  await failed;

  app.sandbox.attemptCombined = async () => ({
    success: true,
    advanced: false,
    currentStep: 0,
    vault: {},
  });
  app.sandbox.renderApp = () => { throw new Error('render exploded'); };
  elements.get('attempt-input').value = 'senha';
  await app.sandbox.handleAttempt();
  assert.match(elements.get('modal-error-body').textContent, /dados foram salvos/i);
  click('modal-error-close');
});

test('performImport maps a non-JSON file to the format hard block', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['storage.js', 'services.js', 'ui-core.js', 'ui-events.js'], { document });
  app.sandbox.showBlockingErrorModal = async () => {
    const err = new Error('format');
    err.code = 'backupInvalidFormat';
    app.sandbox.__blocked = err.code;
  };

  await app.sandbox.performImport({ text: async () => 'not json' });
  assert.equal(app.sandbox.__blocked, 'backupInvalidFormat');
});

test('performImport offers reset once, cancels cleanly and confirms with allowReset', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['storage.js', 'services.js', 'ui-core.js', 'ui-events.js'], { document });
  app.sandbox.showLoading = () => {};
  app.sandbox.hideLoading = () => {};
  app.sandbox.showToast = () => {};
  app.sandbox.renderApp = () => {};
  app.sandbox.showPasswordPrompt = async () => 'pw';

  const calls = [];
  app.sandbox.importBackup = async (value, dataKey, password, options = {}) => {
    calls.push({ value, dataKey, password, options });
    if (!options.allowReset) {
      const err = new Error('reset required');
      err.code = 'backupResetRequired';
      err.issues = { dates: ['createdAt'], progress: [], history: [] };
      err.autoName = false;
      throw err;
    }
    return { id: 'aaaaaaaaaaaaaaaa', meta: { name: 'Cofre' }, reset: true };
  };
  app.sandbox.showResetImportModal = async () => false;
  const file = { text: async () => JSON.stringify({ aaaaaaaaaaaaaaaa: 'bundle' }) };

  await app.sandbox.performImport(file);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.allowReset, undefined);
  assert.equal(app.store.size, 0);

  app.sandbox.showResetImportModal = async () => true;
  await app.sandbox.performImport(file);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].options.allowReset, true);
  assert.equal(app.run('vaultStatus.get("aaaaaaaaaaaaaaaa")'), 'ok');
});

test('showResetImportModal resolves false on cancel and true on confirm', async () => {
  const { document, elements, click, keydown } = modalDocument();
  const app = createApp(['ui-modals.js'], { document });
  elements.get('modal-reset-import-name-note').hidden = false;

  const cancel = app.sandbox.showResetImportModal({ showNameNote: false });
  assert.equal(elements.get('modal-reset-import-name-note').hidden, true);
  keydown('modal-reset-import', { key: 'Escape', preventDefault() {} });
  assert.equal(await cancel, false);

  const confirm = app.sandbox.showResetImportModal({ showNameNote: true });
  assert.equal(elements.get('modal-reset-import-name-note').hidden, false);
  click('modal-reset-import-ok');
  assert.equal(await confirm, true);
});

test('showRenameModal keeps open on known domain errors and resolves on success', async () => {
  const { document, elements, click } = modalDocument();
  const app = createApp(['ui-core.js', 'ui-modals.js'], { document });
  let calls = 0;
  const onSubmit = async (name) => {
    calls++;
    if (!name.trim()) {
      const err = new Error('empty');
      err.code = 'nameEmpty';
      throw err;
    }
    return { name: name.trim() };
  };

  const pending = app.sandbox.showRenameModal('Atual', onSubmit);
  elements.get('modal-rename-input').value = '   ';
  click('modal-rename-ok');
  await flush();

  assert.equal(calls, 1);
  assert.equal(elements.get('modal-rename-error').hidden, false);
  assert.match(elements.get('modal-rename-error').textContent, /Digite um nome/);
  assert.equal(elements.get('modal-rename').classList.contains('modal-backdrop--visible'), true);

  elements.get('modal-rename-input').value = 'Novo nome';
  click('modal-rename-ok');
  const result = await pending;
  assert.equal(result.name, 'Novo nome');
  assert.equal(elements.get('modal-rename').classList.contains('modal-backdrop--visible'), false);
});
