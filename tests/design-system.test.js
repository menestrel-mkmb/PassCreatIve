const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const variables = read('src/css/variables.css');
const rootBlock = variables.match(/:root\s*\{([\s\S]*?)\n\}/)[1];
const lightBlock = variables.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)[1];
const cssFiles = fs
  .readdirSync(path.join(ROOT, 'src/css'))
  .filter((file) => file.endsWith('.css'));
const css = Object.fromEntries(
  cssFiles.map((file) => [file, read(`src/css/${file}`)])
);
const allCss = cssFiles.map((file) => css[file]).join('\n');
const html = read('src/index.html');
const js = ['src/js/ui-core.js', 'src/js/ui-render.js', 'src/js/ui-events.js', 'src/js/theme.js', 'src/js/i18n.js']
  .map(read)
  .join('\n');

function tokenIn(block, name) {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  assert.ok(match, `missing token --${name}`);
  return match[1].trim();
}

const token = (name) => tokenIn(rootBlock, name);
const lightToken = (name) => tokenIn(lightBlock, name);

function parseColor(value) {
  if (Array.isArray(value)) return { channels: value, alpha: 1 };
  const text = value.trim();
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    return {
      channels: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)),
      alpha: 1,
    };
  }
  const match = text.match(/^rgba?\(([^)]+)\)$/i);
  assert.ok(match, `unsupported color ${value}`);
  const parts = match[1].split(',').map(Number);
  return { channels: parts.slice(0, 3), alpha: parts[3] ?? 1 };
}

function luminance(value) {
  const { channels } = parseColor(value);
  const [r, g, b] = channels.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function blendOver(fg, bg) {
  const top = parseColor(fg);
  const bottom = parseColor(bg);
  return top.channels.map((c, i) => c * top.alpha + bottom.channels[i] * (1 - top.alpha));
}

const themes = [
  { name: 'dark', t: token },
  { name: 'light', t: lightToken },
];

test('Nord semantic tokens are the single source of colors', () => {
  const expectedDark = {
    bg: '#2e3440',
    surface: '#3b4252',
    'surface-2': '#434c5e',
    border: '#4c566a',
    text: '#eceff4',
    'text-2': '#e5e9f0',
    'text-muted': '#d8dee9',
    accent: '#88c0d0',
    'accent-2': '#8fbcbb',
    'accent-deep': '#5e81ac',
    limit: '#ebcb8b',
    ok: '#a3be8c',
    danger: '#bf616a',
  };
  const expectedLight = {
    bg: '#eceff4',
    surface: '#e5e9f0',
    'surface-2': '#d8dee9',
    border: '#6c7586',
    text: '#2e3440',
    'text-2': '#3b4252',
    'text-muted': '#434c5e',
    accent: '#3f628f',
    'accent-2': '#325377',
    'accent-deep': '#5e81ac',
    limit: '#76581a',
    ok: '#3d6b4a',
    danger: '#bf616a',
  };
  for (const [name, value] of Object.entries(expectedDark)) {
    assert.equal(token(name).toLowerCase(), value, `dark --${name}`);
  }
  for (const [name, value] of Object.entries(expectedLight)) {
    assert.equal(lightToken(name).toLowerCase(), value, `light --${name}`);
  }

  for (const file of cssFiles) {
    assert.doesNotMatch(css[file], /--color-/, `${file} still uses legacy tokens`);
  }
  for (const file of cssFiles.filter((name) => name !== 'variables.css')) {
    assert.doesNotMatch(css[file], /#[0-9a-f]{3,8}\b|rgba?\(/i, `${file} has a raw color`);
  }
  const htmlWithoutMeta = html.replace(/<meta name="theme-color"[^>]*>/, '');
  assert.doesNotMatch(htmlWithoutMeta, /#[0-9a-f]{3,8}\b|rgba?\(/i);
  assert.doesNotMatch(js, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});

test('all required text and state pairs meet WCAG AA in both themes', () => {
  const pairs = [
    ['text', 'bg'],
    ['text', 'surface'],
    ['text', 'surface-2'],
    ['text-2', 'bg'],
    ['text-2', 'surface'],
    ['text-2', 'surface-2'],
    ['text-muted', 'bg'],
    ['text-muted', 'surface'],
    ['text-muted', 'surface-2'],
    ['accent', 'bg'],
    ['accent', 'surface'],
    ['accent-2', 'surface'],
    ['limit', 'bg'],
    ['limit', 'surface'],
    ['ok', 'bg'],
    ['ok', 'surface'],
  ];

  for (const { name, t } of themes) {
    for (const [fg, bg] of pairs) {
      const ratio = contrast(t(fg), t(bg));
      assert.ok(ratio >= 4.5, `${name}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1 (< 4.5)`);
    }
    assert.ok(contrast(t('bg'), t('accent')) >= 4.5, `${name}: primary label on accent`);
    assert.ok(contrast(t('bg'), t('accent-2')) >= 4.5, `${name}: primary hover label`);
    assert.ok(contrast(t('text'), t('bg')) >= 4.5, `${name}: state label on --bg`);
    assert.ok(contrast(t('danger'), t('bg')) >= 3, `${name}: danger edge/icon on --bg`);

    const accentWash = blendOver(t('accent-wash'), t('surface'));
    assert.ok(
      contrast(t('text'), accentWash) >= 4.5,
      `${name}: state text on accent-wash/surface`
    );
    const limitWash = blendOver(t('limit-wash'), t('surface'));
    assert.ok(
      contrast(t('limit'), limitWash) >= 4.5,
      `${name}: limit label on limit-wash/surface`
    );
    const overlay = blendOver(t('overlay'), t('bg'));
    assert.ok(
      contrast(t('text-2'), overlay) >= 4.5,
      `${name}: loading text on overlay`
    );
  }

  // Dark theme: these pairings stay off-limits for small text.
  assert.ok(contrast(token('accent'), token('surface-2')) < 4.5);
  assert.ok(contrast(token('ok'), token('surface-2')) < 4.5);
  assert.ok(contrast(token('danger'), token('surface')) < 3);

  // Light theme: darkened accents pass on all app surfaces.
  assert.ok(contrast(lightToken('accent'), lightToken('surface-2')) >= 4.5);
  assert.ok(contrast(lightToken('ok'), lightToken('surface-2')) >= 4.5);
  assert.ok(contrast(lightToken('danger'), lightToken('surface')) >= 3);
  assert.ok(contrast(lightToken('border'), lightToken('bg')) >= 3);
  assert.ok(contrast(lightToken('border'), lightToken('surface')) >= 3);
});

test('theme, typography, focus and motion rules are present', () => {
  assert.match(variables, /color-scheme:\s*dark/);
  assert.match(variables, /color-scheme:\s*light/);
  assert.match(token('font-sans'), /system-ui/);
  assert.match(token('font-mono'), /ui-monospace/);
  assert.match(html, /<meta name="color-scheme" content="dark light">/);
  assert.match(html, /<meta name="theme-color" content="#2E3440" id="meta-theme-color">/);
  assert.ok(
    html.indexOf("localStorage.getItem(prefix + 'theme')") < html.indexOf('<link rel="stylesheet"'),
    'head theme boot must run before the stylesheet'
  );
  assert.ok(
    html.indexOf('src="js/theme.js"') > 0 &&
      html.indexOf('src="js/theme.js"') < html.indexOf('src="js/main.js"'),
    'theme.js must load before main.js'
  );
  assert.match(allCss, /:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--accent\)[^}]*outline-offset:\s*3px/s);

  assert.doesNotMatch(allCss, /outline\s*:\s*(none|0)/);
  assert.doesNotMatch(allCss, /text-transform\s*:\s*uppercase/);
  assert.doesNotMatch(allCss, /filter\s*:\s*blur/);
  assert.match(allCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(js, /iconSvg\(/);
  assert.doesNotMatch(js, /fill="white"|phosphorIcons/i);
  assert.doesNotMatch(js, /behavior:\s*['"]smooth['"]/);

  const boxShadows = allCss.match(/box-shadow\s*:[^;]+;/g) || [];
  assert.deepEqual(boxShadows.map((line) => line.replace(/\s+/g, ' ')), ['box-shadow: var(--shadow);']);
});

test('interactive targets and component states follow the system', () => {
  assert.match(css['components.css'], /\.btn\s*\{[^}]*min-height:\s*48px/s);
  assert.match(css['components.css'], /\.btn--sm\s*\{[^}]*min-height:\s*44px/s);
  assert.match(css['components.css'], /\.btn--limit\s*\{[^}]*color:\s*var\(--limit\)/s);
  assert.match(css['components.css'], /\.count-stepper__btn\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/s);
  assert.match(css['components.css'], /\.phases-collapse summary\s*\{[^}]*min-height:\s*44px/s);
  assert.match(css['components.css'], /\.input\s*\{[^}]*min-height:\s*44px[^}]*font-size:\s*1rem/s);
  assert.match(css['components.css'], /\.feedback-badge\s*\{[^}]*background:\s*var\(--bg\)[^}]*color:\s*var\(--text\)/s);
  assert.match(css['toast.css'], /\.toast\s*\{[^}]*background:\s*var\(--bg\)[^}]*color:\s*var\(--text\)/s);
  assert.match(css['layout.css'], /\.app-header__badge\s*\{[^}]*border-radius:\s*var\(--radius-pill\)/s);
  assert.match(css['modal.css'], /\.modal\s*\{[^}]*border-radius:\s*var\(--radius-window\)[^}]*box-shadow:\s*var\(--shadow\)/s);
  assert.match(css['layout.css'], /\.panel-grid > \*\s*\{[^}]*min-width:\s*0/s);
  assert.match(css['components.css'], /\.table-wrapper\s*\{[^}]*max-width:\s*100%/s);
  assert.match(css['layout.css'], /\.vault-card__actions\s*\{[^}]*flex-wrap:\s*wrap/s);
  assert.match(css['layout.css'], /\.app-header__title\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(css['components.css'], /\.btn\s*\{[^}]*white-space:\s*normal/s);
});

test('header theme switch exposes three accessible radio options', () => {
  assert.match(html, /<fieldset class="theme-switch" id="theme-switch" hidden>/);
  assert.match(html, /<legend class="u-visually-hidden" data-i18n="theme\.legend">Tema<\/legend>/);
  for (const [pref, label, icon] of [
    ['light', 'Claro', 'sun'],
    ['dark', 'Escuro', 'moon'],
    ['system', 'Sistema', 'monitor'],
  ]) {
    assert.match(
      html,
      new RegExp(`<input type="radio" name="theme" id="theme-${pref}" value="${pref}" class="theme-switch__input u-visually-hidden">`)
    );
    assert.match(html, new RegExp(`<symbol id="i-${icon}"`));
    assert.match(
      html,
      new RegExp(`<span class="u-visually-hidden" data-i18n="theme\\.${pref}">${label}</span>`)
    );
  }
  assert.equal((html.match(/name="theme"/g) || []).length, 3);
  assert.match(
    css['layout.css'],
    /\.theme-switch__label\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s
  );
  assert.match(
    css['layout.css'],
    /\.theme-switch__input:focus-visible \+ \.theme-switch__label\s*\{[^}]*outline:\s*3px solid var\(--accent\)/s
  );
  assert.match(
    css['layout.css'],
    /\.theme-switch__input:checked \+ \.theme-switch__label\s*\{[^}]*background:\s*var\(--accent\)[^}]*color:\s*var\(--bg\)/s
  );
  assert.match(js, /control\.hidden = false/);
});

test('header language switch exposes auto, pt-BR and en-US with SVG flags', () => {
  assert.match(html, /<fieldset class="theme-switch language-switch" id="language-switch" hidden>/);
  assert.match(html, /<legend class="u-visually-hidden" data-i18n="a11y\.language">Idioma<\/legend>/);
  for (const value of ['system', 'pt-BR', 'en-US']) {
    assert.match(
      html,
      new RegExp(`<input type="radio" name="locale" id="locale-${value}" value="${value}" class="theme-switch__input u-visually-hidden">`)
    );
  }
  assert.equal((html.match(/name="locale"/g) || []).length, 3);
  assert.match(html, /title="Automático" data-i18n-attr="title:a11y\.localeAuto"/);
  assert.match(html, /data-i18n="a11y\.localeAuto">Automático<\/span>/);
  assert.match(html, /<span class="u-visually-hidden" lang="pt-BR">Português \(Brasil\)<\/span>/);
  assert.match(html, /<span class="u-visually-hidden" lang="en-US">English \(US\)<\/span>/);
  assert.match(html, /class="icon language-switch__flag" viewBox="0 0 28 20"/);
  assert.match(html, /class="flag-br-green"/);
  assert.match(html, /class="flag-us-blue"/);
  for (const token of [
    'flag-br-green',
    'flag-br-yellow',
    'flag-br-blue',
    'flag-us-red',
    'flag-us-blue',
    'flag-us-white',
  ]) {
    assert.match(variables, new RegExp(`--${token}:\\s*#[0-9a-f]{6}`));
    assert.match(css['layout.css'], new RegExp(`var\\(--${token}\\)`));
  }
  assert.match(css['layout.css'], /\.language-switch__flag\s*\{[^}]*width:\s*22px[^}]*height:\s*15px/s);
  assert.match(read('src/js/main.js'), /await initI18n\(\)/);
});

test('brand logo is wired as favicon and header title mark', () => {
  const logo = read('src/assets/logo.svg');
  assert.match(logo, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(logo, /viewBox="0 0 512 512"/);
  assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="assets\/logo\.svg">/);
  assert.match(
    html,
    /<a class="app-header__brand" href="\/">\s*<img class="app-header__logo" src="assets\/logo\.svg" alt="" width="32" height="32">\s*<h1 class="app-header__title" id="header-title">PassCreatIve<\/h1>\s*<\/a>/
  );
  assert.match(
    css['layout.css'],
    /\.app-header__logo\s*\{[^}]*width:\s*32px[^}]*height:\s*32px/s
  );
  assert.match(
    css['layout.css'],
    /\.app-header__brand\s*\{[^}]*min-height:\s*44px[^}]*text-decoration:\s*none/s
  );
  assert.match(read('scripts/build.js'), /assets\/logo\.svg/);
});

test('vault narrow-screen layout and modal scrolling rules are present', () => {
  assert.match(
    css['responsive.css'],
    /@media \(max-width:\s*520px\)[\s\S]*?\.vault-bar\s*\{[^}]*display:\s*flex[^}]*flex-wrap:\s*wrap/s
  );
  assert.match(
    css['responsive.css'],
    /\.vault-bar__title\s*\{[^}]*flex-basis:\s*100%[^}]*text-align:\s*left/s
  );
  assert.match(
    css['responsive.css'],
    /@media \(max-width:\s*340px\)[\s\S]*?\.app-container\s*\{[^}]*padding-left:\s*12px/s
  );
  assert.match(css['modal.css'], /\.modal-backdrop\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css['modal.css'], /\.modal\s*\{[^}]*margin:\s*auto/s);
});

test('vault title bar sits below the header with centered title and state', () => {
  const appHeader = html.match(/<header class="app-header">([\s\S]*?)<\/header>/)[1];
  assert.doesNotMatch(appHeader, /id="btn-back-list"|id="header-badge"|id="btn-relock"|id="dashboard-title"/);

  const mainStart = html.indexOf('<main id="conteudo"');
  const barIndex = html.indexOf('<div class="vault-bar"');
  const sectionIndex = html.indexOf('<section id="vault-list-screen"');
  assert.ok(mainStart < barIndex && barIndex < sectionIndex);

  const bar = html.match(/<div class="vault-bar"[\s\S]*?<\/h2>[\s\S]*?<\/div>\s*<\/div>/)[0];
  assert.ok(bar.indexOf('id="btn-back-list"') < bar.indexOf('id="dashboard-title"'));
  assert.ok(bar.indexOf('id="dashboard-title"') < bar.indexOf('id="header-badge"'));
  assert.match(bar, /<h2 class="vault-bar__title" id="dashboard-title"><\/h2>/);
  assert.match(html, /<section id="dashboard" class="section" aria-labelledby="dashboard-title">/);
  assert.doesNotMatch(html, /class="u-visually-hidden" id="dashboard-title"/);

  assert.match(
    css['layout.css'],
    /\.vault-bar\s*\{[^}]*grid-template-columns:\s*minmax\(min-content,\s*1fr\) minmax\(0,\s*auto\) minmax\(min-content,\s*1fr\)/s
  );
  assert.match(css['layout.css'], /\.vault-bar__title\s*\{[^}]*font-size:\s*1\.25rem/s);
  assert.match(css['layout.css'], /\.vault-bar__title:empty\s*\{[^}]*display:\s*none/s);
  assert.match(js, /getElementById\('dashboard-title'\)/);
});

test('document semantics, labels and live regions are wired', () => {
  assert.match(html, /<html lang="pt-BR">/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.equal((html.match(/<main[\s>]/g) || []).length, 1);
  assert.match(html, /<main id="conteudo"/);
  assert.match(html, /<a class="skip-link" href="#conteudo" data-i18n="a11y\.skipToContent">/);
  assert.match(html, /id="toast-container"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="attempt-feedback" role="status" aria-live="polite"/);
  assert.match(html, /id="loading-overlay"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /<button type="button" id="btn-import-list"/);
  assert.match(html, /<input type="file" id="import-file-input-list"[^>]* hidden>/);
  assert.match(html, /<label class="u-visually-hidden" for="attempt-input" data-i18n="dashboard\.attemptInputLabel">/);
  assert.doesNotMatch(html, /tabindex="-1"/);
  assert.match(js, /<label class="phase-input-row__number" for="setup-phase-\$\{i\}">/);
  assert.match(js, /for="setup-phase-confirm"/);
  assert.match(js, /t\('history\.success'\) : t\('history\.failure'\)/);
  assert.doesNotMatch(html + allCss + js, /(?:src|href)="https?:\/\/|url\(['"]?https?:\/\//);
});
