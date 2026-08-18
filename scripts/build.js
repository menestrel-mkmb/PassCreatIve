#!/usr/bin/env node
/**
 * build.js — Concatenates all modular CSS/JS files into a single dist/index.html
 *
 * Usage: node scripts/build.js
 *
 * Reads:
 *   src/index.html   (HTML template)
 *   src/css/*.css     (all CSS files, concatenated in order)
 *   src/js/*.js       (all JS files, concatenated in order)
 *
 * Output:
 *   dist/index.html   (monolithic, self-contained file)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

// ---- CSS files (order matters for cascade) ----
const CSS_FILES = [
  'variables.css',
  'reset.css',
  'layout.css',
  'components.css',
  'toast.css',
  'modal.css',
  'responsive.css',
];

// ---- JS files (order matters for dependencies) ----
const JS_FILES = [
  'storage.js',
  'crypto.js',
  'worker.js',
  'similarity.js',
  'schedule.js',
  'services.js',
  'services-unlock.js',
  'ui-core.js',
  'ui-modals.js',
  'ui-render.js',
  'ui-events.js',
  'main.js',
];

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

// ---- Main ----

console.log('\n🔨 Building dist/index.html...\n');
console.log('CSS:');
const cssContent = readFiles(path.join(SRC, 'css'), CSS_FILES);

console.log('\nJS:');
const jsContent = readFiles(path.join(SRC, 'js'), JS_FILES);

// Read HTML template
const htmlPath = path.join(SRC, 'index.html');
if (!fs.existsSync(htmlPath)) {
  console.error(`  ✗ Missing: ${htmlPath}`);
  process.exit(1);
}
let html = fs.readFileSync(htmlPath, 'utf8');

// Replace <link rel="stylesheet" href="css/styles.css"> with inlined <style>
html = html.replace(
  /<link\s+rel="stylesheet"\s+href="css\/styles\.css"\s*\/?>/i,
  `<style>\n${cssContent}\n</style>`
);

// Remove all external <script src="js/..."> and replace with a single inline <script>
// First, collect all script tags
const scriptTagRegex = /<script\s+src="js\/[^"]+"><\/script>\s*/g;
html = html.replace(scriptTagRegex, '');

// Insert the concatenated script before </body>
html = html.replace(
  '</body>',
  `  <script>\n${jsContent}\n  </script>\n</body>`
);

// Ensure dist directory exists
if (!fs.existsSync(DIST)) {
  fs.mkdirSync(DIST, { recursive: true });
}

// Write output
const outPath = path.join(DIST, 'index.html');
fs.writeFileSync(outPath, html, 'utf8');

const stats = fs.statSync(outPath);
const kb = (stats.size / 1024).toFixed(1);
console.log(`\n✅ Done! dist/index.html (${kb} KB)\n`);
