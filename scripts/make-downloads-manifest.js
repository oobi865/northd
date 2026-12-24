#!/usr/bin/env node
// Regenerate website/downloads.json and NorthD/Apple/dist/publish.json from the
// built artifacts in NorthD/Apple/dist. No Xcode required (manifest only).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'NorthD', 'Apple', 'dist');
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const FILES = [
  ['NorthD-macOS.dmg', 'macOS Universal'],
  ['NorthD-macOS-AppleSilicon.dmg', 'macOS Apple Silicon'],
  ['NorthD-macOS-Intel.dmg', 'macOS Intel'],
  ['NorthD-iOS-Device.zip', 'iOS Device'],
  ['NorthD-visionOS-Simulator.zip', 'visionOS Simulator'],
  ['NorthD-1.0.xcodeproj.zip', 'All (Xcode project)'],
  ['checksums.txt', 'All (checksums)'],
  ['icon.png', 'All (icon)'],
];
const artifacts = FILES.map(([file, platform]) => {
  const p = path.join(DIST, file);
  if (!fs.existsSync(p)) throw new Error('missing artifact: ' + file);
  return { platform, file, bytes: fs.statSync(p).size, sha256: sha256(p) };
});
const manifest = { version: '1.0.0', generated: new Date().toISOString(), artifacts };
fs.writeFileSync(path.join(ROOT, 'website', 'downloads.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(DIST, 'publish.json'), JSON.stringify(manifest, null, 2));
console.log(`wrote downloads.json + publish.json with ${artifacts.length} artifacts`);
