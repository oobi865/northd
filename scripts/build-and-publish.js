#!/usr/bin/env node
/**
 * Pixel Arts — NorthD build & publish script.
 *
 * Rebuilds the macOS, iOS Simulator, iOS Device and visionOS Simulator products with
 * xcodebuild (using the Xcode app bundled on this machine), ad-hoc signs each one,
 * packages .dmg / .zip artifacts, refreshes website/downloads.json and writes
 * publish.json, and verifies every signature.
 *
 * Usage: node scripts/build-and-publish.js [--skip-build] [--out <dir>]
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'NorthD', 'Apple', 'dist');
const PROJECT = fs.existsSync('/tmp/northd/NorthD.xcodeproj') ? '/tmp/northd/NorthD.xcodeproj' : path.join(ROOT, 'NorthD', 'Apple', 'NorthD.xcodeproj');
const XCODE_BUILD = '/Users/ahmad/Downloads/Xcode.app/Contents/Developer/usr/bin/xcodebuild';
const DD = '/tmp/pixel-arts-dd';

const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const outFlag = args.indexOf('--out');
const outDir = outFlag >= 0 ? args[outFlag + 1] : DIST;

const TARGETS = [
  { name: 'macOS', destination: 'generic/platform=macOS' },
  { name: 'iOS Simulator', destination: 'generic/platform=iOS Simulator' },
  { name: 'iOS Device', destination: 'generic/platform=iOS' },
  { name: 'visionOS Simulator', destination: 'generic/platform=visionOS Simulator' },
];

function sh(cmd) {
  const r = spawnSync(cmd, { shell: true, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${r.stderr || r.stdout}`);
  return r.stdout;
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function sign(appPath) {
  sh(`codesign --force --deep --sign - "${appPath}"`);
  const v = spawnSync('codesign', ['--verify', '--deep', '--strict', '-v', appPath], { encoding: 'utf8' });
  if (v.status !== 0) throw new Error(`signature invalid for ${appPath}: ${v.stderr}`);
  return v.stderr.trim().split('\n').pop();
}

function sizeOf(dir) {
  let total = 0;
  const walk = (p) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const fp = path.join(p, e.name);
      if (e.isDirectory()) walk(fp); else total += fs.statSync(fp).size;
    }
  };
  walk(dir);
  return total;
}

const REPO_PROJ = path.join(ROOT, 'NorthD', 'Apple', 'NorthD.xcodeproj');
if (!fs.existsSync(PROJECT) && fs.existsSync(REPO_PROJ)) {
  fs.rmSync(PROJECT, { recursive: true, force: true });
  fs.cpSync(REPO_PROJ, PROJECT, { recursive: true });
}
fs.mkdirSync(DIST, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

if (!skipBuild) {
  if (!fs.existsSync(PROJECT)) throw new Error(`missing project at ${PROJECT}`);
  for (const t of TARGETS) {
    console.log(`building ${t.name}...`);
    const r = spawnSync(XCODE_BUILD, [
      '-project', PROJECT, '-scheme', 'NorthD',
      '-destination', t.destination, '-configuration', 'Debug',
      '-derivedDataPath', DD, 'build',
    ], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${t.name} build failed:\n${r.stderr.slice(-2000)}`);
    if (!r.stdout.includes('BUILD SUCCEEDED')) throw new Error(`${t.name}: BUILD SUCCEEDED not found`);
  }
}

const built = {
  'macOS': path.join(DD, 'Build/Products/Debug/NorthD.app'),
  'iOS Simulator': path.join(DD, 'Build/Products/Debug-iphonesimulator/NorthD.app'),
  'iOS Device': path.join(DD, 'Build/Products/Debug-iphoneos/NorthD.app'),
  'visionOS Simulator': path.join(DD, 'Build/Products/Debug-xrsimulator/NorthD.app'),
};

const publish = [];
for (const t of TARGETS) {
  const src = built[t.name];
  if (!fs.existsSync(src)) { console.warn(`skip ${t.name}: no build output`); continue; }
  const appName = t.name === 'macOS' ? 'NorthD.app' : `NorthD-${t.name.replace(/ /g, '-')}.app`;
  const appDest = path.join(DIST, appName);
  fs.rmSync(appDest, { recursive: true, force: true });
  fs.cpSync(src, appDest, { recursive: true });
  console.log(`signed ${appName}: ${sign(appDest)}`);

  const slug = t.name.replace(/ /g, '-');
  let artifact;
  if (t.name === 'iOS Device' || t.name === 'visionOS Simulator') {
    artifact = path.join(DIST, `NorthD-${slug}.zip`);
    fs.rmSync(artifact, { force: true });
    sh(`ditto -c -k --sequesterRsrc --keepParent "${appDest}" "${artifact}"`);
  } else if (t.name === 'macOS') {
    // macOS is packaged by packageMacOS() as the three styled DMGs (Universal / Apple Silicon / Intel).
    continue;
  } else {
    // iOS / visionOS ship as zips, never DMGs.
    artifact = path.join(DIST, `NorthD-${slug}.zip`);
    fs.rmSync(artifact, { force: true });
    sh(`ditto -c -k --sequesterRsrc --keepParent "${appDest}" "${artifact}"`);
  }

  publish.push({
    platform: t.name,
    file: path.basename(artifact),
    bytes: fs.statSync(artifact).size,
    sha256: sha256(artifact),
    bundle: appName,
    bundleBytes: sizeOf(appDest),
  });
}


// Package macOS with a proper Finder layout: volume "NorthD", app "NorthD.app",
// blue icon, Ocean.png background, Applications shortcut, and Apple Silicon / Intel / Universal DMGs.
function packageMacOS() {
  const macApp = path.join(DIST, 'NorthD-macOS.app');
  if (!fs.existsSync(macApp)) return;
  const dmgbuild = '/Users/ahmad/Library/Python/3.9/bin/dmgbuild';
  if (!fs.existsSync(dmgbuild)) { console.warn('dmgbuild not found; skipping styled DMGs'); return; }
  const tmp = '/tmp/pixel-arts-dmg';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const settingsFile = path.join(tmp, 'dmgsettings.py');
  const binSrc = path.join(macApp, 'Contents/MacOS/NorthD');

  for (const [dmg, keep] of Object.entries({
    'NorthD-macOS.dmg': null,
    'NorthD-macOS-AppleSilicon.dmg': 'arm64',
    'NorthD-macOS-Intel.dmg': 'x86_64',
  })) {
    const stage = path.join(tmp, 'stage');
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    const app = path.join(stage, 'NorthD.app');
    fs.cpSync(macApp, app, { recursive: true });

    if (keep) {
      const bin = path.join(app, 'Contents/MacOS/NorthD');
      const tmpBin = bin + '.tmp';
      spawnSync('lipo', ['-remove', keep === 'arm64' ? 'x86_64' : 'arm64', bin, '-output', tmpBin]);
      fs.renameSync(tmpBin, bin);
    }

    fs.writeFileSync(settingsFile, `import os
DIST = ${JSON.stringify(DIST)}
files = [(${JSON.stringify(stage + '/NorthD.app')}, 'NorthD.app')]
symlinks = {'Applications': '/Applications'}
icon_locations = {'NorthD.app': (150, 200), 'Applications': (510, 200)}
background = os.path.join(DIST, 'icon/background.png')
icon = os.path.join(DIST, 'icon/volume.icns')
window_size = (660, 400)
icon_size = 128
size = '400M'
`);
    const out = path.join(DIST, dmg);
    fs.rmSync(out, { force: true });
    const r = spawnSync(dmgbuild, ['-s', settingsFile, 'NorthD', out], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`dmgbuild failed for ${dmg}`);
  }

  for (const dmg of ['NorthD-macOS.dmg', 'NorthD-macOS-AppleSilicon.dmg', 'NorthD-macOS-Intel.dmg']) {
    const p = path.join(DIST, dmg);
    const e = publish.find(a => a.file === dmg);
    if (e) { e.bytes = fs.statSync(p).size; e.sha256 = sha256(p); }
    else publish.push({ platform: 'macOS', file: dmg, bytes: fs.statSync(p).size, sha256: sha256(p), bundle: 'NorthD.app' });
  }
}

// Use the user-supplied artwork as the app icon when present
const ICON_SRC = '/tmp/NorthD-icon-1024.png';
if (fs.existsSync(ICON_SRC)) {
  for (const a of publish) {
    const appDir = path.join(DIST, a.bundle);
    const resDir = path.join(appDir, 'Contents', 'Resources');
    fs.mkdirSync(resDir, { recursive: true });
    fs.copyFileSync(ICON_SRC, path.join(resDir, 'NorthD.icns'));
    const target = fs.existsSync(path.join(appDir, 'Contents/Info.plist'))
      ? path.join(appDir, 'Contents/Info.plist')
      : path.join(appDir, 'Info.plist');
    if (fs.existsSync(target)) spawnSync('/usr/bin/plutil', ['-replace','CFBundleIconFile','-string','NorthD.icns', target]);
    spawnSync('codesign', ['--force','--sign','-', appDir]);
  }
}

packageMacOS();

manifest = { version: '1.0.0', generated: new Date().toISOString(), artifacts: publish };
fs.writeFileSync(path.join(outDir, 'publish.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(ROOT, 'website', 'downloads.json'), JSON.stringify(manifest, null, 2));
const projectZip = path.join(outDir, 'NorthD-1.0.xcodeproj.zip');
fs.rmSync(projectZip, { force: true });
sh(`ditto -c -k --sequesterRsrc --keepParent "${path.join(ROOT, 'NorthD', 'Apple', 'NorthD.xcodeproj')}" "${projectZip}"`);
publish.push({
  platform: 'All',
  file: path.basename(projectZip),
  bytes: fs.statSync(projectZip).size,
  sha256: sha256(projectZip),
  bundle: 'NorthD.xcodeproj',
  bundleBytes: sizeOf(path.join(ROOT, 'NorthD', 'Apple', 'NorthD.xcodeproj')),
});

console.log(`published ${publish.length} artifact(s) to ${outDir}`);
