const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, I18N_CATALOG } = require('./helpers');

function flattenKeys(value, prefix = '', out = []) {
  if (typeof value === 'string') {
    out.push(prefix);
    assert.notEqual(value.trim(), '', `empty message at ${prefix}`);
    return out;
  }
  assert.ok(value && typeof value === 'object', `invalid value at ${prefix}`);
  for (const [key, child] of Object.entries(value)) {
    flattenKeys(child, prefix ? `${prefix}.${key}` : key, out);
  }
  return out;
}

function cloneMessages() {
  return JSON.parse(JSON.stringify(I18N_CATALOG.messages));
}

function createI18nDom() {
  const documentElement = { lang: '' };
  const control = { hidden: true };
  const elements = new Map([['language-switch', control]]);
  const inputs = {};
  for (const value of ['system', 'pt-BR', 'en-US']) {
    const input = {
      id: `locale-${value}`,
      checked: false,
      handlers: {},
      addEventListener(type, fn) { this.handlers[type] = fn; },
    };
    inputs[value] = input;
    elements.set(input.id, input);
  }
  const textNode = {
    key: 'a11y.skipToContent',
    textContent: '',
    getAttribute(name) { return name === 'data-i18n' ? this.key : null; },
  };
  const attrNode = {
    attrs: { 'data-i18n-attr': 'content:meta.description;title:a11y.language' },
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name] ?? null; },
  };
  return {
    documentElement,
    control,
    inputs,
    textNode,
    attrNode,
    document: {
      documentElement,
      getElementById(id) { return elements.get(id) || null; },
      querySelectorAll(selector) {
        if (selector === '[data-i18n]') return [textNode];
        if (selector === '[data-i18n-attr]') return [attrNode];
        return [];
      },
    },
  };
}

test('locale catalogs have identical keys and non-empty messages', () => {
  const locales = I18N_CATALOG.config.locales;
  assert.deepEqual(locales, ['pt-BR', 'en-US']);
  const ptKeys = flattenKeys(I18N_CATALOG.messages['pt-BR']).sort();
  const enKeys = flattenKeys(I18N_CATALOG.messages['en-US']).sort();
  assert.deepEqual(enKeys, ptKeys);
  assert.ok(Object.keys(I18N_CATALOG.messages).sort().join() === locales.slice().sort().join());
  assert.ok(locales.includes(I18N_CATALOG.config.defaultLocale));
});

test('every static data-i18n key in index.html exists in both locales', () => {
  const html = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'index.html'),
    'utf8'
  );
  const keys = new Set();
  for (const match of html.matchAll(/data-i18n="([^"]+)"/g)) keys.add(match[1]);
  for (const match of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
    for (const part of match[1].split(';')) {
      const sep = part.indexOf(':');
      if (sep > 0) keys.add(part.slice(sep + 1).trim());
    }
  }
  assert.ok(keys.size > 50, 'expected the static DOM to be annotated with i18n keys');
  const ptKeys = new Set(flattenKeys(I18N_CATALOG.messages['pt-BR']));
  const enKeys = new Set(flattenKeys(I18N_CATALOG.messages['en-US']));
  for (const key of keys) {
    assert.ok(ptKeys.has(key), `missing pt-BR key: ${key}`);
    assert.ok(enKeys.has(key), `missing en-US key: ${key}`);
  }
  assert.match(html, /<html lang="pt-BR">/);
  assert.match(html, /data-i18n-attr="content:meta\.description"/);
});

test('vault list and dates follow the resolved locale', async () => {
  const container = { innerHTML: '' };
  const document = {
    documentElement: { lang: '' },
    getElementById(id) {
      return id === 'vault-list' ? container : null;
    },
    createElement() {
      let text = '';
      return {
        set textContent(value) { text = String(value); },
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
  const app = createApp(
    ['storage.js', 'crypto.js', 'schedule.js', 'ui-core.js', 'ui-render.js'],
    { document, location: { search: '?lang=en-US' } }
  );

  await app.sandbox.initI18n();
  app.sandbox.renderVaultList();
  assert.match(container.innerHTML, /No vaults yet/);
  assert.match(container.innerHTML, /Create my first vault/);

  app.store.set(
    'app:v:aaaaaaaaaaaaaaaa:meta',
    JSON.stringify({
      name: 'Work',
      createdAt: '2026-01-01',
      currentStep: 2,
    })
  );
  app.run("vaultStatus.set('aaaaaaaaaaaaaaaa', true)");
  app.sandbox.renderVaultList();
  assert.match(container.innerHTML, /Step 2 of 7/);
  assert.match(container.innerHTML, /Created on 1\/1\/2026/);
  assert.match(container.innerHTML, /data-action="open">Open</);
  assert.match(container.innerHTML, /data-action="delete">Delete</);
  assert.equal(app.sandbox.formatPercent(0.8), '80%');
});

test('resolveLocale follows URL > stored > browser > default with coded fallbacks', () => {
  const app = createApp(['i18n.js']);
  const resolve = (options) => app.sandbox.resolveLocale({
    locales: ['pt-BR', 'en-US'],
    defaultLocale: 'pt-BR',
    pref: 'system',
    browserLanguage: 'pt-BR',
    search: '',
    ...options,
  });

  assert.equal(resolve({ search: '?lang=EN-us', pref: 'pt-BR' }), 'en-US');
  assert.equal(resolve({ search: '?foo=1&lang=en-US&x=2', pref: 'pt-BR' }), 'en-US');
  assert.equal(
    resolve({ search: '?lang=fr-FR', pref: 'en-US', browserLanguage: 'pt-BR' }),
    'pt-BR',
    'invalid URL falls straight to defaultLocale, ignoring stored/browser'
  );
  assert.equal(resolve({ pref: 'pt-BR', browserLanguage: 'en-US' }), 'pt-BR');
  assert.equal(resolve({ pref: 'en-US', browserLanguage: 'pt-BR' }), 'en-US');
  assert.equal(resolve({ pref: 'system', browserLanguage: 'pt-BR' }), 'pt-BR');
  assert.equal(resolve({ pref: 'system', browserLanguage: 'pt-PT' }), 'pt-BR');
  assert.equal(resolve({ pref: 'system', browserLanguage: 'en-GB' }), 'en-US');
  assert.equal(resolve({ pref: 'system', browserLanguage: 'fr-FR' }), 'pt-BR');
  assert.equal(
    resolve({ pref: 'bogus', browserLanguage: 'en-US' }),
    'en-US',
    'invalid stored preference behaves like system'
  );
  assert.equal(
    resolve({
      pref: 'system',
      browserLanguage: 'fr-FR',
      defaultLocale: 'en-US',
    }),
    'en-US',
    'flipping defaultLocale controls the unsupported-language fallback'
  );

  app.store.set('app:locale', 'en-US');
  assert.equal(
    app.sandbox.resolveLocale({
      search: '',
      browserLanguage: 'pt-BR',
      locales: ['pt-BR', 'en-US'],
      defaultLocale: 'pt-BR',
    }),
    'en-US',
    'stored preference is read when options.pref is omitted'
  );
});

test('t interpolates placeholders, pluralizes and selects gender variants', () => {
  const app = createApp(['i18n.js']);

  assert.equal(
    app.sandbox.t('progress.nextAdvance', { count: 1, days: 1, date: '01/01/2026' }),
    'Próximo avanço disponível em: 01/01/2026 (1 dia após o último avanço)'
  );
  assert.match(
    app.sandbox.t('progress.nextAdvance', { count: 3, days: 3, date: '03/01/2026' }),
    /\(3 dias após o último avanço\)/
  );
  assert.equal(
    app.sandbox.t('toasts.importSuccess', { name: 'Trabalho' }),
    'Cofre "Trabalho" importado com sucesso!'
  );
  assert.equal(app.sandbox.t('missing.key.here'), 'missing.key.here');
  assert.equal(
    app.sandbox.selectMessageVariant({ male: 'Ele', female: 'Ela' }, { gender: 'female' }, 'pt-BR'),
    'Ela'
  );
  assert.equal(
    app.sandbox.selectMessageVariant({ one: '1 item', other: '{count} itens' }, { count: 1 }, 'pt-BR'),
    '1 item'
  );
  assert.equal(
    app.sandbox.selectMessageVariant({ one: '1 item', other: '{count} itens' }, { count: 2 }, 'pt-BR'),
    '{count} itens'
  );
});

test('translateError uses code + params and falls back to the raw message', () => {
  const app = createApp(['i18n.js']);

  assert.equal(
    app.sandbox.translateError({
      code: 'nameTooLong',
      params: { max: 60 },
      message: 'raw',
    }),
    'O nome do cofre deve ter no máximo 60 caracteres.'
  );
  assert.equal(
    app.sandbox.translateError({ code: 'notCoded', message: 'raw message' }),
    'raw message'
  );
  assert.equal(app.sandbox.translateError({ message: 'plain' }), 'plain');
});

test('missing keys fall back from the requested locale to defaultLocale', async () => {
  const messages = cloneMessages();
  delete messages['en-US'].common.vault;
  const app = createApp(['i18n.js'], {
    I18N_MESSAGES: messages,
    location: { search: '?lang=en-US' },
  });

  await app.sandbox.initI18n();

  assert.equal(app.sandbox.getCurrentLocale(), 'en-US');
  assert.equal(app.sandbox.t('dashboard.send'), 'Send');
  assert.equal(app.sandbox.t('common.vault'), 'Cofre');
});

test('initI18n resolves at boot, applies static DOM and live switch persists without reload', async () => {
  const dom = createI18nDom();
  const app = createApp(['i18n.js'], {
    document: dom.document,
    navigator: { language: 'pt-BR' },
    location: { search: '' },
  });
  let renders = 0;
  app.sandbox.renderApp = () => { renders++; };

  await app.sandbox.initI18n();

  assert.equal(app.sandbox.getCurrentLocale(), 'pt-BR');
  assert.equal(dom.documentElement.lang, 'pt-BR');
  assert.equal(dom.control.hidden, false);
  assert.equal(dom.inputs.system.checked, true);
  assert.equal(dom.textNode.textContent, 'Pular para o conteúdo');
  assert.equal(dom.attrNode.attrs.content, I18N_CATALOG.messages['pt-BR'].meta.description);
  assert.equal(dom.attrNode.attrs.title, 'Idioma');

  dom.inputs['en-US'].checked = true;
  dom.inputs['en-US'].handlers.change();

  assert.equal(app.sandbox.getCurrentLocale(), 'en-US');
  assert.equal(app.store.get('app:locale'), 'en-US');
  assert.equal(dom.documentElement.lang, 'en-US');
  assert.equal(dom.inputs['en-US'].checked, true);
  assert.equal(dom.textNode.textContent, 'Skip to content');
  assert.equal(dom.attrNode.attrs.content, I18N_CATALOG.messages['en-US'].meta.description);
  assert.equal(renders, 1, 'live switch re-renders the active screen');

  dom.inputs.system.checked = true;
  dom.inputs.system.handlers.change();
  assert.equal(app.store.get('app:locale'), 'system');
  assert.equal(app.sandbox.getCurrentLocale(), 'pt-BR');
  assert.equal(renders, 2);
});

test('initI18n gives ?lang= precedence over the stored preference and keeps it unpersisted', async () => {
  const dom = createI18nDom();
  const app = createApp(['i18n.js'], {
    document: dom.document,
    navigator: { language: 'pt-BR' },
    location: { search: '?lang=EN-us' },
  });
  app.store.set('app:locale', 'pt-BR');

  await app.sandbox.initI18n();

  assert.equal(app.sandbox.getCurrentLocale(), 'en-US');
  assert.equal(dom.documentElement.lang, 'en-US');
  assert.equal(app.store.get('app:locale'), 'pt-BR', 'URL override is not persisted');
});

test('domain errors expose codes translated by translateError and default names follow locale', async () => {
  const app = createApp(
    ['storage.js', 'crypto.js', 'similarity.js', 'schedule.js', 'services.js', 'services-unlock.js'],
    { location: { search: '?lang=en-US' } }
  );

  await app.sandbox.initI18n();
  assert.equal(app.sandbox.getCurrentLocale(), 'en-US');

  let nameErr;
  try {
    app.sandbox.normalizeVaultName('x'.repeat(61));
  } catch (err) {
    nameErr = err;
  }
  assert.equal(nameErr.code, 'nameTooLong');
  assert.equal(
    app.sandbox.translateError(nameErr),
    'Vault name must be at most 60 characters.'
  );

  assert.throws(
    () => app.sandbox.savePhasesObfRaw('x', null),
    (err) => {
      assert.equal(err.code, 'noActiveVault');
      assert.equal(app.sandbox.translateError(err), 'No active vault.');
      return true;
    }
  );

  let backupErr;
  try {
    app.sandbox.validateImportedData(null, null, []);
  } catch (err) {
    backupErr = err;
  }
  assert.equal(backupErr.code, 'backupMetadataInvalid');
  assert.equal(app.sandbox.translateError(backupErr), 'Backup has no valid metadata.');

  app.sandbox.encryptVaultAsync = async () => 'ct';
  let persistedMeta = null;
  app.sandbox.persistVault = async (meta) => { persistedMeta = meta; };
  await app.sandbox.createVault(
    ['história', 'MS1', 'MinhaSenha12X', 'MinhaSenha123'],
    ''
  );
  assert.equal(persistedMeta.name, 'Vault 1');
});

test('blocked localStorage keeps the resolver working from the browser language', async () => {
  const dom = createI18nDom();
  const throwingStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  const app = createApp(['i18n.js'], {
    document: dom.document,
    navigator: { language: 'en-US' },
    location: { search: '' },
    localStorage: throwingStorage,
  });

  await app.sandbox.initI18n();
  assert.equal(app.sandbox.getCurrentLocale(), 'en-US');

  dom.inputs['pt-BR'].checked = true;
  assert.doesNotThrow(() => dom.inputs['pt-BR'].handlers.change());
  assert.equal(app.sandbox.getCurrentLocale(), 'pt-BR');
});
