// Tests the real ClickGPT command dispatcher from NorthD/app.js.
// Run: node tests/commands.test.mjs
import fs from 'fs';
import path from 'path';

const __dirname = new URL('.', import.meta.url).pathname;
const app = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'app.js'), 'utf8');
const start = app.indexOf('  /* ---------- ClickGPT commands: / ? ! ---------- */');
const end = app.indexOf('  async function sendClick(');
if (start < 0 || end < 0 || end <= start) {
  console.error('Could not locate the command dispatcher in NorthD/app.js');
  process.exit(1);
}
// Dedent the block so it can be concatenated at module scope.
const block = app.slice(start, end)
  .split('\n')
  .map((l) => (l.startsWith('  ') ? l.slice(2) : l))
  .join('\n');

const stubs = `
const __out = [];
const __state = { vms: [], types: [] };
const appendClick = (m) => __out.push(m);
const cloudState = __state;
const cloudRefreshVms = async () => {};
const cloudRefreshTypes = async () => {};
const cloudKillVm = async (id) => { __state.vms = __state.vms.filter((v) => v.id !== id); };
const cloudAttachVm = () => {};
const switchSidebarTab = (t) => __out.push({ ui: t });
const summarizeCurrentPage = () => __out.push({ summary: true });
const openSettings = () => __out.push({ settings: true });
const tier = () => ({ name: 'Pro', requests: 400 });
const clickModel = () => ({ name: 'Test Model' });
const P = { modelById: () => ({ name: 'Test Model' }), fetchPage: async () => ({ title: 'T', url: 'http://x', text: 'body '.repeat(1000) }), chat: async () => 'ANSWER', esc: (s) => String(s) };
const activeTab = () => ({ url: 'http://example.com', newtab: false });
const errorText = (e) => 'ERR:' + ((e && e.message) || e);
const data = { clickChat: [] };
const __created = [];
const refreshVeyoraAgents = async (id) => { __created.push(id); };
const normalizeCallPhone = (v) => { let s = String(v || '').trim().split(/[\\s().-]+/).join(''); if (s.startsWith('00')) s = '+' + s.slice(2); return /^\\+[1-9][0-9]{7,14}$/.test(s) ? s : ''; };
const saveData = () => {};
const renderClickChat = () => {};
global.fetch = async (url, opts) => {
  if (url === '/api/whatsapp/preview') {
    const body = JSON.parse((opts && opts.body) || '{}');
    return { ok: true, json: async () => ({ ok: true, to: body.to, toMasked: '+96••••••4567', message: body.message, link: 'https://wa.me/966501234567?text=hi', apiConfigured: false }) };
  }
  if (url === '/api/veyora/agents') {
    if (opts && opts.method === 'POST') {
      const body = JSON.parse(opts.body || '{}');
      if (body.name === 'Tutor') return { ok: true, status: 201, json: async () => ({ ok: true, id: 'tutor', agent: { id: 'tutor', name: 'Tutor', description: body.description, creator: 'user' } }) };
      return { ok: true, status: 201, json: async () => ({ ok: true, id: 'new-agent', agent: { id: 'new-agent', name: body.name, creator: 'user' } }) };
    }
    return { ok: true, json: async () => ([{ id: 'veyora', name: 'Veyora', builtin: true }, { id: 'scout', name: 'Scout', builtin: true }, { id: 'tutor', name: 'Tutor', builtin: false, creator: 'user', description: 'Patient math tutor' }]) };
  }
  if (url === '/api/cloud/run') return { ok: true, json: async () => ({ output: 'cmd-out', exitCode: 0 }) };
  if (url === '/api/cloud/vms') {
    if (opts && opts.method === 'POST') return { ok: true, status: 201, json: async () => ({ id: 'vm1', name: 'Linux 1', type: 'linux' }) };
    return { ok: true, json: async () => ({ vms: [{ id: 'vm1', name: 'Linux 1', type: 'linux', createdAt: 0 }] }) };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};
import * as __FS from 'node:fs';
const __APP_PATH = ${JSON.stringify(path.join(__dirname, '..', 'NorthD', 'app.js'))};
`;

const tests = `
const cases = [
  ['!help', true], ['/help', true], ['/clear', true], ['/model', true], ['/tier', true],
  ['/cloud', true], ['/summary', true], ['!vms', true], ['!types', true], ['!status', true],
  ['!run echo hi', true], ['!vm mac', true], ['!mac', true], ['!kill vm1', true],
  ['?what does this page say', true], ['?summary', true], ['plain natural language', false],
  ['/mail', true], ['!mail', true], ['/email', true],
  ['/agents', true], ['!agents', true], ['/agent list', true],
  ['/agent create Tutor | Patient math tutor', true], ['!agent create Writer | Short, clear drafts', true],
  ['/agent create', true], ['!newagent Editor | Tightens every sentence', true],
  ['/number', true], ['!number', true], ['/whatsapp +966501234567 hello there', true], ['/whatsapp', true],
];
let pass = 0, fail = 0;
for (const [input, expectHandled] of cases) {
  __out.length = 0;
  __state.vms = [{ id: 'vm1', name: 'Linux 1', type: 'linux', createdAt: 0 }];
  __state.types = [
    { id: 'linux', label: 'Linux server', shell: 'bash', available: true },
    { id: 'windows', label: 'Windows Server', shell: 'powershell', available: false },
  ];
  await handleChatCommand(input);
  const handled = __out.length > 0;
  if (handled === expectHandled) pass++;
  else { fail++; console.log('FAIL', JSON.stringify(input), 'expected=', expectHandled, 'out=', __out.length); }
}
// Agent command behavior (not just handled): creates + selects + reports.
__out.length = 0; __created.length = 0;
await handleChatCommand('/agent create Tutor | Patient math tutor who asks one question at a time.');
const createdText = __out.map((m) => m.content || '').join('\\n');
if (__created[0] === 'tutor' && /Created Veyora agent/.test(createdText) && /Tutor/.test(createdText)) pass++;
else { fail++; console.log('FAIL /agent create selects + reports', createdText, __created); }
__out.length = 0;
await handleChatCommand('/agents');
const listText = __out.map((m) => m.content || '').join('\\n');
if (/Veyora/.test(listText) && /Tutor \\(tutor\\)/.test(listText) && /yours/.test(listText) && /built-in/.test(listText)) pass++;
else { fail++; console.log('FAIL /agents lists roster', listText); }
__out.length = 0;
await handleChatCommand('/agent create');
if (/Usage: \\/agent create/.test(__out.map((m) => m.content || '').join('\\n'))) pass++;
else { fail++; console.log('FAIL /agent create without a name shows usage', __out); }
// /number opens the Veyora tab; /whatsapp opens a wa.me link with the message ready.
__out.length = 0;
await handleChatCommand('/number');
const numText = __out.map((m) => m.content || '').join('\\n');
if (__out.some((m) => m.ui === 'veyora') && /Your Veyora number/.test(numText)) pass++;
else { fail++; console.log('FAIL /number opens the numbers section', __out); }
__out.length = 0;
await handleChatCommand('/whatsapp +966501234567 hello there');
const waText = __out.map((m) => m.content || '').join('\\n');
if (/https:\\/\\/wa\\.me\\/966501234567\\?text=hi/.test(waText) && /Opened WhatsApp/.test(waText)) pass++;
else { fail++; console.log('FAIL /whatsapp reports the wa.me link', waText); }
__out.length = 0;
await handleChatCommand('/whatsapp');
if (/Usage: \\/whatsapp/.test(__out.map((m) => m.content || '').join('\\n'))) pass++;
else { fail++; console.log('FAIL /whatsapp without number shows usage', __out); }
// Task-box parsers extracted from app.js: natural-language agent creation and WhatsApp.
const __appSrc = __FS.readFileSync(__APP_PATH, 'utf8');
const __sliceFn = (name, nextName) => { const a = __appSrc.indexOf('  function ' + name + '('); const b = __appSrc.indexOf('  ' + nextName, a); if (a < 0 || b < 0) throw new Error('missing ' + name); return __appSrc.slice(a, b); };
const __agentFn = new Function('parseAgentSpec', __sliceFn('parseAgentCommand', 'function callErrorText') + '; return parseAgentCommand;')(parseAgentSpec);
const __waFn = new Function('normalizeCallPhone', __sliceFn('parseWhatsAppCommand', 'function parseAgentCommand') + '; return parseWhatsAppCommand;')(normalizeCallPhone);
const __ag1 = __agentFn('create an agent named Coach that helps with goals');
if (__ag1 && __ag1.name === 'Coach' && __ag1.id === 'coach' && __ag1.persona === 'helps with goals') pass++;
else { fail++; console.log('FAIL natural agent create (named … that …)', __ag1); }
const __ag2 = __agentFn('make me a veyora agent called Tutor for algebra');
if (__ag2 && __ag2.name === 'Tutor' && __ag2.persona === 'algebra') pass++;
else { fail++; console.log('FAIL natural agent create (called … for …)', __ag2); }
const __ag3 = __agentFn('create an agent named "Fact Checker" who verifies claims');
if (__ag3 && __ag3.name === 'Fact Checker' && __ag3.id === 'fact-checker' && __ag3.persona === 'verifies claims') pass++;
else { fail++; console.log('FAIL natural agent create (quoted name)', __ag3); }
const __ag4 = __agentFn('/agent create Writer | Short, clear drafts');
if (__ag4 && __ag4.name === 'Writer' && __ag4.persona === 'Short, clear drafts') pass++;
else { fail++; console.log('FAIL /agent create task-box form', __ag4); }
if (__agentFn('create an agent that writes poems') === null && __agentFn('what is the weather') === null) pass++;
else { fail++; console.log('FAIL nameless agent phrases are not commands'); }
const __wa1 = __waFn('whatsapp +966 50 123 4567 hello there');
if (__wa1 && __wa1.to === '+966501234567' && __wa1.message === 'hello there') pass++;
else { fail++; console.log('FAIL natural whatsapp parse', __wa1); }
const __wa2 = __waFn('/whatsapp +966501234567 hello there');
if (__wa2 && __wa2.to === '+966501234567' && __wa2.message === 'hello there') pass++;
else { fail++; console.log('FAIL /whatsapp task-box parse', __wa2); }
if (__waFn('/whatsapp') && __waFn('/whatsapp').malformed === true) pass++;
else { fail++; console.log('FAIL /whatsapp without number is malformed'); }
if (__waFn('call +966501234567 hi there') === null) pass++;
else { fail++; console.log('FAIL call phrase is not a whatsapp command'); }
const total = cases.length + 6 + 9;
console.log('commands: ' + pass + '/' + total + ' passed');
if (fail) process.exit(1);
`;

// Stubs are declared with const; block declares the dispatcher as a function
// declaration, which hoists, so concatenation works in module scope.
const harness = stubs + "\n" + block + "\n" + tests;
const tmp = path.join(__dirname, '.tmp-run.mjs');
fs.writeFileSync(tmp, harness);
const { execFileSync } = await import('node:child_process');
try {
  const out = execFileSync(process.execPath, [tmp], { encoding: 'utf8' });
  process.stdout.write(out);
} catch (err) {
  process.stderr.write(String(err.stderr || err));
  process.exit(1);
} finally {
  try { fs.unlinkSync(tmp); } catch {}
}
