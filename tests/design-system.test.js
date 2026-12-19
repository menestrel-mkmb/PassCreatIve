const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const variables = read('src/css/variables.css');
const cssFiles = fs
  .readdirSync(path.join(ROOT, 'src/css'))
  .filter((file) => file.endsWith('.css'));
const css = Object.fromEntries(
  cssFiles.map((file) => [file, read(`src/css/${file}`)])
);
const allCss = cssFiles.map((file) => css[file]).join('\n');
const html = read('src/index.html');
const js = ['src/js/ui-core.js', 'src/js/ui-render.js', 'src/js/ui-events.js']
  .map(read)
  .join('\n');

function token(name) {
  const match = variables.match(new RegExp(`--${name}:\\s*([^;]+);`));
  assert.ok(match, `missing token --${name}`);
  return match[1].trim();
}

function rgb(hex) {
  const value = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
}

function luminance(hex) {
  const [r, g, b] = rgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('Nord semantic tokens are the single source of colors', () => {
  const expected = {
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
  for (const [name, value] of Object.entries(expected)) {
    assert.equal(token(name).toLowerCase(), value, `--${name}`);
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

test('all required text and state pairs meet WCAG AA', () => {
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
  for (const [fg, bg] of pairs) {
    const ratio = contrast(token(fg), token(bg));
    assert.ok(ratio >= 4.5, `${fg} on ${bg} is ${ratio.toFixed(2)}:1 (< 4.5)`);
  }
  assert.ok(contrast(token('bg'), token('accent')) >= 4.5, 'primary label on accent');
  assert.ok(contrast(token('bg'), token('accent-2')) >= 4.5, 'primary hover label');
  assert.ok(contrast(token('text'), token('bg')) >= 4.5, 'state label on --bg');
  assert.ok(contrast(token('danger'), token('bg')) >= 3, 'danger edge/icon on --bg');
  // The landing rule: these pairings must not be used as small text.
  assert.ok(contrast(token('accent'), token('surface-2')) < 4.5, 'accent on --surface-2 stays off-limits');
  assert.ok(contrast(token('ok'), token('surface-2')) < 4.5, 'ok on --surface-2 stays off-limits');
  assert.ok(contrast(token('danger'), token('surface')) < 3, 'danger is bound to --bg surfaces');
});

test('theme, typography, focus and motion rules are present', () => {
  assert.match(variables, /color-scheme:\s*dark/);
  assert.match(token('font-sans'), /system-ui/);
  assert.match(token('font-mono'), /ui-monospace/);
  assert.match(html, /<meta name="color-scheme" content="dark">/);
  assert.match(html, /<meta name="theme-color" content="#2E3440">/);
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
});

test('document semantics, labels and live regions are wired', () => {
  assert.match(html, /<html lang="pt-BR">/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.equal((html.match(/<main[\s>]/g) || []).length, 1);
  assert.match(html, /<main id="conteudo"/);
  assert.match(html, /<a class="skip-link" href="#conteudo">/);
  assert.match(html, /id="toast-container"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="attempt-feedback" role="status" aria-live="polite"/);
  assert.match(html, /id="loading-overlay"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /<button type="button" id="btn-import-list"/);
  assert.match(html, /<input type="file" id="import-file-input-list"[^>]* hidden>/);
  assert.match(html, /<label class="u-visually-hidden" for="attempt-input">/);
  assert.doesNotMatch(html, /tabindex="-1"/);
  assert.match(js, /<label class="phase-input-row__number" for="setup-phase-\$\{i\}">/);
  assert.match(js, /for="setup-phase-confirm"/);
  assert.match(js, /'Sucesso' : 'Falha'/);
  assert.doesNotMatch(html + allCss + js, /(?:src|href)="https?:\/\/|url\(['"]?https?:\/\//);
});
