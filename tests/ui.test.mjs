// Regression tests for NorthD UI: AI-apps data, new markup, logo asset/wiring.
// Run: node tests/ui.test.mjs
import fs from 'fs';
import path from 'path';

const __dirname = new URL('.', import.meta.url).pathname;
const app = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'index.html'), 'utf8');

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.log('FAIL', name); } };

// AI_APPS data
const m = app.match(/const AI_APPS = \[([\s\S]*?)\n  \];/);
ok(!!m, 'AI_APPS block found');
if (m) {
  const entries = [...m[1].matchAll(/\{\s*id:\s*'([^']+)'[\s\S]*?url:\s*'([^']+)'/g)];
  ok(entries.length >= 18, `AI_APPS has >=18 apps (got ${entries.length})`);
  const ids = new Set(entries.map((e) => e[1]));
  ok(ids.size === entries.length, 'AI app ids unique');
  ok(entries.every((e) => /^https?:\/\//.test(e[2])), 'all AI app urls are http(s)');
}

// New markup present
for (const id of ['toolClickgpt', 'toolVeyra', 'aiAppsBtn', 'quickForm', 'quickInput', 'quickSettings', 'ntAiApps', 'ntBackgrounds']) {
  ok(html.includes(`id="${id}"`), `home/toolbar markup has #${id}`);
}
ok(html.includes('AhmadGPT'), 'home has AhmadGPT logo text');
ok(html.includes('id="ntSearchForm"'), 'home search form present');

// Settings backdrops + logo + render wiring in app.js
ok(app.includes('id="settingsBackgrounds"'), 'settings has #settingsBackgrounds');
ok(app.includes('id="logoInput"') && app.includes('id="logoReset"'), 'settings has logo controls');
ok(app.includes('removeBackground') && app.includes('handleLogoUpload') && app.includes('resetLogo'), 'app has logo upload/remove-bg/reset');
ok(app.includes('renderLogo()'), 'app calls renderLogo');
ok(app.includes('renderBackgrounds()'), 'app calls renderBackgrounds');
ok(app.includes('handleQuick'), 'app has quick-bar handler');
ok(app.includes('toggleAiPopover'), 'app has AI apps popover');
ok(app.includes("logo: 'assets/user-logo.png'"), 'ui defaults to the logo asset');
ok(fs.existsSync(path.join(__dirname, '..', 'NorthD', 'assets', 'user-logo.png')), 'default logo asset exists');

// toad mascot wiring
ok(html.includes('id="ntMascot"') && html.includes('id="sideToad"'), 'home mascot card + sidebar toad markup present');
ok(app.includes('buildToadSVG') && app.includes('renderMascot') && app.includes('TOAD_QUIPS'), 'app has toad SVG + renderer + quips');
ok(app.includes('=== TESTABLE: toad ==='), 'toad has a testable block');

console.log(`ui: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
