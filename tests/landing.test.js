const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { buildLanding, validateExample, readLandingCatalog } = require('../scripts/build-landing');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const LANDING_HTML = read('src/landing/index.html');
const LANDING_CSS = read('src/landing/landing.css');
const LANDING_JS = read('src/landing/landing.js');
const I18N_DIR = path.join(ROOT, 'src', 'landing', 'i18n');

function flatten(value, prefix = '', out = {}) {
  if (Array.isArray(value)) {
    value.forEach((child, index) => flatten(child, `${prefix}.${index}`, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
    return out;
  }
  out[prefix] = value;
  return out;
}

function getPath(value, keyPath) {
  return keyPath.split('.').reduce((cur, part) => (cur == null ? undefined : cur[part]), value);
}

const { config, messages } = readLandingCatalog();

test('landing catalogs share keys, keep non-empty copy and fall back to en-US', () => {
  assert.deepEqual(config.locales, ['pt-BR', 'en-US']);
  assert.equal(config.defaultLocale, 'en-US');

  const pt = flatten(messages['pt-BR']);
  const en = flatten(messages['en-US']);
  assert.deepEqual(Object.keys(en).sort(), Object.keys(pt).sort());
  for (const [key, value] of Object.entries(pt)) {
    assert.equal(typeof value, typeof en[key], `type mismatch at ${key}`);
  }
  for (const [locale, catalog] of Object.entries(messages)) {
    for (const [key, value] of Object.entries(flatten(catalog))) {
      if (typeof value === 'string') {
        assert.notEqual(value.trim(), '', `${locale}: empty message at ${key}`);
      }
    }
    assert.equal(catalog.tutorial.example.phases.length, 7, `${locale}: example phases`);
    assert.equal(catalog.problem.attempts.length, 4, `${locale}: problem attempts`);
    assert.equal(catalog.learning.schedule.length, 7, `${locale}: schedule`);
    assert.equal(catalog.faq.items.length, 7, `${locale}: faq`);
    assert.deepEqual(
      catalog.tutorial.prints.map((print) => [print.width, print.height]),
      [[760, 900], [760, 1079], [760, 1420]],
      `${locale}: print dimensions`
    );
  }

  // Real i18n engine + landing catalog: stored > system > en-US fallback.
  const context = {
    I18N_CONFIG: config,
    I18N_MESSAGES: messages,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(read('src/js/namespace.js'), context, { filename: 'namespace.js' });
  vm.runInContext(read('src/js/i18n.js'), context, { filename: 'i18n.js' });
  assert.equal(
    vm.runInContext("resolveLocale({ pref: 'system', browserLanguage: 'fr-FR', search: '' })", context),
    'en-US'
  );
  assert.equal(
    vm.runInContext("resolveLocale({ pref: 'system', browserLanguage: 'pt-BR', search: '' })", context),
    'pt-BR'
  );
  assert.equal(
    vm.runInContext("resolveLocale({ pref: 'pt-BR', browserLanguage: 'en-US', search: '' })", context),
    'pt-BR'
  );
  assert.equal(
    vm.runInContext("resolveLocale({ pref: 'system', browserLanguage: 'en-US', search: '?lang=pt-BR' })", context),
    'pt-BR'
  );
});

test('tutorial examples satisfy the app vault creation rules in both locales', () => {
  for (const locale of config.locales) {
    const example = messages[locale].tutorial.example;
    assert.doesNotThrow(() => validateExample(example, locale));

    const containsFinal = {
      ...example,
      phases: example.phases.map((phase, index) => (index === 0 ? example.phases[6] : phase)),
    };
    assert.throws(() => validateExample(containsFinal, locale), /contém a senha final/);

    const tooDifferent = {
      ...example,
      phases: example.phases.map((phase, index) => (index === 5 ? 'resumo curto' : phase)),
    };
    assert.throws(() => validateExample(tooDifferent, locale), /75%/);

    assert.throws(
      () => validateExample({ ...example, phases: example.phases.slice(0, 3) }, locale),
      /entre 3 e 10 fases/
    );
    assert.throws(
      () => validateExample({ ...example, punchline: '  ' }, locale),
      /punchline/
    );
  }
});

test('landing markup keys exist in both locales and keep the agreed CTAs/selectors', () => {
  const staticKeys = new Set();
  for (const match of LANDING_HTML.matchAll(/data-i18n="([^"]+)"/g)) staticKeys.add(match[1]);
  for (const match of LANDING_HTML.matchAll(/data-i18n-attr="([^"]+)"/g)) {
    for (const part of match[1].split(';')) {
      const sep = part.indexOf(':');
      if (sep > 0) staticKeys.add(part.slice(sep + 1).trim());
    }
  }
  for (const key of staticKeys) {
    for (const locale of config.locales) {
      assert.equal(typeof getPath(messages[locale], key), 'string', `${locale}: missing ${key}`);
    }
  }

  const dynamicKeys = new Set();
  for (const match of LANDING_JS.matchAll(/\b(?:landingLookup|itemsFrom|t)\('([^']+)'/g)) {
    dynamicKeys.add(match[1]);
  }
  for (const key of dynamicKeys) {
    for (const locale of config.locales) {
      assert.notEqual(getPath(messages[locale], key), undefined, `${locale}: missing ${key}`);
    }
  }

  assert.match(LANDING_HTML, /<html lang="en-US">/);
  assert.ok(LANDING_HTML.indexOf("localStorage.getItem(prefix + 'theme')") <
    LANDING_HTML.indexOf('<link rel="stylesheet"'));
  assert.match(LANDING_HTML, /id="hero-shot"[^>]*width="760" height="1085"/);
  assert.equal((LANDING_HTML.match(/<h1[\s>]/g) || []).length, 1);
  assert.equal((LANDING_HTML.match(/<main[\s>]/g) || []).length, 1);
  assert.match(LANDING_HTML, /<a class="skip-link" href="#conteudo"/);
  assert.match(LANDING_HTML, /id="language-switch" hidden/);
  assert.match(LANDING_HTML, /id="theme-switch" hidden/);
  assert.match(LANDING_HTML, /id="meta-theme-color"/);
  for (const value of ['system', 'pt-BR', 'en-US']) {
    assert.match(LANDING_HTML, new RegExp(`id="locale-${value}" value="${value}"`));
  }
  for (const value of ['system', 'light', 'dark']) {
    assert.match(LANDING_HTML, new RegExp(`id="theme-${value}" value="${value}"`));
  }
  assert.match(LANDING_HTML, /<script src="\.\.\/js\/namespace\.js"><\/script>/);
  assert.match(LANDING_HTML, /<script src="\.\.\/js\/i18n\.js"><\/script>/);
  assert.match(LANDING_HTML, /<script src="\.\.\/js\/theme\.js"><\/script>/);
  assert.match(LANDING_HTML, /<script src="landing\.js"><\/script>/);

  assert.match(
    LANDING_HTML,
    /<button type="button" class="site-menu-toggle" id="site-menu-toggle"\s+aria-expanded="false" aria-controls="site-menu">/
  );
  assert.match(LANDING_HTML, /<div class="site-menu" id="site-menu">/);
  assert.equal((LANDING_HTML.match(/class="site-nav__link"/g) || []).length, 4);
  assert.match(
    LANDING_HTML,
    /<a class="btn btn--primary btn--sm site-header__vault" href="\/vault\/" data-i18n="nav\.vault">Vault<\/a>/
  );
  assert.equal(messages['pt-BR'].nav.vault, 'Cofre');
  assert.equal(messages['en-US'].nav.vault, 'Vault');
  assert.equal(messages['pt-BR'].a11y.menu, 'Menu');
  assert.equal(messages['en-US'].a11y.menu, 'Menu');

  assert.equal(messages['pt-BR'].hero.cta, 'Quero ter senhas seguras e fortes');
  assert.equal(messages['pt-BR'].hero.cta, messages['pt-BR'].cta.label);
  const ctaLinks = LANDING_HTML.match(/class="btn btn--primary btn--lg" href="\/vault\/"/g) || [];
  assert.equal(ctaLinks.length, 2);
  assert.doesNotMatch(LANDING_HTML + LANDING_JS, /demo\.html/);
  assert.match(LANDING_HTML, /https:\/\/github\.com\/menestrel-mkmb\/PassCreatIve/);
  assert.doesNotMatch(LANDING_HTML + LANDING_JS + LANDING_CSS, /zero[- ]knowledge/i);
});

test('landing CSS reuses Nord tokens with accessible motion and focus rules', () => {
  assert.match(LANDING_CSS, /@import '\.\.\/css\/variables\.css';/);
  assert.match(LANDING_CSS, /@import '\.\.\/css\/reset\.css';/);
  assert.doesNotMatch(LANDING_CSS, /#[0-9a-f]{3,8}\b|rgba?\(/i);
  assert.doesNotMatch(LANDING_CSS, /text-transform\s*:\s*uppercase/i);
  assert.doesNotMatch(LANDING_CSS, /outline\s*:\s*(none|0)/);
  assert.doesNotMatch(LANDING_CSS, /url\(['"]?https?:\/\//);
  assert.match(LANDING_CSS, /prefers-reduced-motion:\s*reduce/);
  assert.match(LANDING_CSS, /\.problem-card__replay\s*\{\s*display:\s*none;\s*\}/);
  assert.match(LANDING_CSS, /\.theme-switch__label\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s);
  assert.match(LANDING_CSS, /\.btn\s*\{[^}]*min-height:\s*48px/s);
  assert.match(LANDING_CSS, /\.btn--sm\s*\{[^}]*min-height:\s*44px/s);
  assert.doesNotMatch(LANDING_JS, /behavior:\s*['"]smooth['"]/);
  assert.match(LANDING_JS, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(LANDING_CSS, /box-shadow\s*:/);

  assert.match(LANDING_CSS, /\.site-header\s*\{[^}]*position:\s*static/s);
  assert.match(
    LANDING_CSS,
    /@media \(min-width:\s*1100px\)[\s\S]*?\.site-header\s*\{[^}]*position:\s*sticky/s
  );
  assert.match(LANDING_CSS, /\.site-header--menu-open \.site-menu\s*\{[^}]*display:\s*flex/s);
  assert.match(LANDING_CSS, /\.site-nav\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/s);
  assert.match(
    LANDING_CSS,
    /\.site-header__tools\s*\{[^}]*flex-direction:\s*column[^}]*align-items:\s*center/s
  );
  assert.match(LANDING_CSS, /\.site-nav__link\s*\{[^}]*justify-content:\s*center/s);
  assert.match(
    LANDING_CSS,
    /@media \(min-width:\s*1100px\)[\s\S]*?\.site-nav\s*\{[^}]*flex-direction:\s*row/s
  );
  assert.match(LANDING_CSS, /\.site-nav__link\s*\{[^}]*min-height:\s*44px/s);
  assert.match(LANDING_JS, /function initLandingMenu/);
  assert.match(LANDING_JS, /aria-expanded/);
  assert.match(LANDING_JS, /event\.key === 'Escape'/);
  assert.match(LANDING_JS, /site-header--menu-open/);
  assert.match(LANDING_CSS, /#conteudo\s*\{[^}]*scroll-margin-top:\s*var\(--landing-header-offset/s);
  assert.match(
    LANDING_CSS,
    /\.section\s*\{[^}]*scroll-margin-top:\s*calc\(var\(--landing-header-offset/s
  );
  assert.match(LANDING_JS, /function initLandingHeaderOffset/);
  assert.match(LANDING_JS, /--landing-header-offset/);
  assert.match(LANDING_JS, /ResizeObserver/);
  assert.match(LANDING_JS, /img\.width = print\.width/);
  assert.match(LANDING_JS, /img\.height = print\.height/);

  assert.match(LANDING_CSS, /\.step-grid\s*\{[^}]*grid-template-columns:\s*1fr/s);
  assert.match(LANDING_CSS, /\.card-grid\s*\{[^}]*grid-template-columns:\s*1fr/s);
  assert.match(LANDING_CSS, /\.print-grid\s*\{[^}]*grid-template-columns:\s*1fr/s);
  assert.match(LANDING_CSS, /\.schedule\s*\{[^}]*grid-template-columns:\s*repeat\(2,/s);
  assert.match(LANDING_CSS, /\.btn--lg\s*\{[^}]*padding:\s*12px 28px[^}]*line-height:\s*1\.25/s);
  assert.match(LANDING_CSS, /\.cta-card \.btn\s*\{[^}]*width:\s*100%/s);
  assert.match(LANDING_CSS, /\.phase-list__item--final code\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(LANDING_CSS, /\.step-card p\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(LANDING_CSS, /\.info-card p\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(LANDING_CSS, /\.hero__title\s*\{[^}]*overflow-wrap:\s*anywhere/s);
});

test('buildLanding emits a single self-contained HTML and localized assets', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'passcreative-landing-'));
  try {
    const result = await buildLanding({ outDir, silent: true });
    const html = fs.readFileSync(result.outPath, 'utf8');

    assert.ok(html.includes('<style>'));
    assert.ok(html.includes('window.I18N_CONFIG = '));
    assert.ok(html.includes('window.I18N_MESSAGES = '));
    assert.doesNotMatch(html, /<link[^>]+href="landing\.css"/);
    assert.doesNotMatch(html, /<script\s+src=/);
    assert.doesNotMatch(html, /@import\s+['"]/);
    assert.doesNotMatch(html, /assets\/logo\.svg/);
    assert.match(html, /data:image\/svg\+xml/);
    assert.ok(html.includes('No final de 2012'));
    assert.ok(html.includes('D2012O->#Gav=uu=[H][_]'));
    assert.ok(html.includes('github.com/menestrel-mkmb/PassCreatIve'));
    const externalUrls = [...html.matchAll(/https?:\/\/[^\s"'<>]+/g)]
      .map((match) => match[0])
      .filter((url) => url !== 'http://www.w3.org/2000/svg')
      .filter((url) => url !== 'https://www.nordtheme.com/')
      .filter((url) => !url.startsWith('https://github.com/menestrel-mkmb/PassCreatIve'));
    assert.deepEqual(externalUrls, []);

    assert.deepEqual(
      result.assets.slice().sort(),
      [
        'assets/en-US/Blocked.png',
        'assets/en-US/Blocked2.png',
        'assets/en-US/Creation.png',
        'assets/en-US/Unblocked.png',
        'assets/pt-BR/Blocked.png',
        'assets/pt-BR/Blocked2.png',
        'assets/pt-BR/Creation.png',
        'assets/pt-BR/Unblocked.png',
      ]
    );
    for (const asset of result.assets) {
      const file = path.join(outDir, asset);
      assert.ok(fs.existsSync(file), `missing built asset ${asset}`);
      assert.ok(fs.statSync(file).size > 0, `empty built asset ${asset}`);
    }
    assert.match(read('scripts/build.js'), /require\('\.\/build-landing'\)/);
    assert.match(read('scripts/build.js'), /await buildLanding\(\)/);
    assert.ok(fs.existsSync(path.join(I18N_DIR, 'config.json')));
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('landing ships a static catalog-independent error notice', () => {
  assert.match(LANDING_HTML, /id="landing-error"/);
  assert.match(LANDING_HTML, /Não foi possível carregar a página/);
  assert.match(LANDING_JS, /function showLandingError/);
  assert.match(LANDING_JS, /animate\(\)\.catch\(showLandingError\)/);
  assert.match(LANDING_JS, /initLanding\(\)\.catch\(showLandingError\)/);
});
