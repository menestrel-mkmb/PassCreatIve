const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

function historyDocument() {
  const tbody = { innerHTML: '' };
  const elements = new Map([['history-tbody', tbody]]);
  return {
    tbody,
    document: {
      getElementById: (id) => elements.get(id) || null,
      createElement: () => {
        let text = '';
        return {
          set textContent(value) {
            text = String(value);
          },
          get innerHTML() {
            return text
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
              .replace(/'/g, '&#39;');
          },
        };
      },
    },
  };
}

test('history details from the vault are escaped', () => {
  const { document, tbody } = historyDocument();
  const app = createApp(['ui-core.js', 'ui-render.js'], { document });

  app.run('sessionUnlocked = true');
  app.run(
    `sessionVault = ${JSON.stringify({
      stepLog: [
        {
          date: '2026-01-01',
          mode: 'unlock',
          success: true,
          newStep: '<img src=x onerror=alert(1)>',
        },
      ],
    })}`
  );

  app.sandbox.renderHistory();

  assert.equal(tbody.innerHTML.includes('<img'), false);
  assert.equal(tbody.innerHTML.includes('&lt;img'), true);
});

test('handleRelock saves before rendering and keeps the normal pool', async () => {
  const app = createApp(['storage.js', 'services.js', 'ui-core.js', 'ui-events.js']);
  const meta = { maxUnlockedPhase: 3, totalPhases: 5 };
  app.run("activeVaultId = 'v1'");

  let saved = false;
  let rendered = false;
  app.sandbox.loadMeta = () => meta;
  app.sandbox.saveMeta = async (value) => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    saved = value.maxUnlockedPhase === 0;
  };
  app.sandbox.renderApp = () => {
    rendered = true;
    assert.equal(saved, true, 'render ran before the re-lock save completed');
  };
  app.sandbox.showToast = () => {};
  app.run('sessionUnlocked = true; sessionPassword = "pw"; sessionVault = {}');

  await app.sandbox.handleRelock();

  assert.equal(meta.maxUnlockedPhase, 0);
  assert.equal(saved, true);
  assert.equal(rendered, true);
  assert.equal(app.run('sessionUnlocked'), false);
  assert.equal(app.run('sessionPassword'), null);
  assert.equal(app.run('sessionVault'), null);
});

test('openVault verifies integrity, starts locked and shows the dashboard', async () => {
  const app = createApp(['storage.js', 'services.js', 'ui-core.js', 'ui-events.js']);
  const id = 'aaaaaaaaaaaaaaaa';
  app.store.set(`app:v:${id}:meta`, '{}');

  let rendered = false;
  app.sandbox.verifyVaultIntegrity = async () => true;
  app.sandbox.loadMeta = () => ({ name: 'Trabalho', maxUnlockedPhase: 0 });
  app.sandbox.showLoading = () => {};
  app.sandbox.hideLoading = () => {};
  app.sandbox.showToast = () => {};
  app.sandbox.renderApp = () => {
    rendered = true;
  };
  app.run('sessionUnlocked = true; sessionPassword = "pw"; sessionVault = {}');

  await app.sandbox.openVault(id);

  assert.equal(app.run('activeVaultId'), id);
  assert.equal(app.run('currentScreen'), 'dashboard');
  assert.equal(app.run('sessionUnlocked'), false);
  assert.equal(app.run('sessionPassword'), null);
  assert.equal(app.run('sessionVault'), null);
  assert.equal(app.run('getRemainingAttempts().remaining'), 10);
  assert.equal(rendered, true);
});

test('openVault refuses a vault that fails the integrity check', async () => {
  const app = createApp(['storage.js', 'services.js', 'ui-core.js', 'ui-events.js']);
  const id = 'aaaaaaaaaaaaaaaa';
  app.store.set(`app:v:${id}:meta`, '{}');

  let rendered = false;
  app.sandbox.verifyVaultIntegrity = async () => false;
  app.sandbox.showLoading = () => {};
  app.sandbox.hideLoading = () => {};
  app.sandbox.showToast = () => {};
  app.sandbox.renderApp = () => {
    rendered = true;
  };

  await app.sandbox.openVault(id);

  assert.equal(app.run('activeVaultId'), null);
  assert.equal(app.run('currentScreen'), 'list');
  assert.equal(app.run('vaultStatus.get("aaaaaaaaaaaaaaaa")'), 'tampered');
  assert.equal(rendered, true);
});

function escapeDocument(elements) {
  return {
    getElementById: (id) => elements.get(id) || null,
    createElement: () => {
      let text = '';
      return {
        set textContent(value) {
          text = String(value);
        },
        get innerHTML() {
          return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        },
      };
    },
  };
}

test('vault list escapes names and marks corrupt vaults', () => {
  const container = { innerHTML: '' };
  const document = escapeDocument(new Map([['vault-list', container]]));
  const app = createApp(
    ['storage.js', 'crypto.js', 'schedule.js', 'ui-core.js', 'ui-render.js'],
    { document }
  );

  app.store.set(
    'app:v:aaaaaaaaaaaaaaaa:meta',
    JSON.stringify({
      name: '<img src=x onerror=alert(1)>',
      createdAt: '2026-01-01',
      currentStep: 2,
    })
  );
  app.store.set('app:v:bbbbbbbbbbbbbbbb:salt', 'orphan');
  app.run("vaultStatus.set('aaaaaaaaaaaaaaaa', true); vaultStatus.set('bbbbbbbbbbbbbbbb', false)");

  app.sandbox.renderVaultList();

  assert.equal(container.innerHTML.includes('<img'), false);
  assert.equal(container.innerHTML.includes('&lt;img'), true);
  assert.match(container.innerHTML, /Integridade comprometida/);
  assert.match(container.innerHTML, /data-vault-id="aaaaaaaaaaaaaaaa"/);
  assert.match(container.innerHTML, /data-action="open"/);
  // The corrupt vault has no Open action, only Delete.
  assert.equal(
    /data-vault-id="bbbbbbbbbbbbbbbb"[\s\S]*?data-action="open"/.test(container.innerHTML),
    false
  );
});

test('vault list shows the empty state when there is no vault', () => {
  const container = { innerHTML: '' };
  const document = escapeDocument(new Map([['vault-list', container]]));
  const app = createApp(
    ['storage.js', 'crypto.js', 'schedule.js', 'ui-core.js', 'ui-render.js'],
    { document }
  );

  app.sandbox.renderVaultList();

  assert.match(container.innerHTML, /Nenhum cofre ainda/);
  assert.match(container.innerHTML, /data-action="new"/);
});

test('serializeAction ignores a second action while the first is running', async () => {
  const app = createApp(['ui-events.js']);
  let calls = 0;
  const action = app.sandbox.serializeAction(async () => {
    calls++;
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  await Promise.all([action(), action()]);

  assert.equal(calls, 1);
});

function modalDocument() {
  const elements = {};
  const listeners = {};

  const modalStub = (backdropId) => ({
    setAttribute() {},
    querySelector: (selector) =>
      selector === '.modal__title' ? elements[`${backdropId}-title`] || null : null,
    querySelectorAll: () => [],
  });

  for (const id of [
    'modal-confirm',
    'modal-confirm-title',
    'modal-confirm-body',
    'modal-confirm-cancel',
    'modal-confirm-ok',
  ]) {
    elements[id] = {
      id,
      classList: { add() {}, remove() {} },
      textContent: '',
      querySelector: (selector) => (selector === '.modal' ? modalStub(id) : null),
      addEventListener: (type, fn) => {
        listeners[`${id}:${type}`] = fn;
      },
      removeEventListener: (type) => {
        delete listeners[`${id}:${type}`];
      },
    };
  }
  return {
    document: {
      getElementById: (id) => elements[id] || null,
      activeElement: null,
    },
    click: (id) => listeners[`${id}:click`]?.(),
    keydown: (id, event) => listeners[`${id}:keydown`]?.(event),
  };
}

test('showConfirm ignores a second concurrent call', async () => {
  const { document, click } = modalDocument();
  const app = createApp(['ui-modals.js'], { document });

  const first = app.sandbox.showConfirm('first', 'body');
  const second = await app.sandbox.showConfirm('second', 'body');

  assert.equal(second, false);

  click('modal-confirm-ok');
  assert.equal(await first, true);

  // The guard is released: a new confirm can open.
  const third = app.sandbox.showConfirm('third', 'body');
  click('modal-confirm-cancel');
  assert.equal(await third, false);
});

test('showConfirm closes on Escape through the dialog helper', async () => {
  const { document, keydown } = modalDocument();
  const app = createApp(['ui-modals.js'], { document });

  const pending = app.sandbox.showConfirm('escape', 'body');
  keydown('modal-confirm', { key: 'Escape', preventDefault() {} });

  assert.equal(await pending, false);
});

test('vault list shows distinct badges and hides rename for tampered/error vaults', () => {
  const container = { innerHTML: '' };
  const document = escapeDocument(new Map([['vault-list', container]]));
  const app = createApp(
    ['storage.js', 'crypto.js', 'schedule.js', 'ui-core.js', 'ui-render.js'],
    { document }
  );

  for (const id of ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc']) {
    app.store.set(
      `app:v:${id}:meta`,
      JSON.stringify({ name: `Cofre ${id[0]}`, createdAt: '2026-01-01', currentStep: 1 })
    );
  }
  app.run(
    "vaultStatus.set('aaaaaaaaaaaaaaaa', 'ok');" +
    "vaultStatus.set('bbbbbbbbbbbbbbbb', 'error');" +
    "vaultStatus.set('cccccccccccccccc', 'tampered');"
  );

  app.sandbox.renderVaultList();

  const okCard = container.innerHTML.match(/data-vault-id="aaaaaaaaaaaaaaaa"[\s\S]*?<\/article>/)[0];
  const errorCard = container.innerHTML.match(/data-vault-id="bbbbbbbbbbbbbbbb"[\s\S]*?<\/article>/)[0];
  const tamperedCard = container.innerHTML.match(/data-vault-id="cccccccccccccccc"[\s\S]*?<\/article>/)[0];
  assert.match(okCard, /data-action="open"/);
  assert.match(okCard, /data-action="rename"/);
  assert.match(errorCard, /Não foi possível verificar/);
  assert.match(errorCard, /data-action="open"/);
  assert.doesNotMatch(errorCard, /data-action="rename"/);
  assert.match(tamperedCard, /Integridade comprometida/);
  assert.doesNotMatch(tamperedCard, /data-action="open"/);
  assert.doesNotMatch(tamperedCard, /data-action="rename"/);
});

test('formatDate returns a dash for invalid dates instead of Invalid Date', () => {
  const app = createApp(['ui-core.js']);
  assert.equal(app.sandbox.formatDate('garbage'), '—');
  assert.equal(app.sandbox.formatDate('2026-99-99'), '—');
  assert.equal(app.sandbox.formatDate(''), '—');
  assert.match(app.sandbox.formatDate('2026-10-01'), /2026/);
});
