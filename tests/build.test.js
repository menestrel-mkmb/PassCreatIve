const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

test('build cleans dist/ and emits landing at root with app and demo under vault/', () => {
  // Seed stale artifacts from the previous layout; the build must wipe them.
  fs.mkdirSync(path.join(DIST, 'landing'), { recursive: true });
  fs.writeFileSync(path.join(DIST, 'landing', 'stale.txt'), 'stale');
  fs.writeFileSync(path.join(DIST, 'index.html'), 'stale');
  fs.writeFileSync(path.join(DIST, 'demo.html'), 'stale');

  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts', 'build.js')],
    { cwd: ROOT, encoding: 'utf8', timeout: 60000 }
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);

  assert.equal(fs.existsSync(path.join(DIST, 'landing')), false, 'stale dist/landing was kept');
  assert.equal(fs.existsSync(path.join(DIST, 'demo.html')), false, 'stale dist/demo.html was kept');

  const landingPath = path.join(DIST, 'index.html');
  const appPath = path.join(DIST, 'vault', 'index.html');
  const demoPath = path.join(DIST, 'vault', 'demo.html');
  for (const file of [landingPath, appPath, demoPath]) {
    assert.ok(fs.existsSync(file), `missing ${path.relative(ROOT, file)}`);
    assert.ok(fs.statSync(file).size > 0, `empty ${path.relative(ROOT, file)}`);
  }

  const landing = fs.readFileSync(landingPath, 'utf8');
  const app = fs.readFileSync(appPath, 'utf8');
  const demo = fs.readFileSync(demoPath, 'utf8');

  assert.match(landing, /id="hero-title"/);
  assert.match(landing, /href="\/vault\/"/);
  assert.doesNotMatch(landing, /id="vault-list-screen"/);
  assert.match(app, /id="vault-list-screen"/);
  assert.doesNotMatch(app, /__PASSCREATIVE_DEMO_TEMPLATE__/);
  assert.match(demo, /__PASSCREATIVE_DEMO_TEMPLATE__/);

  for (const locale of ['pt-BR', 'en-US']) {
    for (const asset of ['Blocked.png', 'Creation.png', 'Blocked2.png', 'Unblocked.png']) {
      const assetPath = path.join(DIST, 'assets', locale, asset);
      assert.ok(fs.existsSync(assetPath), `missing ${path.relative(ROOT, assetPath)}`);
      assert.ok(fs.statSync(assetPath).size > 0, `empty ${path.relative(ROOT, assetPath)}`);
    }
  }
});
