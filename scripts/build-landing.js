#!/usr/bin/env node
/**
 * build-landing.js — Builds the static landing page.
 *
 * Usage: node scripts/build-landing.js
 *
 * Sources:
 *   src/landing/index.html         (page structure + local script list)
 *   src/landing/landing.css        (@import order includes the app tokens/reset)
 *   src/landing/landing.js         (landing behavior)
 *   src/landing/i18n/*.json        (copy, example and image references)
 *   src/js/{namespace,i18n,theme}.js (reused app modules)
 *   docs/<locale>/*.png            (prints copied to dist/assets/<locale>/)
 *
 * Output:
 *   dist/index.html        (single file + catalog + CSS + JS)
 *   dist/assets/<locale>/  (images referenced by the catalog)
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const LANDING_DIR = path.join(ROOT, 'src', 'landing');
const I18N_DIR = path.join(LANDING_DIR, 'i18n');
const JS_DIR = path.join(ROOT, 'src', 'js');
const DOCS_DIR = path.join(ROOT, 'docs');
const ASSETS_DIR = path.join(ROOT, 'src', 'assets');
const DIST_LANDING = path.join(ROOT, 'dist');

const SIMILARITY_BLOCK_THRESHOLD = 0.8;
const SIMILARITY_THRESHOLD = 0.75;

function readJson(filePath, label) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${label}: ${filePath}`);
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid JSON in ${label}: ${filePath} (${err.message})`);
  }
}

function readLandingCatalog() {
  const config = readJson(path.join(I18N_DIR, 'config.json'), 'landing i18n config');
  const locales = Array.isArray(config.locales) ? config.locales : [];
  if (locales.length === 0) throw new Error('landing i18n config has no locales');
  if (!locales.includes(config.defaultLocale)) {
    throw new Error(`landing defaultLocale "${config.defaultLocale}" is not in locales`);
  }
  const messages = {};
  for (const locale of locales) {
    messages[locale] = readJson(path.join(I18N_DIR, `${locale}.json`), `landing locale ${locale}`);
  }
  return { config, messages };
}

function flattenKeys(value, prefix = '', out = []) {
  if (Array.isArray(value)) {
    value.forEach((child, index) => flattenKeys(child, `${prefix}.${index}`, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      flattenKeys(child, prefix ? `${prefix}.${key}` : key, out);
    }
    return out;
  }
  out.push(prefix);
  return out;
}

function assertCatalogParity(config, messages) {
  const baseLocale = config.locales[0];
  const baseKeys = new Set(flattenKeys(messages[baseLocale]));
  for (const locale of config.locales.slice(1)) {
    const keys = new Set(flattenKeys(messages[locale]));
    const missing = [...baseKeys].filter((key) => !keys.has(key));
    const extra = [...keys].filter((key) => !baseKeys.has(key));
    if (missing.length || extra.length) {
      throw new Error(
        `Landing catalog mismatch (${baseLocale} vs ${locale}): ` +
        `missing [${missing.join(', ')}], extra [${extra.join(', ')}]`
      );
    }
  }
}

function loadSimilarity() {
  const source = fs.readFileSync(path.join(JS_DIR, 'similarity.js'), 'utf8');
  const context = {};
  context.window = context;
  vm.createContext(context);
  vm.runInContext(`${source}\n;globalThis.__similarity = similarity;`, context, {
    filename: 'similarity.js',
  });
  return context.__similarity;
}

// The tutorial example is declarative; the build enforces the same creation
// rules the app applies to a real vault so a swapped example cannot break it.
function validateExample(example, locale, similarity) {
  const label = `landing example (${locale})`;
  if (!example || typeof example !== 'object') throw new Error(`${label}: missing example`);
  const phases = example.phases;
  if (!Array.isArray(phases) || phases.length < 4 || phases.length > 11) {
    throw new Error(`${label}: phases must hold 4 to 11 entries (phase 0 + 3 to 10 phases)`);
  }
  phases.forEach((phase, index) => {
    if (typeof phase !== 'string' || phase.trim() === '') {
      throw new Error(`${label}: phase ${index} must be a non-empty string`);
    }
  });
  if (typeof example.punchline !== 'string' || example.punchline.trim() === '') {
    throw new Error(`${label}: missing punchline`);
  }

  const normalized = phases.map((phase) => phase.trim());
  const final = normalized[normalized.length - 1];
  for (let i = 0; i < normalized.length - 1; i++) {
    if (normalized[i].includes(final)) {
      throw new Error(`${label}: phase ${i} contains the final password`);
    }
  }
  for (let i = 0; i < normalized.length - 2; i++) {
    if (similarity(normalized[i], final) >= SIMILARITY_BLOCK_THRESHOLD) {
      throw new Error(`${label}: phase ${i} is too similar to the final password (>= 80%)`);
    }
  }
  const lastIntermediate = normalized[normalized.length - 2];
  if (similarity(lastIntermediate, final) < SIMILARITY_THRESHOLD) {
    throw new Error(`${label}: last intermediate phase must be >= 75% similar to the final password`);
  }
}

function safeInlineJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function inlineLandingCss() {
  const cssPath = path.join(LANDING_DIR, 'landing.css');
  const source = fs.readFileSync(cssPath, 'utf8');
  return source.replace(/@import\s+['"]([^'"]+)['"]\s*;\s*/g, (match, relativePath) => {
    const importedPath = path.resolve(LANDING_DIR, relativePath);
    if (!fs.existsSync(importedPath)) {
      throw new Error(`Missing CSS import: ${relativePath}`);
    }
    return `${fs.readFileSync(importedPath, 'utf8')}\n`;
  });
}

function readLandingScripts(html) {
  const sources = [...html.matchAll(/<script\s+src="([^"]+)"><\/script>\s*/g)].map((m) => m[1]);
  if (sources.length === 0) {
    throw new Error('No <script src="..."> found in src/landing/index.html');
  }
  let output = '';
  for (const source of sources) {
    const filePath = path.resolve(LANDING_DIR, source);
    if (!fs.existsSync(filePath)) throw new Error(`Missing landing script: ${source}`);
    output += `/* --- ${source} --- */\n${fs.readFileSync(filePath, 'utf8')}\n`;
  }
  return { sources, output };
}

function catalogAssets(messages, locale) {
  const localeMessages = messages[locale] || {};
  const assets = [];
  const heroAsset = localeMessages.hero && localeMessages.hero.asset;
  if (typeof heroAsset !== 'string' || heroAsset.trim() === '') {
    throw new Error(`Landing catalog (${locale}): missing hero.asset`);
  }
  assets.push(heroAsset.trim());
  const prints = localeMessages.tutorial && localeMessages.tutorial.prints;
  if (!Array.isArray(prints) || prints.length === 0) {
    throw new Error(`Landing catalog (${locale}): missing tutorial.prints`);
  }
  for (const print of prints) {
    if (!print || typeof print.asset !== 'string' || print.asset.trim() === '') {
      throw new Error(`Landing catalog (${locale}): print without asset`);
    }
    assets.push(print.asset.trim());
  }
  return [...new Set(assets)];
}

function copyLandingAssets(messages, locales, assetsRoot) {
  const copied = [];
  for (const locale of locales) {
    const assets = catalogAssets(messages, locale);
    const localeTarget = path.join(assetsRoot, locale);
    fs.rmSync(localeTarget, { recursive: true, force: true });
    fs.mkdirSync(localeTarget, { recursive: true });
    for (const asset of assets) {
      if (path.basename(asset) !== asset) {
        throw new Error(`Landing catalog (${locale}): invalid asset name "${asset}"`);
      }
      const sourcePath = path.join(DOCS_DIR, locale, asset);
      if (!fs.existsSync(sourcePath)) {
        throw new Error(`Landing catalog (${locale}): missing image docs/${locale}/${asset}`);
      }
      fs.copyFileSync(sourcePath, path.join(localeTarget, asset));
      copied.push(`assets/${locale}/${asset}`);
    }
  }
  return copied;
}

async function buildLanding({ outDir = DIST_LANDING, silent = false } = {}) {
  const { config, messages } = readLandingCatalog();
  assertCatalogParity(config, messages);
  const similarity = loadSimilarity();
  for (const locale of config.locales) {
    validateExample(messages[locale].tutorial && messages[locale].tutorial.example, locale, similarity);
  }

  let html = fs.readFileSync(path.join(LANDING_DIR, 'index.html'), 'utf8');

  const logoPath = path.join(ASSETS_DIR, 'logo.svg');
  if (!fs.existsSync(logoPath)) throw new Error(`Missing asset: ${logoPath}`);
  const logoDataUri = `data:image/svg+xml,${encodeURIComponent(fs.readFileSync(logoPath, 'utf8'))}`;
  html = html.replaceAll('assets/logo.svg', logoDataUri);

  const css = inlineLandingCss();
  const linkRegex = /<link\s+rel="stylesheet"\s+href="landing\.css"\s*\/?>/i;
  if (!linkRegex.test(html)) {
    throw new Error('Could not find <link rel="stylesheet" href="landing.css"> in src/landing/index.html');
  }
  html = html.replace(linkRegex, `<style>\n${css}\n</style>`);

  const { sources, output: jsContent } = readLandingScripts(html);
  html = html.replace(/<script\s+src="[^"]+"><\/script>\s*/g, '');

  const i18nScript = [
    '  <script>',
    `    window.I18N_CONFIG = ${safeInlineJson(config)};`,
    `    window.I18N_MESSAGES = ${safeInlineJson(messages)};`,
    '  </script>',
  ].join('\n');
  if (!html.includes('</body>')) throw new Error('Missing </body> in src/landing/index.html');
  html = html.replace(
    '</body>',
    `${i18nScript}\n  <script>\n${jsContent}\n  </script>\n</body>`
  );

  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'index.html');
  fs.writeFileSync(outPath, html, 'utf8');
  const assets = copyLandingAssets(messages, config.locales, path.join(outDir, 'assets'));

  if (!silent) {
    const outLabel = path.relative(ROOT, outDir) || '.';
    const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
    console.log(`  ✓ ${path.join(outLabel, 'index.html')} (${kb} KB)`);
    console.log(`  ✓ landing scripts: ${sources.join(', ')}`);
    for (const asset of assets) console.log(`  ✓ ${path.join(outLabel, asset)}`);
  }
  return { outPath, assets, sources };
}

if (require.main === module) {
  buildLanding().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  buildLanding,
  readLandingCatalog,
  flattenKeys,
  validateExample,
  catalogAssets,
};
