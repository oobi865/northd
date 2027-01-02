// Regression tests for NorthD UI: AI-apps data, new markup, logo asset/wiring.
// Run: node tests/ui.test.mjs
import fs from 'fs';
import path from 'path';

const __dirname = new URL('.', import.meta.url).pathname;
const app = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'index.html'), 'utf8');
const veyoraUi = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'veyora-ui.js'), 'utf8');

const polishJs = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'polish.js'), 'utf8');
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
for (const id of ['toolClickgpt', 'toolVeyora', 'aiAppsBtn', 'quickForm', 'quickInput', 'quickSettings', 'ntAiApps', 'ntBackgrounds']) {
  ok(html.includes(`id="${id}"`), `home/toolbar markup has #${id}`);
}
ok(html.includes('AhmadGPT'), 'home has AhmadGPT logo text');
ok(html.includes('id="ntSearchForm"'), 'home search form present');

// Toolbar contract + integration: verify the rendered controls have usable
// semantics and that each action is connected to the behavior it advertises.
const toolbar = html.match(/<div class="nd-tools"[\s\S]*?<\/div>/)?.[0] || '';
const toolbarButtons = [...toolbar.matchAll(/<button\b([^>]*)>/g)].map((m) => m[1]);
const toolbarIds = toolbarButtons.map((attrs) => attrs.match(/\bid="([^"]+)"/)?.[1]).filter(Boolean);
const toolbarActions = ['urlLinkBtn', 'extBtn', 'pageInfoBtn', 'screenShareBtn', 'shareBtn', 'copyBtn', 'editBtn', 'zoomBtn', 'downloadsBtn'];
ok(toolbarButtons.length === toolbarActions.length, `page-tools toolbar has ${toolbarActions.length} buttons (got ${toolbarButtons.length})`);
ok(new Set(toolbarIds).size === toolbarIds.length && toolbarActions.every((id) => toolbarIds.includes(id)), 'page-tools toolbar ids are unique and complete');
ok(toolbarButtons.every((attrs) => !/\btype="submit"/.test(attrs)) && toolbarButtons.some((attrs) => /\btype="button"/.test(attrs)), 'page-tools buttons are not submit controls');
ok(toolbarButtons.every((attrs) => /\baria-label="[^"]+"/.test(attrs) || /\btitle="[^"]+"/.test(attrs)), 'page-tools buttons expose an accessible name');

const functionBody = (name) => {
  const start = app.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const open = app.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(open, i + 1);
  }
  return '';
};
const toolbarInit = functionBody('initToolbar');
const toolbarBindings = {
  urlLinkBtn: 'openUrlPopover', extBtn: 'openExtensionsPanel', pageInfoBtn: 'openPageInfo',
  screenShareBtn: 'toggleScreenShare', shareBtn: 'shareCurrentPage', copyBtn: 'openCopyPopover',
  editBtn: 'toggleEditMode', downloadsBtn: 'openDownloads', chromeMenuBtn: 'openChromeMenu',
};
for (const [id, handler] of Object.entries(toolbarBindings)) {
  ok(new RegExp(`on\\('${id}',\\s*${handler}\\)`).test(toolbarInit), `toolbar #${id} invokes ${handler}`);
}
ok(/on\('zoomBtn',[\s\S]*?openPopover\(\$\('#zoomPopover'\)/.test(toolbarInit), 'zoom button opens the zoom controls');
ok(/on\('copyLinkOpt',[\s\S]*?copyLink\(\)[\s\S]*?closePopovers/.test(toolbarInit), 'copy-link action copies then closes its popover');
ok(/on\('editClose',[\s\S]*?closeEditMode\)/.test(toolbarInit) && /on\('editDownload',[\s\S]*?downloadEditedText/.test(toolbarInit), 'edit overlay actions close and download through their handlers');
ok(/data-ext-open[\s\S]*?const tab = makeTab\(\);[\s\S]*?tabs\.push\(tab\);[\s\S]*?activeTabId = tab\.id;[\s\S]*?loadUrl\(tab, ext\.url\);[\s\S]*?const omni/.test(toolbarInit) && !/makeNewTab\(\);\s*loadUrl\(activeTab\(\), ext\.url\)/.test(toolbarInit), 'custom shortcut opens a new tab directly without an about:blank render');
ok(/const path = typeof e\.composedPath === 'function' \? e\.composedPath\(\) : \[\][\s\S]*?if \(inside\) return;[\s\S]*?closePopovers\(\)/.test(toolbarInit), 'outside-click close uses composedPath after a popover re-render');
ok(functionBody('openBookmarks').includes("querySelectorAll('[data-close]').forEach") && functionBody('openHistory').includes("querySelectorAll('[data-close]').forEach"), 'Bookmarks and History footers bind every Close button');
ok(/recordDownload\(name, requestedUrl, new Blob\(\[text\]\)\.size, 'text', tab\.private\)/.test(functionBody('openReaderView')), 'reader download records the captured text with the source tab privacy');

const quickBody = functionBody('handleQuick');
ok(/switchSidebarTab\('clickgpt'\)/.test(quickBody) && /Commands run in ClickGPT/.test(quickBody), 'quick bar routes slash commands to ClickGPT');
ok(/lite\.duckduckgo\.com\/lite/.test(quickBody) && /makeTab\(\{ url, title:/.test(quickBody) && /activateTab\(t\.id\)/.test(quickBody), 'quick bar turns searches into a new active tab');
ok(/#toolClickgpt['\"]\)?\.addEventListener\('click',[\s\S]*?switchSidebarTab\('clickgpt'\)/.test(app), 'ClickGPT toolbar action opens its sidebar tab');
ok(/#toolVeyora['\"]\)?\.addEventListener\('click',[\s\S]*?switchSidebarTab\('veyora'\)/.test(app), 'Veyora toolbar action opens its sidebar tab');
ok(/#aiAppsBtn['\"]\)?\.addEventListener\('click',[\s\S]*?toggleAiPopover\(\$\('#aiAppsBtn'\)\)/.test(app), 'AI toolbar action toggles its popover and stops propagation');
ok(/#quickForm['\"]\)?\.addEventListener\('submit',[\s\S]*?preventDefault\(\)[\s\S]*?handleQuick\(\$\('#quickInput'\)\.value\)/.test(app), 'quick form submits through handleQuick without navigating the document');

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

ok(app.includes("sidebarTab: 'veyora'"), 'default sidebar tab is veyora');
ok(app.includes('switchSidebarTab(ui.sidebarTab)'), 'startup applies ui.sidebarTab');
ok(html.includes('data-side="veyora" class="active"') && !html.includes('data-side="clickgpt" class="active"'), 'Veyora tab active by default');
ok(html.includes('<section class="nd-panel active" id="panel-veyora">') && !html.includes('<section class="nd-panel active" id="panel-clickgpt">'), 'Veyora panel active by default');
const _ti = html.indexOf('id="toolClickgpt"'), _vi = html.indexOf('id="toolVeyora"');
const _seg = (_ti !== -1 && _vi !== -1) ? html.slice(_ti + 'id="toolClickgpt"'.length, _vi) : '';
ok(_ti !== -1 && _vi !== -1 && _ti < _vi && !_seg.includes('id="tool'), 'Veyora sits next to ClickGPT in the toolbar (no tool between)');

ok((html.match(/veyora-logo\.svg/g) || []).length >= 2, 'Veyora logo referenced in panel + toolbar');
const _svg = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'veyora-logo.svg'), 'utf8');
ok(_svg.startsWith('<svg') && _svg.includes('viewBox="0 0 24 24"') && (_svg.match(/<rect/g) || []).length > 200, 'veyora-logo.svg is a 24x24 pixel-art SVG');
ok(_svg.includes('#7b5cff') && _svg.includes('#3fd6c0'), 'veyora-logo.svg has purple V + cyan wing pixels');

// Veyora outgoing calls UI + wiring
for (const id of ['veyoraCall', 'veyoraCallState', 'veyoraCallTo', 'veyoraCallBtn', 'veyoraCallMessage', 'veyoraCallNote', 'veyoraCallLog', 'veyoraCallLang', 'veyoraCallVoice', 'veyoraCallDraft', 'veyoraCallRefresh', 'veyoraCallClear']) {
  ok(html.includes(`id="${id}"`), `Veyora panel has #${id}`);
}
ok(app.includes('function placeVeyoraCall') && app.includes("fetch('/api/calls'") && app.includes("fetch('/api/calls/status')") && app.includes("'/api/calls/end'"), 'app.js wires Veyora call API');
ok(app.includes('function parseCallCommand') && app.includes('callStatus') && app.includes('veyoraConfirm(summary)'), 'app.js parses /call + confirms before dialing');
ok(app.includes('initVeyoraCalls()'), 'app.js initializes Veyora call controls');
ok(html.includes('type="tel"') && html.includes('+966 50 123 4567'), 'call UI uses tel input with E.164 hint');
const css = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'veyora.css'), 'utf8');
ok(css.includes('.vx-calls') && css.includes('.vx-call-item') && css.includes('.vx-calls-tools') && css.includes('.vx-calls-foot'), 'veyora.css styles call block + tools/footer');
ok(app.includes('function draftCallMessage') && app.includes('function renderCallVoices') && app.includes('function syncLiveCalls') && app.includes("fetch('/api/calls/refresh'") && app.includes("fetch('/api/calls/clear'"), 'app.js wires voice presets, AI draft, live refresh + clear');
ok(html.includes('id="veyoraCallLang"') && html.includes('id="veyoraCallVoice"') && app.includes('callLanguages'), 'call UI has language + voice selectors wired to the Twilio catalogue');
ok(app.includes("sel.disabled = true") && app.includes("'<option value=\"auto\">Voice · Auto (match the message)</option>'"), 'voice selector disables cleanly when language is Auto');
const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'call-core.js'), 'utf8');
ok(coreSrc.includes("require('./call-languages')") && fs.existsSync(path.join(__dirname, '..', 'server', 'call-languages.js')), 'call-core loads the Twilio language catalogue');
ok(fs.existsSync(path.join(__dirname, '..', 'server', 'call-core.js')), 'server/call-core.js exists');
// Veyora Mail UI + wiring (own domain only — never gmail.com / hotmail.com as sender)
for (const id of ['veyoraMail', 'veyoraMailState', 'veyoraMailFrom', 'veyoraMailTo', 'veyoraMailSubject', 'veyoraMailBody', 'veyoraMailDraft', 'veyoraMailSend', 'veyoraMailNote', 'veyoraMailLog', 'veyoraMailRefresh', 'veyoraMailClear']) {
  ok(html.includes(`id="${id}"`), `Veyora panel has #${id}`);
}
ok(html.includes('id="veyoraMailTo" type="email"') && html.includes('veyora@northd.email'), 'mail card has email input + own-domain address');
ok(app.includes('function parseMailCommand') && app.includes('function sendVeyoraMail') && app.includes('function draftMailMessage') && app.includes('function initVeyoraMail'), 'app.js wires Veyora Mail helpers');
ok(app.includes("fetch('/api/mail'") && app.includes("fetch('/api/mail/status')") && app.includes("'/api/mail/clear'"), 'app.js wires Veyora Mail API');
ok(app.includes("MAIL_CONSUMER") && app.includes("domainError === 'consumer_domain'") && app.includes('never gmail.com or hotmail.com'), 'app.js refuses consumer domains as sender');
ok(app.includes("case 'mail': case 'email':") && app.includes("veyoraConfirm(summary)"), 'app.js has /mail command + confirms before sending');
ok(css.includes('.vx-mail') && css.includes('.vx-mail-from') && css.includes('.vx-mail-log') && css.includes('.vx-mail-item'), 'veyora.css styles the mail card');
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
// Veyora agents: people (and Veyora) create their own agents
for (const id of ['veyoraAgentBar', 'veyoraAgentSelect', 'veyoraEditAgent', 'veyoraNewAgent']) ok(html.includes(`id="${id}"`), `Veyora panel has #${id}`);
ok(app.includes('async function createVeyoraAgent') && app.includes('async function deleteVeyoraAgent') && app.includes('function openVeyoraAgent') && app.includes('function agentCreatorLine'), 'app.js wires create/edit/delete Veyora agents');
ok(app.includes("fetch('/api/veyora/agents', { method: 'POST'") && app.includes("method: 'DELETE'") && app.includes("fetch('/api/veyora/agents/"), 'app.js calls the agents API for create + delete');
ok(app.includes('async function clickAgentCommand') && app.includes('function parseAgentSpec') && app.includes('function parseAgentCommand') && app.includes('async function createAgentFromTask'), 'app.js has /agent commands + task-box agent creation');
ok(app.includes("name === 'agent' || name === 'agents' || name === 'newagent'") && app.includes('/agent create <name> | <persona>') && app.includes('!agents'), 'help + dispatcher include agent commands');
ok(app.includes("creator: 'veyora'") && app.includes('Veyora created the agent'), 'Veyora creates agents with creator=veyora');
ok(css.includes('.vx-agentbar') && css.includes('.vx-agentbar select'), 'veyora.css styles the visible agent bar');
ok(veyoraUi.includes("var bar = el('div', 'vx-agentbar')") && veyoraUi.includes("panel.insertBefore(bar, head.nextSibling)"), 'veyora-ui.js keeps the agent bar visible under the header');
ok(fs.existsSync(path.join(__dirname, '..', 'server', 'agent-core.js')), 'server/agent-core.js exists');
// Real Veyora number + WhatsApp
for (const id of ['veyoraWhatsAppBtn', 'veyoraWhatsAppNote', 'veyoraNumbers', 'veyoraNumState', 'veyoraNumNote', 'veyoraNumCountry', 'veyoraNumArea', 'veyoraNumSearch', 'veyoraNumList', 'veyoraNumOwned']) ok(html.includes(`id="${id}"`), `Veyora call card has #${id}`);
ok(html.includes('value="SA"') && html.includes('value="US"') && html.includes('value="GB"'), 'number search offers countries incl. Saudi Arabia');
ok(app.includes('async function searchVeyoraNumbers') && app.includes('async function buyVeyoraNumber') && app.includes('async function releaseVeyoraNumber') && app.includes('async function sendVeyoraWhatsApp') && app.includes('function initVeyoraNumbers'), 'app.js wires number search/buy/release + WhatsApp');
ok(app.includes("fetch('/api/calls/numbers/search'") && app.includes("fetch('/api/calls/numbers/buy'") && app.includes("fetch('/api/calls/numbers/release'") && app.includes("fetch('/api/calls/numbers')") && app.includes("fetch('/api/whatsapp/preview'") && app.includes("fetch('/api/whatsapp/send'"), 'app.js calls numbers + WhatsApp endpoints');
ok(app.includes('function parseWhatsAppCommand') && app.includes('function clickNumbersCommand') && app.includes('function clickWhatsAppCommand') && app.includes('/whatsapp <number> <message>') && app.includes('!number'), 'app.js has /number and /whatsapp commands + task parsing');
ok(app.includes("veyoraConfirm(summary, 'Buy number')") && app.includes("veyoraConfirm(summary, preview.apiConfigured ? 'Send on WhatsApp' : 'Open WhatsApp')"), 'buying a number and sending WhatsApp both confirm first');
ok(css.includes('.vx-num') && css.includes('.vx-calls-wa') && css.includes('.vx-num-item'), 'veyora.css styles the numbers + WhatsApp controls');
const callCoreSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'call-core.js'), 'utf8');
ok(callCoreSrc.includes('searchAvailableNumbers') && callCoreSrc.includes('buyNumber') && callCoreSrc.includes('releaseNumber') && callCoreSrc.includes('whatsappLink') && callCoreSrc.includes('sendWhatsApp'), 'call-core.js provisions real numbers + WhatsApp');
ok(!/<button[^>]*data-icon="[a-z]+"<\//.test(html), 'no malformed icon buttons in index.html');
const pix = fs.readFileSync(path.join(__dirname, '..', 'shared', 'pixel.js'), 'utf8');
ok(pix.includes("providerId: 'pollinations'"), 'Free model routes to pollinations provider');
// Wave 5 follow-ups: selected Veyora agent persists; Veyora's computer re-attaches the caret after a run clears the screen.
ok(app.includes("localStorage.getItem('northd.veyoraAgent')") && app.includes("localStorage.setItem('northd.veyoraAgent', currentAgent)"), 'selected Veyora agent is remembered across reloads');
ok(app.includes("localStorage.getItem('northd.veyoraAgent') || localStorage.getItem('northd.veyraAgent')") && app.includes("savedRaw === 'veyra' ? 'veyora' : savedRaw"), 'the pre-rename agent key + id still load when the new key is empty');
ok(polishJs.includes("if (caret.parentNode !== screen) screen.appendChild(caret);"), 'computer screen re-attaches caret before inserting lines');

// Wave 6: Twilio billing / account problems are shown, not just "Twilio needed".
for (const id of ['veyoraCallProblem', 'veyoraNumHealth']) ok(html.includes(`id="${id}"`), `Twilio problem box #${id} exists`);
ok(css.includes('.vx-calls-problem') && css.includes('.vx-num-health') && css.includes('.is-warning') && css.includes('Twilio billing / account problem box'), 'veyora.css styles Twilio problem boxes (error + warning)');
ok(app.includes('function twilioIssueOf(') && app.includes('function twilioIssueText(') && app.includes('function twilioIssueHtml('), 'app.js has shared Twilio issue helpers');
ok(app.includes('data.billing || (data.health && data.health.issue)') && app.includes('err?.payload || err'), 'Twilio issues are read from error payloads and health');
ok(app.includes("status.health = health") === false && app.includes("health: data.health || null") && app.includes("problem: data.problem || null") && app.includes("healthy: data.healthy !== false"), 'call status captures health, problem and healthy');
ok(app.includes("const res = force ? await fetch('/api/calls/numbers?refresh=1') : await fetch('/api/calls/numbers')") && app.includes('health: data.health || null'), 'numbers status refreshes health with ?refresh=1');
ok(app.includes("probEl.className = 'vx-calls-problem'") && app.includes("healthEl.className = 'vx-num-health'"), 'renderCallStatus + renderNumbers paint the problem boxes');
ok(app.includes("'Twilio needed'") && app.includes("issue.title") && app.includes("Open Twilio Console"), 'UI shows issue title, fix and console link');
ok(app.includes("searchBtn.disabled = !usable") && app.includes("issue.warning !== true"), 'search is disabled for hard Twilio problems but allowed for trial/low-balance warnings');
ok(app.includes("twilioIssueText(iss)") && app.includes('refreshNumbersStatus(true)') && app.includes('refreshCallStatus(true)'), 'provider errors show the diagnosis and refresh the banner');
ok(app.includes("details.addEventListener('toggle'") , 'opening the numbers section refreshes Twilio health');
// ---- Wave 7: read aloud, approvals, routines, skills ----
const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'server.js'), 'utf8');
const routineCoreSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'routine-core.js'), 'utf8');
const skillCoreSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'skill-core.js'), 'utf8');
const approvalCoreSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'approval-core.js'), 'utf8');
for (const id of ['veyoraReadAloud', 'veyoraApprovals', 'veyoraApprovalState', 'veyoraApprovalRules', 'veyoraApprovalList', 'veyoraRoutines', 'veyoraRoutineState', 'veyoraRoutineList', 'veyoraRoutineNew', 'veyoraRoutineRefresh']) ok(html.includes(`id="${id}"`), `Veyora panel has #${id}`);
ok(app.includes("initVeyoraOps();") && app.includes('function initVeyoraOps()'), 'initVeyoraOps is defined and called from init');
ok(app.includes("fetch('/api/veyora/approvals')") && app.includes("fetch('/api/veyora/approvals/rules'") && app.includes('/api/veyora/approvals/${encodeURIComponent(id)}/${decision}'), 'app.js talks to the approvals API (list, rules, approve/deny)');
ok(app.includes("fetch('/api/veyora/routines')") && app.includes("'/api/veyora/routines'") && app.includes('/api/veyora/routines/${encodeURIComponent(id)}/run') && app.includes('/api/veyora/routines/${encodeURIComponent(cur.id)}/update'), 'app.js talks to the routines API (list, create, update, run, delete)');
ok(app.includes("fetch('/api/veyora/skills?agent='") && app.includes("fetch('/api/veyora/skills', { method: 'POST'") && app.includes("fetch('/api/veyora/skills/' + encodeURIComponent(del.dataset.skillDel)"), 'app.js talks to the skills API (list, add, delete)');
ok(app.includes('approval_required') && app.includes('function noteApprovalQueued') && app.includes('noteApprovalQueued(err.payload'), '428 approval_required replies queue into the Approvals panel (calls + mail)');
ok(app.includes("if (res.status === 428 && data.code === 'approval_required')"), 'WhatsApp send + cloud computer runs also hand 428 to the approval queue');
ok(app.includes("if (data.code === 'approval_required') { noteApprovalQueued(data); return; }"), 'buy/release number hand 428 to the approval queue');
ok(app.includes("if (res.status === 428 && data && data.code === 'approval_required')"), 'cloud run command + streamed run show the queued message');
ok(app.includes('speechSynthesis') && app.includes('SpeechSynthesisUtterance') && app.includes('function speakVeyora') && app.includes('stopVeyoraSpeech()'), 'read aloud uses the browser speech synthesis and stops on a new run');
ok(app.includes("$('#veyoraReadAloud')") && app.includes('veyoraSpeakableText()'), 'the Read aloud button reads #veyoraOutput');
ok(app.includes('APPROVAL_LABELS') && app.includes("data-approval-rule=") && app.includes("data-approval-approve=") && app.includes("data-approval-deny="), 'approval rules + pending cards render with controls');
ok(app.includes('function openRoutineModal') && app.includes('function renderRoutines') && app.includes('function refreshRoutines') && app.includes('function runRoutineNow') && app.includes('function toggleRoutine') && app.includes('function deleteRoutine'), 'routine UI functions exist');
ok(app.includes('id="rtName"') && app.includes('id="rtPrompt"') && app.includes('id="rtFreq"') && app.includes('id="rtTime"') && app.includes('id="rtWeekday"') && app.includes('id="rtEvery"') && app.includes('id="rtAgent"') && app.includes('id="rtSkill"') && app.includes('id="rtDeliver"') && app.includes('id="rtDeliverTo"') && app.includes('id="rtEnabled"') && app.includes('id="rtSave"'), 'routine modal has every field');
ok(app.includes('ROUTINE_DAYS') && app.includes('Every ${Number(r.everyMinutes) || 60} min') && app.includes('Daily at ${r.time'), 'routine cards describe their schedule');
ok(app.includes('function approvalDoneText') && app.includes('function approvalFailText') && app.includes('callErrorText({ code: r.code') && app.includes('mailErrorText({ code: r.code'), 'approving an action reports its real result (including Twilio + mail diagnoses)');
ok(app.includes('id="veSkills"') && app.includes('id="veSkillList"') && app.includes('id="veSkillName"') && app.includes('id="veSkillDesc"') && app.includes('id="veSkillSteps"') && app.includes('id="veSkillAdd"'), 'agent editor has the skills section');
ok(app.includes('function bindAgentSkills') && app.includes('function loadAgentSkills') && app.includes('bindAgentSkills(backdrop)'), 'skills load and bind inside the agent editor');
ok(app.includes('function veyoraSkillsPrompt') && app.includes('veyoraSkillsText') && app.includes('Skills (saved procedures for this agent; follow them when they apply):'), 'Veyora run prompt includes the agent skills block');
ok(app.includes('function vxAgo') && app.includes('data-routine-run=') && app.includes('data-routine-edit=') && app.includes('data-routine-toggle=') && app.includes('data-routine-del='), 'routine cards have run/edit/pause/delete buttons');
ok(css.includes('/* Veyora routines, approvals and skills (Wave 7) */') && css.includes('.vx-approvals') && css.includes('.vx-approval-rule') && css.includes('.vx-approval-item') && css.includes('.vx-routines') && css.includes('.vx-routine-item') && css.includes('.vx-skill-item') && css.includes('.vx-rt-grid'), 'veyora.css styles read aloud, approvals, routines and skills');
ok(serverSrc.includes('function runVeyoraRoutine') && serverSrc.includes('function executeApproval') && serverSrc.includes('function queueApproval') && serverSrc.includes('function startRoutineRunner'), 'server wires routines, approvals and the runner');
ok(serverSrc.includes("'/api/veyora/routines'") && serverSrc.includes("'/api/veyora/skills'") && serverSrc.includes("'/api/veyora/approvals'") && serverSrc.includes("'/api/veyora/approvals/rules'"), 'server exposes the routines, skills and approvals routes');
ok(serverSrc.includes('ApprovalCore.needsApproval(DATA_DIR, ') && serverSrc.includes("queueApproval(res, 'call'") && serverSrc.includes("queueApproval(res, 'mail'") && serverSrc.includes("queueApproval(res, 'whatsapp'") && serverSrc.includes("queueApproval(res, 'buy_number'") && serverSrc.includes("queueApproval(res, 'release_number'") && serverSrc.includes("queueApproval(res, 'shell'"), 'every side-effect action passes through the approval gate');
ok(serverSrc.includes('const chatAgent = typeof body.agent') && serverSrc.includes('veyoraSystemPromptFor(chatAgent)'), '/api/chat can run as a specific agent');
ok(routineCoreSrc.includes('function due(') && routineCoreSrc.includes('function markRun(') && routineCoreSrc.includes('function nextRun(') && skillCoreSrc.includes('function promptFor(') && approvalCoreSrc.includes('function needsApproval(') && approvalCoreSrc.includes('PENDING_TTL_MS'), 'new server cores export their key functions');
// Schedule modal regression: #schTimeWrap must exist in the modal markup and
// every querySelector('#id') in app.js must resolve to an id rendered somewhere.
ok(app.includes("'<div id=\"schTimeWrap\"><label class=\"label\">Time</label>"), 'schedule modal wraps the time input in #schTimeWrap');
const allIds = new Set();
for (const mm of (html + '\n' + app + '\n' + veyoraUi + '\n' + polishJs).matchAll(/id="([A-Za-z0-9_-]+)"/g)) allIds.add(mm[1]);
const qRefs = [...app.matchAll(/querySelector\('#([A-Za-z0-9_-]+)'\)/g)].map((x) => x[1]);
const missingIds = [...new Set(qRefs)].filter((id) => !allIds.has(id));
ok(missingIds.length === 0, `every querySelector('#id') resolves to markup (missing: ${missingIds.join(', ') || 'none'})`);
const mulberryDefs = (app.match(/function mulberry32\(/g) || []).length;
ok(mulberryDefs === 1, `mulberry32 is defined exactly once (got ${mulberryDefs})`);
// Calls: sounds (WebAudio cues + toggle) and per-agent call voice in the agent editor.
ok(html.includes('id="veyoraCallSound"') && app.includes("$('#veyoraCallSound')") && app.includes("localStorage.setItem('northd.callSound'"), 'call panel has a persistent Sounds on/off toggle');
ok(app.includes('function playCallSound') && app.includes('function stopCallRing') && app.includes('function callBeep') && app.includes('AudioContext') && app.includes("kind === 'ring'") && app.includes("kind === 'dial'") && app.includes("kind === 'err'"), 'call sounds synthesize dial, ring, answer, end and error cues with WebAudio');
ok(app.includes("playCallSound('dial')") && app.includes("playCallSound('ring')") && app.includes("playCallSound('answer')") && app.includes("playCallSound('end')") && app.includes("playCallSound('err')") && app.includes('function noteCallSounds'), 'call flows trigger sounds: dial, ring while queued, answer on in-progress, end on completion, error on failure');
ok(app.includes('function allCallVoices') && app.includes('function applyAgentCallPrefs') && app.includes('function agentCallPrefs') && app.includes('callLanguages.map((l) => ({ code: l.code'), 'voice picker lists every catalogue voice when language is Auto and follows the agent call prefs');
ok(app.includes('id="veCallLang"') && app.includes('id="veCallVoice"') && app.includes("'/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice, language }) }") && app.includes('saveAgentCallPrefs'), 'agent editor has call voice + language pickers saved to the agent');
ok(app.includes('refreshCallStatus().then(() => applyAgentCallPrefs())') && app.includes('refreshAgentSelect(); applyAgentCallPrefs();'), 'agent call voice is applied when the page loads and when switching agents');
console.log(`ui: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
