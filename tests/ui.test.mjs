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

ok(html.includes('value="posix"'), 'fresh-computer select has POSIX (sh) option');
ok(app.includes("name: 'Forest'") && app.includes("name: 'Sunset'") && app.includes("name: 'Dune'") && app.includes("name: 'Night'"), 'four new wallpapers defined');
ok(app.includes("'forest', 'sunset', 'dune', 'night'"), 'HERO_ORDER includes the new wallpapers');

ok(app.includes("name: 'Meadow'") && app.includes("name: 'Storm'") && app.includes("name: 'Copper'") && app.includes("name: 'Glacier'"), 'four more wallpapers defined');
ok(app.includes("'meadow', 'storm', 'copper', 'glacier'"), 'HERO_ORDER includes the newer wallpapers');
ok(html.includes('id="ntRandomBg"'), 'random backdrop button present');
ok(app.includes('function pickRandomBg'), 'pickRandomBg handler present');

ok(app.includes("name: 'Sky'") && app.includes("name: 'Violet'") && app.includes("name: 'Lime'") && app.includes("name: 'Crimson'") && app.includes("name: 'Amber'") && app.includes("name: 'Rose'"), 'six more wallpapers defined');
ok(app.includes("'sky', 'violet', 'lime', 'crimson', 'amber', 'rose'"), 'HERO_ORDER includes the newer wallpapers');
ok(html.includes('id="ntAutoCycle"') && html.includes('id="ntSurprise"'), 'auto-cycle + surprise buttons present');
ok(app.includes('function toggleAutoCycle') && app.includes('function startAutoCycle') && app.includes('function surpriseMe'), 'auto-cycle + surprise handlers present');
ok(app.includes('autocycle: false'), 'DEFAULT_UI has autocycle default');
ok(app.includes("name: 'Solar Dusk'") && app.includes("name: 'Mint Aero'") && app.includes("name: 'Indigo Night'"), 'three new themes defined');

ok(app.includes("name: 'Teal'") && app.includes("name: 'Navy'") && app.includes("name: 'Maroon'") && app.includes("name: 'Slate'"), 'four more wallpapers defined');
ok(app.includes("'teal', 'navy', 'maroon', 'slate'"), 'HERO_ORDER includes the newer wallpapers');
ok(html.includes('id="ntSaveBg"') && app.includes('function saveWallpaper'), 'save-wallpaper button + handler present');

ok(app.includes("name: 'Olive'") && app.includes("name: 'Coral'") && app.includes("name: 'Azure'") && app.includes("name: 'Plum'") && app.includes("name: 'Mint'") && app.includes("name: 'Sand'"), 'six more wallpapers defined');
ok(app.includes("'olive', 'coral', 'azure', 'plum', 'mint', 'sand'"), 'HERO_ORDER includes the newer wallpapers');
ok(html.includes('id="ntOsBg"') && app.includes('function setOsWallpaper') && app.includes("'/api/os/wallpaper'"), 'OS wallpaper button + handler + endpoint present');

ok(app.includes("sidebarTab: 'veyra'"), 'default sidebar tab is veyra');
ok(app.includes('switchSidebarTab(ui.sidebarTab)'), 'startup applies ui.sidebarTab');
ok(html.includes('data-side="veyra" class="active"') && !html.includes('data-side="clickgpt" class="active"'), 'Veyra tab active by default');
ok(html.includes('<section class="nd-panel active" id="panel-veyra">') && !html.includes('<section class="nd-panel active" id="panel-clickgpt">'), 'Veyra panel active by default');
const _ti = html.indexOf('id="toolClickgpt"'), _vi = html.indexOf('id="toolVeyra"');
const _seg = (_ti !== -1 && _vi !== -1) ? html.slice(_ti + 'id="toolClickgpt"'.length, _vi) : '';
ok(_ti !== -1 && _vi !== -1 && _ti < _vi && !_seg.includes('id="tool'), 'Veyra sits next to ClickGPT in the toolbar (no tool between)');

ok((html.match(/veyra-logo\.svg/g) || []).length >= 2, 'Veyra logo referenced in panel + toolbar');
const _svg = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'veyra-logo.svg'), 'utf8');
ok(_svg.startsWith('<svg') && _svg.includes('viewBox="0 0 24 24"') && (_svg.match(/<rect/g) || []).length > 200, 'veyra-logo.svg is a 24x24 pixel-art SVG');
ok(_svg.includes('#7b5cff') && _svg.includes('#3fd6c0'), 'veyra-logo.svg has purple V + cyan wing pixels');

// Veyra outgoing calls UI + wiring
for (const id of ['veyraCall', 'veyraCallState', 'veyraCallTo', 'veyraCallBtn', 'veyraCallMessage', 'veyraCallNote', 'veyraCallLog', 'veyraCallLang', 'veyraCallVoice', 'veyraCallDraft', 'veyraCallRefresh', 'veyraCallClear']) {
  ok(html.includes(`id="${id}"`), `Veyra panel has #${id}`);
}
ok(app.includes('function placeVeyraCall') && app.includes("fetch('/api/calls'") && app.includes("fetch('/api/calls/status')") && app.includes("'/api/calls/end'"), 'app.js wires Veyra call API');
ok(app.includes('function parseCallCommand') && app.includes('callStatus') && app.includes('veyraConfirm(summary)'), 'app.js parses /call + confirms before dialing');
ok(app.includes('initVeyraCalls()'), 'app.js initializes Veyra call controls');
ok(html.includes('type="tel"') && html.includes('+966 50 123 4567'), 'call UI uses tel input with E.164 hint');
const css = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'veyra.css'), 'utf8');
ok(css.includes('.vx-calls') && css.includes('.vx-call-item') && css.includes('.vx-calls-tools') && css.includes('.vx-calls-foot'), 'veyra.css styles call block + tools/footer');
ok(app.includes('function draftCallMessage') && app.includes('function renderCallVoices') && app.includes('function syncLiveCalls') && app.includes("fetch('/api/calls/refresh'") && app.includes("fetch('/api/calls/clear'"), 'app.js wires voice presets, AI draft, live refresh + clear');
ok(html.includes('id="veyraCallLang"') && html.includes('id="veyraCallVoice"') && app.includes('callLanguages'), 'call UI has language + voice selectors wired to the Twilio catalogue');
ok(app.includes("sel.disabled = true") && app.includes("'<option value=\"auto\">Voice · Auto (match the message)</option>'"), 'voice selector disables cleanly when language is Auto');
const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'call-core.js'), 'utf8');
ok(coreSrc.includes("require('./call-languages')") && fs.existsSync(path.join(__dirname, '..', 'server', 'call-languages.js')), 'call-core loads the Twilio language catalogue');
ok(fs.existsSync(path.join(__dirname, '..', 'server', 'call-core.js')), 'server/call-core.js exists');
// Veyra Mail UI + wiring (own domain only — never gmail.com / hotmail.com as sender)
for (const id of ['veyraMail', 'veyraMailState', 'veyraMailFrom', 'veyraMailTo', 'veyraMailSubject', 'veyraMailBody', 'veyraMailDraft', 'veyraMailSend', 'veyraMailNote', 'veyraMailLog', 'veyraMailRefresh', 'veyraMailClear']) {
  ok(html.includes(`id="${id}"`), `Veyra panel has #${id}`);
}
ok(html.includes('id="veyraMailTo" type="email"') && html.includes('veyra@northd.email'), 'mail card has email input + own-domain address');
ok(app.includes('function parseMailCommand') && app.includes('function sendVeyraMail') && app.includes('function draftMailMessage') && app.includes('function initVeyraMail'), 'app.js wires Veyra Mail helpers');
ok(app.includes("fetch('/api/mail'") && app.includes("fetch('/api/mail/status')") && app.includes("'/api/mail/clear'"), 'app.js wires Veyra Mail API');
ok(app.includes("MAIL_CONSUMER") && app.includes("domainError === 'consumer_domain'") && app.includes('never gmail.com or hotmail.com'), 'app.js refuses consumer domains as sender');
ok(app.includes("case 'mail': case 'email':") && app.includes("veyraConfirm(summary)"), 'app.js has /mail command + confirms before sending');
ok(css.includes('.vx-mail') && css.includes('.vx-mail-from') && css.includes('.vx-mail-log') && css.includes('.vx-mail-item'), 'veyra.css styles the mail card');
const mailCoreSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'mail-core.js'), 'utf8');
ok(fs.existsSync(path.join(__dirname, '..', 'server', 'mail-core.js')) && mailCoreSrc.includes("DEFAULT_DOMAIN = 'northd.email'") && mailCoreSrc.includes("'gmail.com'") && mailCoreSrc.includes("'hotmail.com'"), 'server/mail-core.js exists with own-domain default + consumer-domain blocklist');
// Persistent cloud computers UI + wiring
for (const id of ['cloudSavedSection', 'cloudNewName', 'cloudNewType', 'cloudNewComputer', 'cloudComputers', 'cloudPcCmd', 'cloudPcRun', 'cloudPcOut', 'cloudIsolation']) {
  ok(html.includes(`id="${id}"`), `computer panel has #${id}`);
}
for (const t of ['value="linux"', 'value="mac"', 'value="posix"', 'value="windows"']) ok(html.includes(t), `cloud computer type option ${t}`);
ok(app.includes('function cloudRefreshComputers') && app.includes('function cloudCreateComputer') && app.includes('function cloudStartComputer') && app.includes('function cloudStopComputer') && app.includes('function cloudDeleteComputer') && app.includes('function cloudRunInComputer') && app.includes('function initCloudComputers'), 'app.js wires persistent cloud computer helpers');
ok(app.includes("fetch('/api/cloud/computers'") && app.includes('/api/cloud/computers/${') , 'app.js calls cloud computers API');
ok(fs.existsSync(path.join(__dirname, '..', 'server', 'cloud-core.js')), 'server/cloud-core.js exists');
ok(!/<button[^>]*data-icon="[a-z]+"<\//.test(html), 'no malformed icon buttons in index.html');
const pix = fs.readFileSync(path.join(__dirname, '..', 'shared', 'pixel.js'), 'utf8');
ok(pix.includes("providerId: 'pollinations'"), 'Free model routes to pollinations provider');
console.log(`ui: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
