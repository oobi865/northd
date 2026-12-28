// End-to-end tests for the cloud workspace + destructive-command guard.
// Spawns a temporary server on an isolated port/workspace, runs HTTP assertions,
// then cleans up. Run: node tests/server_endpoints.test.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const __dirname = new URL('.', import.meta.url).pathname;
const server = path.join(__dirname, '..', 'server', 'server.js');
const WORKSPACE = fs.mkdtempSync(path.join(os.tmpdir(), 'northd-ws-'));
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;

const proc = spawn(process.execPath, [server], {
  env: {
    ...process.env,
    PORT: String(PORT),
    NORTHD_WORKSPACE: WORKSPACE,
    NORTHD_DATA_DIR: path.join(WORKSPACE, 'data'),
    // Force the unconfigured-calling path even if the developer has Twilio vars set.
    TWILIO_ACCOUNT_SID: '',
    TWILIO_AUTH_TOKEN: '',
    TWILIO_FROM_NUMBER: '',
    TWILIO_API_KEY: '',
    TWILIO_API_SECRET: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverErr = '';
proc.stderr.on('data', (d) => { serverErr += d; });

function waitForServer(timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function attempt() {
      const req = http.get(`${BASE}/api/cloud/types`, (res) => { res.resume(); resolve(); });
      req.on('error', () => {
        if (Date.now() - t0 > timeoutMs) reject(new Error('server did not start: ' + serverErr));
        else setTimeout(attempt, 100);
      });
    })();
  });
}

function post(p, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request(`${BASE}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, length: Buffer.byteLength(body) }, (res) => {
      let data = ''; res.on('data', (c) => data += c); res.on('end', () => resolve({ status: res.statusCode, json: safeJson(data) }));
    });
    req.on('error', reject); req.write(body); req.end();
  });
}
function get(p) {
  return new Promise((resolve, reject) => {
    http.get(`${BASE}${p}`, (res) => { let d = ''; res.on('data', (c) => d += c); res.on('end', () => resolve({ status: res.statusCode, json: safeJson(d) })); }).on('error', reject);
  });
}
function getRaw(p) {
  return new Promise((resolve, reject) => {
    http.get(`${BASE}${p}`, (res) => {
      let d = ''; res.on('data', (c) => d += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: d }));
    }).on('error', reject);
  });
}
function safeJson(s) { try { return JSON.parse(s); } catch { return {}; } }

let pass = 0, fail = 0;
const eq = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };

try {
  await waitForServer();

  const r1 = await post('/api/cloud/run', { command: 'rm -rf /tmp/northd_guard_test' });
  eq(r1.json.dangerous === true, 'destructive refused without confirm', r1.json);
  eq(!fs.existsSync('/tmp/northd_guard_test'), 'destructive did not execute');

  fs.writeFileSync('/tmp/northd_guard_test', 'x');
  const r2 = await post('/api/cloud/run', { command: 'rm -rf /tmp/northd_guard_test', confirm: true });
  eq(r2.status === 200 && !fs.existsSync('/tmp/northd_guard_test'), 'destructive runs with confirm', r2.json);

  const r3 = await post('/api/cloud/run', { command: 'echo ok' });
  eq(r3.status === 200 && r3.json.exitCode === 0, 'non-destructive runs one-shot', r3.json);

  const w = await post('/api/cloud/file', { path: '__test__.txt', content: 'alpha\nbeta\n' });
  eq(w.status === 200 && w.json.ok, 'workspace write ok', w.json);
  const rd = await get('/api/cloud/file?path=__test__.txt');
  eq(rd.json.content === 'alpha\nbeta\n', 'workspace read ok', rd.json);
  const ls = await get('/api/cloud/files?path=.');
  eq((ls.json.entries || []).some((e) => e.name === '__test__.txt'), 'workspace list ok', ls.json);
  const tr = await post('/api/cloud/file', { path: '../../etc/passwd', content: 'pwn' });
  eq(tr.status === 400 && /escapes/i.test(tr.json.error || ''), 'path traversal blocked', tr);

  // diff on overwrite
  const w2 = await post('/api/cloud/file', { path: '__test__.txt', content: 'alpha\nBETA\n' });
  eq(w2.json.diff && w2.json.diff.added === 1 && w2.json.diff.removed === 1, 'overwrite produces a diff', w2.json.diff);
  // run-in-fresh-computer (/api/cloud/run-vm)
  const vm1 = await post('/api/cloud/run-vm', { type: 'linux', command: 'echo fresh-ok; exit 0' });
  eq(vm1.status === 200 && /fresh-ok/.test(vm1.json.output || '') && vm1.json.exitCode === 0, 'run-vm linux output + exit 0', vm1.json);

  const vm2 = await post('/api/cloud/run-vm', { type: 'linux', command: 'exit 7' });
  eq(vm2.json.exitCode === 7, 'run-vm propagates exit code 7', vm2.json);

  const vm3 = await post('/api/cloud/run-vm', { type: 'mac', command: 'echo mac-ok' });
  if (vm3.status === 200) eq(/mac-ok/.test(vm3.json.output || '') && vm3.json.exitCode === 0, 'run-vm mac (zsh) runs', vm3.json);
  else eq(vm3.status === 409, 'run-vm mac gracefully rejected if zsh missing', vm3.json);

  const vm4 = await post('/api/cloud/run-vm', { type: 'linux', command: 'rm -rf /tmp/nd_guard_test2' });
  eq(vm4.json.dangerous === true, 'run-vm destructive guarded without confirm', vm4.json);
  fs.writeFileSync('/tmp/nd_guard_test2', 'x');
  const vm5 = await post('/api/cloud/run-vm', { type: 'linux', command: 'rm -rf /tmp/nd_guard_test2', confirm: true });
  eq(vm5.status === 200 && !fs.existsSync('/tmp/nd_guard_test2'), 'run-vm destructive runs with confirm', vm5.json);

  const vmW = await post('/api/cloud/run-vm', { type: 'windows', command: 'dir' });
  eq(vmW.status === 409, 'run-vm windows rejected (no powershell)', vmW.json);

  const vmE = await post('/api/cloud/run-vm', { type: 'linux', command: '   ' });
  eq(vmE.status === 400, 'run-vm empty command 400', vmE.json);

  const types = await get('/api/cloud/types');
  eq((types.json.types || []).some((t) => t.id === 'posix' && t.shell === 'sh'), 'types includes posix/sh', types.json);
  const vmP = await post('/api/cloud/run-vm', { type: 'posix', command: 'echo sh-ok' });
  eq(vmP.status === 200 && /sh-ok/.test(vmP.json.output || '') && vmP.json.exitCode === 0, 'run-vm posix (sh) runs', vmP.json);

  // OS wallpaper endpoint (dryRun only — tests never change the real desktop)
  const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const os1 = await post('/api/os/wallpaper', { dataUrl: png1x1, dryRun: true });
  eq(os1.status === 200 && os1.json.dryRun === true && typeof os1.json.command === 'string' && !!os1.json.platform, 'os/wallpaper dryRun returns plan', os1.json);
  const os2 = await post('/api/os/wallpaper', { dataUrl: 'not-a-data-url', dryRun: true });
  eq(os2.status === 400, 'os/wallpaper bad dataUrl 400', os2.json);

  // Veyra outgoing calls (unconfigured server → honest 503, no fake call)
  const cs = await get('/api/calls/status');
  eq(cs.status === 200 && cs.json.configured === false && Array.isArray(cs.json.missing) && cs.json.missing.length === 3, 'calls/status reports unconfigured with missing vars', cs.json);
  const cl0 = await get('/api/calls');
  eq(cl0.status === 200 && Array.isArray(cl0.json.calls) && cl0.json.calls.length === 0, 'calls history starts empty', cl0.json);
  const cbad = await post('/api/calls', { to: '12345', message: 'hello', preview: true });
  eq(cbad.status === 400 && cbad.json.code === 'invalid_phone', 'calls rejects invalid phone', cbad.json);
  const cprev = await post('/api/calls', { to: '+966 50 123 4567', message: 'Reminder about class.', preview: true });
  eq(cprev.status === 503 && cprev.json.code === 'calls_not_configured' && cprev.json.plan && cprev.json.plan.to === '+966501234567', 'calls preview reports not configured + normalized plan', cprev.json);
  const cplace = await post('/api/calls', { to: '+966501234567', message: 'hello', confirm: true });
  eq(cplace.status === 503 && cplace.json.code === 'calls_not_configured', 'calls cannot place without server Twilio config', cplace.json);
  const cend = await post('/api/calls/end', { sid: 'bad' });
  eq(cend.status === 400 && cend.json.code === 'invalid_call_sid', 'calls/end rejects invalid sid', cend.json);
  const cl1 = await get('/api/calls');
  eq(cl1.json.calls.length === 0, 'no call history written when no call was placed', cl1.json);
  const cref = await post('/api/calls/refresh', { sid: 'CA1234567890abcdef1234567890' });
  eq(cref.status === 503 && cref.json.code === 'calls_not_configured', 'calls/refresh honest 503 when unconfigured', cref.json);
  const crefBad = await post('/api/calls/refresh', { sid: 'bad' });
  eq(crefBad.status === 400 && crefBad.json.code === 'invalid_call_sid', 'calls/refresh rejects invalid sid', crefBad.json);
  const cclear = await post('/api/calls/clear', {});
  eq(cclear.status === 200 && cclear.json.ok === true && Array.isArray(cclear.json.calls) && cclear.json.calls.length === 0, 'calls/clear empties history', cclear.json);
  const cs2 = await get('/api/calls/status');
  eq(Array.isArray(cs2.json.features.voices) && cs2.json.features.autoLanguage === true, 'calls/status exposes voice presets + auto language', cs2.json.features);
  const langs = cs2.json.features.languages;
  eq(Array.isArray(langs) && langs.length >= 60 && langs.some((l) => l.code === 'ja-JP' && l.voice === 'Polly.Mizuki') && langs.some((l) => l.code === 'ar-AE' && l.voices.includes('Polly.Hala-Neural')) && cs2.json.features.languageCount === langs.length, 'calls/status exposes the full Twilio language catalogue', { n: langs && langs.length });
  const cfr = await post('/api/calls', { to: '+33612345678', message: 'Bonjour, rappel: demain à 17h.', preview: true });
  eq(cfr.status === 503 && cfr.json.plan && cfr.json.plan.language === 'fr-FR' && cfr.json.plan.voice === 'Polly.Celine' && cfr.json.plan.languageLabel === 'Français', 'calls preview auto-detects French and picks Celine', cfr.json.plan);

  // SSRF checks for fetch / view / title
  const fPriv = await post('/api/fetch', { url: 'http://127.0.0.1:8787/api/status' });
  eq(fPriv.status === 400 && /private/i.test(fPriv.json.error || ''), 'fetch blocks loopback', fPriv.json);
  const fMeta = await post('/api/fetch', { url: 'http://169.254.169.254/latest/meta-data/' });
  eq(fMeta.status === 400, 'fetch blocks link-local metadata', fMeta.json);
  const vPriv = await get('/api/view?url=' + encodeURIComponent('http://127.0.0.1:8787/api/status'));
  eq(vPriv.status === 400, 'view blocks loopback', vPriv.json);
  const tPriv = await get('/api/title?url=' + encodeURIComponent('http://localhost:8787/'));
  eq(tPriv.status === 400, 'title blocks localhost', tPriv.json);
  const badEnc = await get('/api/view?url=%E0%A4%A');
  eq(badEnc.status === 400, 'view rejects malformed URL', badEnc.json);

  // static serving: root, MIME, traversal guard
  const idx = await getRaw('/');
  eq(idx.status === 200 && /<title>NorthD/.test(idx.text), 'root serves NorthD index');
  const css = await getRaw('/NorthD/veyra.css');
  eq(css.status === 200 && /text\/css/.test(css.headers['content-type'] || '') && css.text.includes('.vx-calls'), 'static CSS served with text/css MIME');
  const trav = await getRaw('/..%2f..%2fetc%2fpasswd');
  eq(trav.status === 403 || trav.status === 404, 'encoded path traversal blocked', trav.status);
  const st = await get('/api/status');
  eq(st.status === 200 && st.json.calls && st.json.providers && st.json.providers.pollinations && st.json.providers.pollinations.configured === true, 'status exposes pollinations + calls', st.json);

} catch (e) {
  fail++; console.log('FAIL harness', e.message);
} finally {
  try { proc.kill('SIGTERM'); } catch {}
  fs.rmSync(WORKSPACE, { recursive: true, force: true });
  try { fs.rmSync('/tmp/northd_guard_test', { force: true }); } catch {}
}

console.log(`server endpoints: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
