// Post-build smoke check: asserts the packaged app.asar actually contains
// every external module (and its transitive runtime deps) plus the built
// entry points. Run manually after `npm run make` / `npm run package`:
//
//   node scripts/verify-package.js
//
// Exits non-zero with a clear message on the first missing file — this is the
// guard against the "Cannot find module 'node-gyp-build'" class of installer
// bug, where the app builds fine but crashes on the user's machine.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const asar = require('@electron/asar');

const ROOT = path.resolve(__dirname, '..');

// Keep in sync with EXTERNAL_SEEDS in forge.config.ts.
const EXTERNAL_SEEDS = ['koffi', 'ws', 'uiohook-napi'];

function readPkg(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
}

// Same BFS as forge.config.ts: dependencies + installed optionalDependencies.
function resolveProductionClosure(rootDir, seeds) {
  const found = new Map();
  const queue = seeds.map((name) => ({ name, fromDir: rootDir }));
  while (queue.length > 0) {
    const { name, fromDir } = queue.shift();
    if (found.has(name)) continue;
    const segs = name.split('/');
    const candidates = [
      path.join(fromDir, 'node_modules', ...segs),
      path.join(rootDir, 'node_modules', ...segs),
    ];
    const dir = candidates.find((c) => fs.existsSync(path.join(c, 'package.json')));
    if (!dir) {
      if (seeds.includes(name)) throw new Error(`external seed not installed: ${name}`);
      continue;
    }
    found.set(name, dir);
    const pkg = readPkg(dir);
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      queue.push({ name: dep, fromDir: dir });
    }
  }
  return [...found.keys()];
}

function findAsar() {
  const outDir = path.join(ROOT, 'out');
  if (!fs.existsSync(outDir)) fail(`no out/ directory — run \`npm run make\` first`);
  const candidates = fs
    .readdirSync(outDir)
    .filter((d) => d.endsWith('-win32-x64'))
    .map((d) => path.join(outDir, d, 'resources', 'app.asar'))
    .filter((p) => fs.existsSync(p));
  if (candidates.length === 0) fail('no app.asar found under out/*-win32-x64/resources/');
  // Newest build wins if both old and new productName dirs exist.
  candidates.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return candidates[0];
}

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

const asarPath = findAsar();
console.log(`checking ${path.relative(ROOT, asarPath)}`);
const entries = new Set(asar.listPackage(asarPath).map((p) => p.replace(/\\/g, '/')));

const required = ['/.vite/build/index.js', '/package.json'];
const closure = resolveProductionClosure(ROOT, EXTERNAL_SEEDS);
for (const name of closure) {
  required.push(`/node_modules/${name}/package.json`);
}
// Runtime assets — only asserted once they exist in the repo (added in the
// packaging-polish phase).
for (const asset of ['tray.png', 'tray@2x.png']) {
  if (fs.existsSync(path.join(ROOT, 'assets', asset))) required.push(`/assets/${asset}`);
}

let ok = true;
for (const req of required) {
  if (!entries.has(req)) {
    console.error(`  MISSING ${req}`);
    ok = false;
  } else {
    console.log(`  ok      ${req}`);
  }
}

if (!ok) fail('packaged app is incomplete — see MISSING entries above');
console.log(`OK: ${closure.length} external modules + entry points present (${closure.join(', ')})`);
