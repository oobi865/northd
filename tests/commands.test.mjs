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
const saveData = () => {};
const renderClickChat = () => {};
global.fetch = async (url, opts) => {
  if (url === '/api/cloud/run') return { ok: true, json: async () => ({ output: 'cmd-out', exitCode: 0 }) };
  if (url === '/api/cloud/vms') {
    if (opts && opts.method === 'POST') return { ok: true, status: 201, json: async () => ({ id: 'vm1', name: 'Linux 1', type: 'linux' }) };
    return { ok: true, json: async () => ({ vms: [{ id: 'vm1', name: 'Linux 1', type: 'linux', createdAt: 0 }] }) };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};
`;

const tests = `
const cases = [
  ['!help', true], ['/help', true], ['/clear', true], ['/model', true], ['/tier', true],
  ['/cloud', true], ['/summary', true], ['!vms', true], ['!types', true], ['!status', true],
  ['!run echo hi', true], ['!vm mac', true], ['!mac', true], ['!kill vm1', true],
  ['?what does this page say', true], ['?summary', true], ['plain natural language', false],
  ['/mail', true], ['!mail', true], ['/email', true],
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
console.log('commands: ' + pass + '/' + cases.length + ' passed');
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
