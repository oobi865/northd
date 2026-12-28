#!/usr/bin/env node
/**
 * Pixel Arts — NorthD store submission pipeline.
 *
 * Builds the packages a store requires:
 *   - macOS: a productbuild .pkg (signed with the Developer ID certificate)
 *   - macOS: a notarized .dmg for direct download
 *   - iOS/iPadOS: an .ipa built by xcodebuild -exportArchive with an App Store distribution profile
 *   - visionOS: same export flow as iOS
 *
 * Every step that needs credentials is guarded: without a signing identity or an
 * App Store Connect API key, the script stops before producing a fake artifact and
 * prints exactly what is missing.
 *
 * Usage:
 *   node scripts/store-submit.js --pkg
 *   node scripts/store-submit.js --dmg
 *   node scripts/store-submit.js --ios
 *   node scripts/store-submit.js --xros
 *   node scripts/store-submit.js --all
 *
 * Environment:
 *   APPLE_API_KEY_PATH  path to AuthKey_XXXX.p8
 *   APPLE_API_KEY_ID    key id
 *   APPLE_API_ISSUER    issuer id
 *   DEVELOPER_ID_APP    application id (for --pkg signing)
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'NorthD', 'Apple', 'dist');
const PROJECT = process.env.NORTHD_XCODEPROJ || path.join(ROOT, 'NorthD', 'Apple', 'NorthD.xcodeproj');
const XCODE_BUILD = process.env.XCODEBUILD || 'xcodebuild';
const DD = '/tmp/pixel-arts-store-dd';
const OUT = path.join(DIST, 'store');

const args = process.argv.slice(2);
const wants = (flag) => args.includes(flag);
const all = args.includes('--all');
const doPkg = all || wants('--pkg');
const doDmg = all || wants('--dmg');
const doIos = all || wants('--ios');
const doXros = all || wants('--xros');

function sh(cmd) {
  const r = spawnSync(cmd, { shell: true, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${(r.stderr || r.stdout).slice(-1500)}`);
  return r.stdout;
}

function haveIdentity() {
  const r = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  return /[1-9][0-9]*\s+\w+\s+\w+/.test(r.stdout);
}

function haveApiKey() {
  return !!(process.env.APPLE_API_KEY_PATH && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER);
}

function requireWhat(label, ok) {
  if (!ok) {
    console.error(`\n[store] Cannot produce ${label}: prerequisites missing.`);
    console.error('[store] ' + (label.includes('.ipa')
      ? 'Need an Apple Distribution certificate and App Store Connect API credentials (APPLE_API_KEY_PATH / APPLE_API_KEY_ID / APPLE_API_ISSUER) plus an export compliance/distribution profile, then re-run.'
      : 'Install a "Developer ID Application" certificate in the login keychain (`security find-identity -v -p codesigning` must list one) and re-run.'));
    console.error('[store] No placeholder or unsigned package was written for this target.\n');
    process.exit(2);
  }
}

fs.mkdirSync(OUT, { recursive: true });

if (doPkg || doDmg) {
  requireWhat('macOS package', haveIdentity());
  const app = path.join(DIST, 'NorthD-macOS.app');
  if (fs.existsSync(app)) {
    if (doPkg) {
      const pkg = path.join(OUT, 'NorthD-1.0.0-macos.pkg');
      fs.rmSync(pkg, { force: true });
      sh(`productbuild --component "${app}" /Applications --sign "Developer ID Application" "${pkg}"`);
      console.log('[store] pkg:', pkg, fs.statSync(pkg).size, 'bytes');
      sh(`xcrun notarytool submit "${pkg}" --keychain "login" --wait`);
      sh(`xcrun stapler staple "${pkg}"`);
      console.log('[store] pkg notarized + stapled');
    }
    if (doDmg) {
      const dmg = path.join(OUT, 'NorthD-1.0.0-macos.dmg');
      fs.rmSync(dmg, { force: true });
      sh(`hdiutil create -volname "NorthD 1.0" -srcfolder "${app}" -ov -format UDZO "${dmg}"`);
      sh(`xcrun notarytool submit "${dmg}" --keychain "login" --wait`);
      sh(`xcrun stapler staple "${dmg}"`);
      console.log('[store] dmg notarized + stapled:', dmg, fs.statSync(dmg).size, 'bytes');
    }
  }
}

function archiveAndExport(platform, scheme, outName) {
  const archive = path.join(OUT, `${outName}.xcarchive`);
  fs.rmSync(archive, { recursive: true, force: true });
  sh(`${XCODE_BUILD} -project "${PROJECT}" -scheme "${scheme}" -archivePath "${archive}" `
    + `-destination "generic/platform=${platform}" -configuration Release archive`);
  const exportPlist = path.join(OUT, `${outName}-ExportOptions.plist`);
  fs.writeFileSync(exportPlist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store</string>
  <key>uploadSymbols</key><true/>
  <key>destination</key><string>export</string>
  <key>signingStyle</key><string>automatic</string>
  <key>stripSwiftSymbols</key><true/>
  <key>teamID</key><string>TEAMID</string>
</dict></plist>`);
  const ipa = path.join(OUT, `${outName}.ipa`);
  fs.rmSync(ipa, { force: true });
  sh(`${XCODE_BUILD} -exportArchive -archivePath "${archive}" -exportPath "${OUT}" `
    + `-exportOptionsPlist "${exportPlist}"`);
  const produced = path.join(OUT, `${outName}.ipa`);
  if (fs.existsSync(produced)) fs.renameSync(produced, ipa);
  console.log('[store] ipa:', ipa, fs.existsSync(ipa) ? fs.statSync(ipa).size : 'missing', 'bytes');
}

function haveDistribution() {
  const r = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  return /Apple Distribution/.test(r.stdout);
}
if (doIos) requireWhat('iOS .ipa', haveDistribution() && haveApiKey());
if (doXros) requireWhat('visionOS .ipa', haveDistribution() && haveApiKey());

if (doIos) {
  try { archiveAndExport('iOS', 'NorthD', 'NorthD-1.0.0-ios'); }
  catch (e) { console.error('[store] iOS export failed:', e.message.slice(0, 400)); }
}
if (doXros) {
  try { archiveAndExport('visionOS', 'NorthD', 'NorthD-1.0.0-xros'); }
  catch (e) { console.error('[store] visionOS export failed:', e.message.slice(0, 400)); }
}

console.log('\n[store] Done. Nothing was uploaded; App Store Connect submission needs `xcrun altool --upload-app` '
  + 'or Transporter with the API key set in the environment.');
