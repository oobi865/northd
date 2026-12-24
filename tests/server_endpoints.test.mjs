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
  env: { ...process.env, PORT: String(PORT), NORTHD_WORKSPACE: WORKSPACE },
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

} catch (e) {
  fail++; console.log('FAIL harness', e.message);
} finally {
  try { proc.kill('SIGTERM'); } catch {}
  fs.rmSync(WORKSPACE, { recursive: true, force: true });
  try { fs.rmSync('/tmp/northd_guard_test', { force: true }); } catch {}
}

console.log(`server endpoints: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
