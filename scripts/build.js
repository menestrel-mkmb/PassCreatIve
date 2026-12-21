#!/usr/bin/env node
/**
 * build.js — Builds the static site into dist/
 *
 * Usage: node scripts/build.js
 *
 * Sources:
 *   src/css/styles.css   (@import order defines the CSS bundle)
 *   src/index.html       (<script src="js/..."> order defines the JS bundle)
 *
 * Output:
 *   dist/vault/index.html   (monolithic, self-contained app)
 *   dist/vault/demo.html    (app with demo namespace + seeded template)
 *   dist/index.html         (landing, via build-landing.js)
 *   dist/assets/<locale>/   (landing prints, via build-landing.js)
 */

const fs = require('fs');
const path = require('path');
const { buildDemoTemplate } = require('./demo-template');
const { buildLanding } = require('./build-landing');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const CSS_DIR = path.join(SRC, 'css');
const JS_DIR = path.join(SRC, 'js');

// ---- Source-derived file lists ----

function listFiles(dir, ext) {
  return fs.readdirSync(dir).filter((file) => file.endsWith(ext)).sort();
}

// A file nobody references would be silently dropped from the bundle.
function assertNoOrphans(dir, ext, referenced, sourceLabel) {
  const orphans = listFiles(dir, ext).filter((file) => !referenced.includes(file));
  if (orphans.length > 0) {
    console.error(`  ✗ Not referenced by ${sourceLabel}: ${orphans.join(', ')}`);
    process.exit(1);
  }
}

function readCssList() {
  const stylesPath = path.join(CSS_DIR, 'styles.css');
  const source = fs.readFileSync(stylesPath, 'utf8');
  const files = [...source.matchAll(/@import\s+['"]([^'"]+)['"]\s*;/g)].map((m) => m[1]);
  if (files.length === 0) {
    console.error(`  ✗ No @import found in ${stylesPath}`);
    process.exit(1);
  }
  assertNoOrphans(
    CSS_DIR,
    '.css',
    ['styles.css', ...files],
    'styles.css'
  );
  return files;
}

function readJsList() {
  const htmlPath = path.join(SRC, 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const files = [...html.matchAll(/<script\s+src="js\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  if (files.length === 0) {
    console.error(`  ✗ No <script src="js/..."> found in ${htmlPath}`);
    process.exit(1);
  }
  assertNoOrphans(JS_DIR, '.js', files, 'index.html');
  return files;
}

// ---- i18n catalog (locale dictionaries + config) ----

function readI18nCatalog() {
  const i18nDir = path.join(SRC, 'i18n');
  const configPath = path.join(i18nDir, 'config.json');
  if (!fs.existsSync(configPath)) {
    console.error(`  ✗ Missing: ${configPath}`);
    process.exit(1);
  }
  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    console.error(`  ✗ Invalid JSON: ${configPath} (${err.message})`);
    process.exit(1);
  }
  const locales = Array.isArray(config.locales) ? config.locales : [];
  if (locales.length === 0) {
    console.error(`  ✗ No locales listed in ${configPath}`);
    process.exit(1);
  }
  const messages = {};
  for (const locale of locales) {
    const localePath = path.join(i18nDir, `${locale}.json`);
    if (!fs.existsSync(localePath)) {
      console.error(`  ✗ Missing locale file: ${localePath}`);
      process.exit(1);
    }
    try {
      messages[locale] = JSON.parse(fs.readFileSync(localePath, 'utf8'));
    } catch (err) {
      console.error(`  ✗ Invalid JSON: ${localePath} (${err.message})`);
      process.exit(1);
    }
    console.log(`  ✓ i18n/${locale}.json`);
  }
  return { config, messages };
}

function safeInlineJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

// ---- Read and concatenate ----

function readFiles(dir, filenames) {
  let output = '';
  for (const fname of filenames) {
    const filepath = path.join(dir, fname);
    if (!fs.existsSync(filepath)) {
      console.error(`  ✗ Missing: ${filepath}`);
      process.exit(1);
    }
    const content = fs.readFileSync(filepath, 'utf8');
    output += `/* --- ${fname} --- */\n${content}\n`;
    console.log(`  ✓ ${fname}`);
  }
  return output;
}

// ---- Demo build ----

async function buildDemoHtml(baseHtml) {
  const template = await buildDemoTemplate();
  const seedSource = fs.readFileSync(path.join(SRC, 'demo', 'seed.js'), 'utf8');
  const demoHead = [
    '  <script>',
    "    window.__PASSCREATIVE_STORAGE_NAMESPACE__ = 'demo_app:';",
    `    window.__PASSCREATIVE_DEMO_TEMPLATE__ = ${safeInlineJson(template)};`,
    '  </script>',
    '  <script>',
    seedSource,
    '  </script>',
  ].join('\n');

  const themeBootMarker = '  <script>\n    // Resolve the stored theme before the first paint (no FOUC).';
  if (!baseHtml.includes(themeBootMarker)) {
    throw new Error('Could not find the head theme boot script in src/index.html');
  }
  return baseHtml.replace(themeBootMarker, `${demoHead}\n${themeBootMarker}`);
}

// ---- Main ----

async function main() {
  console.log('\n🔨 Building landing page, vault app and demo into dist/...\n');

  // Start from a clean output directory so stale layouts never ship.
  if (fs.existsSync(DIST)) {
    fs.rmSync(DIST, { recursive: true, force: true });
  }

  console.log('CSS:');
  const cssContent = readFiles(CSS_DIR, readCssList());

  console.log('\nJS:');
  const jsContent = readFiles(JS_DIR, readJsList());

  console.log('\ni18n:');
  const i18nCatalog = readI18nCatalog();

  // Read HTML template
  const htmlPath = path.join(SRC, 'index.html');
  if (!fs.existsSync(htmlPath)) {
    console.error(`  ✗ Missing: ${htmlPath}`);
    process.exit(1);
  }
  let html = fs.readFileSync(htmlPath, 'utf8');

  // Inline the brand SVG so dist stays a single self-contained file.
  const logoPath = path.join(SRC, 'assets', 'logo.svg');
  if (!fs.existsSync(logoPath)) {
    console.error(`  ✗ Missing asset: ${logoPath}`);
    process.exit(1);
  }
  const logoDataUri = `data:image/svg+xml,${encodeURIComponent(fs.readFileSync(logoPath, 'utf8'))}`;
  html = html.replaceAll('assets/logo.svg', logoDataUri);

  // Replace <link rel="stylesheet" href="css/styles.css"> with inlined <style>
  html = html.replace(
    /<link\s+rel="stylesheet"\s+href="css\/styles\.css"\s*\/?>/i,
    `<style>\n${cssContent}\n</style>`
  );

  // Remove all external <script src="js/..."> and replace with a single inline <script>
  // First, collect all script tags
  const scriptTagRegex = /<script\s+src="js\/[^"]+"><\/script>\s*/g;
  html = html.replace(scriptTagRegex, '');

  // Insert the embedded i18n catalog and the concatenated app script before </body>
  const i18nScript = [
    '  <script>',
    `    window.I18N_CONFIG = ${safeInlineJson(i18nCatalog.config)};`,
    `    window.I18N_MESSAGES = ${safeInlineJson(i18nCatalog.messages)};`,
    '  </script>',
  ].join('\n');
  html = html.replace(
    '</body>',
    `${i18nScript}\n  <script>\n${jsContent}\n  </script>\n</body>`
  );

  // Ensure vault directory exists
  const vaultDir = path.join(DIST, 'vault');
  fs.mkdirSync(vaultDir, { recursive: true });

  // Write production output
  const outPath = path.join(vaultDir, 'index.html');
  fs.writeFileSync(outPath, html, 'utf8');
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(`  ✓ dist/vault/index.html (${kb} KB)`);

  // Write demo output (same app + demo_ namespace + seeded template)
  console.log('\nDemo:');
  const demoHtml = await buildDemoHtml(html);
  const demoPath = path.join(vaultDir, 'demo.html');
  fs.writeFileSync(demoPath, demoHtml, 'utf8');
  const demoKb = (fs.statSync(demoPath).size / 1024).toFixed(1);
  console.log(`  ✓ dist/vault/demo.html (${demoKb} KB)`);

  // Write landing page (single HTML + localized prints)
  console.log('\nLanding:');
  await buildLanding();

  console.log('\n✅ Done!\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
