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
    // Force the unconfigured-mail path even if the developer has mail vars set.
    NORTHD_MAIL_DOMAIN: '',
    NORTHD_MAIL_LOCAL: '',
    RESEND_API_KEY: '',
    RESEND_API_BASE: '',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    NORTHD_MAIL_WEBHOOK_SECRET: '',
    // Force the unconfigured WhatsApp path too.
    WHATSAPP_TOKEN: '',
    WHATSAPP_PHONE_NUMBER_ID: '',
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
function del(p) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${BASE}${p}`, { method: 'DELETE' }, (res) => {
      let data = ''; res.on('data', (c) => data += c); res.on('end', () => resolve({ status: res.statusCode, json: safeJson(data) }));
    });
    req.on('error', reject); req.end();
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

  // --- Veyora Mail (own-domain only; unconfigured in tests) ---
  const ms = await get('/api/mail/status');
  eq(ms.status === 200 && ms.json.configured === false && ms.json.address === 'veyora@northd.email' && ms.json.domain === 'northd.email', 'mail status defaults to own-domain veyora@northd.email', ms.json);
  eq((ms.json.missing || []).some((m) => /RESEND_API_KEY/.test(m)), 'mail status lists missing credentials', ms.json);
  const mp = await post('/api/mail', { to: 'friend@example.com', subject: 'Hi', body: 'Hello', preview: true });
  eq(mp.status === 503 && mp.json.code === 'mail_not_configured' && mp.json.plan && mp.json.plan.from === 'veyora@northd.email', 'mail preview 503 when unconfigured', mp.json);
  const mb = await post('/api/mail', { to: 'not-an-email', subject: 'Hi', body: 'Hello' });
  eq(mb.status === 400, 'mail rejects invalid recipient', mb.json);
  const mnd = await post('/api/mail', { to: 'friend@example.com', subject: 'Hi', body: 'Hello' });
  eq(mnd.status === 503 && mnd.json.code === 'mail_not_configured', 'mail send 503 when unconfigured', mnd.json);
  const mi1 = await post('/api/mail/inbound', { from: 'bad', subject: 'x', text: 'y' });
  eq(mi1.status === 400, 'mail inbound rejects invalid sender', mi1.json);
  const mi2 = await post('/api/mail/inbound', { from: 'Friend@Example.com', to: 'veyora@northd.email', subject: 'Re: Hi', text: 'Got it, thanks.' });
  eq(mi2.status === 200 && mi2.json.ok && mi2.json.id, 'mail inbound stores message', mi2.json);
  const ml = await get('/api/mail');
  eq(ml.status === 200 && ml.json.inbox.length === 1 && ml.json.inbox[0].from === 'friend@example.com' && ml.json.sent.length === 0, 'mail list shows stored inbox message', ml.json);
  const mc = await post('/api/mail/clear', {});
  eq(mc.status === 200 && mc.json.ok, 'mail clear ok', mc.json);
  const ml2 = await get('/api/mail');
  eq(ml2.json.inbox.length === 0 && ml2.json.sent.length === 0, 'mail clear empties history', ml2.json);

  // --- Persistent cloud computers ---
  const cl = await get('/api/cloud/computers');
  eq(cl.status === 200 && Array.isArray(cl.json.computers) && cl.json.computers.length === 0, 'computers list starts empty', cl.json);
  eq(Array.isArray(cl.json.types) && cl.json.types.some((t) => t.id === 'linux' && t.shell === 'bash' && t.available === true), 'computers list exposes types', cl.json.types);
  eq(cl.json.isolation && cl.json.isolation.mode === 'host-shell' && typeof cl.json.isolation.docker === 'boolean', 'computers list exposes isolation info', cl.json.isolation);
  const cc = await post('/api/cloud/computers', { name: 'Test box', type: 'linux' });
  eq(cc.status === 201 && cc.json.computer && cc.json.computer.name === 'Test box' && cc.json.computer.type === 'linux' && cc.json.computer.running === false, 'create cloud computer 201', cc.json);
  const cid = cc.json.computer && cc.json.computer.id;
  const cw = await post('/api/cloud/computers', { name: 'Win', type: 'windows' });
  eq(cw.status === 409, 'create windows computer rejected when powershell missing', cw.json);
  const cg = await get(`/api/cloud/computers/${cid}`);
  eq(cg.status === 200 && cg.json.computer.id === cid, 'get cloud computer', cg.json);
  const pcs = await post(`/api/cloud/computers/${cid}/start`, {});
  eq(pcs.status === 200 && pcs.json.ok && pcs.json.sessionId && pcs.json.computer.running === true, 'start cloud computer spawns session', pcs.json);
  const pcs2 = await post(`/api/cloud/computers/${cid}/start`, {});
  eq(pcs2.status === 200 && pcs2.json.alreadyRunning === true && pcs2.json.sessionId === pcs.json.sessionId, 'start is idempotent while running', pcs2.json);
  const vms = await get('/api/cloud/vms');
  eq(!(vms.json.vms || []).some((v) => v.sessionId === pcs.json.sessionId || v.id === pcs.json.sessionId), 'computer shells are not listed as VMs', vms.json);
  const cr = await post(`/api/cloud/computers/${cid}/run`, { command: 'echo pc-ok; pwd' });
  eq(cr.status === 200 && cr.json.exitCode === 0 && /pc-ok/.test(cr.json.output || '') && String(cr.json.output || '').includes('computers'), 'run command in cloud computer workspace', cr.json);
  eq(typeof cr.json.cwd === 'string' && cr.json.cwd.includes(cid), 'run reports cwd inside computer workspace', cr.json.cwd);
  const crD = await post(`/api/cloud/computers/${cid}/run`, { command: 'rm -rf /tmp/northd_pc_guard' });
  eq(crD.json.dangerous === true, 'destructive command in cloud computer guarded', crD.json);
  const crE = await post(`/api/cloud/computers/${cid}/run`, { command: '  ' });
  eq(crE.status === 400, 'empty command in cloud computer 400', crE.json);
  const cfw = await post(`/api/cloud/computers/${cid}/file`, { path: 'hello.txt', content: 'hi cloud\n' });
  eq(cfw.status === 200 && cfw.json.ok && cfw.json.size === 9 && cfw.json.diff && cfw.json.diff.added === 1, 'write file in cloud computer workspace', cfw.json);
  const pcfr = await get(`/api/cloud/computers/${cid}/file?path=hello.txt`);
  eq(pcfr.status === 200 && pcfr.json.content === 'hi cloud\n', 'read file in cloud computer workspace', pcfr.json);
  const cfl = await get(`/api/cloud/computers/${cid}/files?path=.`);
  eq(cfl.status === 200 && (cfl.json.entries || []).some((e) => e.name === 'hello.txt') && (cfl.json.entries || []).some((e) => e.name === 'README.md'), 'list files in cloud computer workspace', cfl.json);
  const cft = await post(`/api/cloud/computers/${cid}/file`, { path: '../escape.txt', content: 'x' });
  eq(cft.status === 400, 'cloud computer file traversal blocked', cft.json);
  const cstop = await post(`/api/cloud/computers/${cid}/stop`, {});
  eq(cstop.status === 200 && cstop.json.ok && cstop.json.computer.running === false, 'stop cloud computer', cstop.json);
  const cdel = await del(`/api/cloud/computers/${cid}`);
  eq(cdel.status === 200 && cdel.json.ok, 'delete cloud computer', cdel.json);
  const cl2 = await get('/api/cloud/computers');
  eq(cl2.json.computers.length === 0, 'deleted cloud computer removed from registry', cl2.json);
  const cg2 = await get(`/api/cloud/computers/${cid}`);
  eq(cg2.status === 404, 'deleted cloud computer returns 404', cg2.json);
  // OS wallpaper endpoint (dryRun only — tests never change the real desktop)
  const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const os1 = await post('/api/os/wallpaper', { dataUrl: png1x1, dryRun: true });
  eq(os1.status === 200 && os1.json.dryRun === true && typeof os1.json.command === 'string' && !!os1.json.platform, 'os/wallpaper dryRun returns plan', os1.json);
  const os2 = await post('/api/os/wallpaper', { dataUrl: 'not-a-data-url', dryRun: true });
  eq(os2.status === 400, 'os/wallpaper bad dataUrl 400', os2.json);

  // Veyora outgoing calls (unconfigured server → honest 503, no fake call)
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

  // Real numbers + WhatsApp: unconfigured paths are honest and structured.
  const ns = await get('/api/calls/numbers');
  eq(ns.status === 200 && ns.json.configured === false && ns.json.missing.includes('TWILIO_ACCOUNT_SID') && Array.isArray(ns.json.owned) && ns.json.whatsapp && ns.json.whatsapp.configured === false && ns.json.whatsapp.linkMode === true, 'numbers status reports unconfigured Twilio + WhatsApp link mode', ns.json);
  eq(ns.json.health && ns.json.health.configured === false && ns.json.health.status === 'unconfigured' && ns.json.health.healthy === false && ns.json.health.issue && ns.json.health.issue.kind === 'missing' && ns.json.health.issue.title === 'Twilio needed' && /TWILIO_ACCOUNT_SID/.test(ns.json.health.issue.fix) && /TWILIO_AUTH_TOKEN/.test(ns.json.health.issue.fix), 'numbers status explains Twilio needed with the missing keys', ns.json.health);
  const cst = await get('/api/calls/status');
  eq(cst.json.configured === false && cst.json.health && cst.json.health.issue && cst.json.health.issue.title === 'Twilio needed' && cst.json.healthy === false && cst.json.problem && cst.json.problem.kind === 'missing', 'calls status reports the Twilio needed problem', { healthy: cst.json.healthy, problem: cst.json.problem });
  const nsearch = await post('/api/calls/numbers/search', { country: 'US' });
  eq(nsearch.status === 503 && nsearch.json.code === 'calls_not_configured', 'number search 503 without Twilio', nsearch.json);
  const nbuy = await post('/api/calls/numbers/buy', { number: '+14155550101', confirm: true });
  eq(nbuy.status === 503 && nbuy.json.code === 'calls_not_configured', 'number buy 503 without Twilio', nbuy.json);
  const nbuyBad = await post('/api/calls/numbers/buy', { number: 'nope', confirm: true });
  eq(nbuyBad.status === 400 && nbuyBad.json.code === 'invalid_phone', 'number buy validates phone first', nbuyBad.json);
  const nrel = await post('/api/calls/numbers/release', { sid: 'nope', confirm: true });
  eq(nrel.status === 400 && nrel.json.code === 'invalid_number_sid', 'number release validates SID', nrel.json);
  const wap = await post('/api/whatsapp/preview', { to: '+966 50 123 4567', message: 'Hello from Veyora' });
  eq(wap.status === 200 && wap.json.ok && wap.json.link === 'https://wa.me/966501234567?text=Hello%20from%20Veyora' && wap.json.apiConfigured === false && wap.json.toMasked === '+96••••••4567', 'whatsapp preview builds wa.me link + masks number', wap.json);
  const wapBad = await post('/api/whatsapp/preview', { to: '12345', message: 'hi' });
  eq(wapBad.status === 400 && wapBad.json.code === 'invalid_phone', 'whatsapp preview rejects invalid phone', wapBad.json);
  const was = await post('/api/whatsapp/send', { to: '+966501234567', message: 'Hello', confirm: true });
  eq(was.status === 503 && was.json.code === 'whatsapp_not_configured' && was.json.missing.includes('WHATSAPP_TOKEN') && was.json.link.startsWith('https://wa.me/'), 'whatsapp send 503 without Cloud API creds, with fallback link', was.json);
  // Veyora agents: people (and Veyora) create, edit, delete; built-ins protected.
  const ag0 = await get('/api/veyora/agents');
  eq(ag0.status === 200 && Array.isArray(ag0.json) && ag0.json[0].id === 'veyora' && ag0.json[0].default === true && ag0.json.some((a) => a.id === 'scout' && a.builtin) && ag0.json.some((a) => a.id === 'scribe' && a.builtin), 'agents list seeds veyora + scout + scribe', ag0.json);
  const agv = await get('/api/veyora/agent?agent=veyora');
  eq(agv.status === 200 && agv.json.identity.length > 0 && agv.json.builtin === true, 'veyora agent detail has identity + builtin flag', Object.keys(agv.json));
  // Legacy aliases from before the Veyra -> Veyora rename keep old clients working.
  const agLegacy = await get('/api/veyra/agents');
  eq(agLegacy.status === 200 && Array.isArray(agLegacy.json) && agLegacy.json.length === ag0.json.length && agLegacy.json[0].id === 'veyora' && agLegacy.json[0].default === true, 'legacy /api/veyra/agents alias serves the same roster', agLegacy.json);
  const agLegacyId = await get('/api/veyora/agent?agent=veyra');
  eq(agLegacyId.status === 200 && agLegacyId.json.id === 'veyora' && agLegacyId.json.builtin === true && agLegacyId.json.identity.length > 0, 'legacy agent id veyra resolves to veyora', agLegacyId.json && agLegacyId.json.id);
  const agc = await post('/api/veyora/agents', { name: 'Tutor', description: 'Patient math tutor', persona: 'Asks one question at a time.' });
  eq(agc.status === 201 && agc.json.ok && agc.json.id === 'tutor' && agc.json.agent.creator === 'user' && agc.json.agent.owner === 'local' && agc.json.agent.builtin === false, 'POST /api/veyora/agents creates agent', agc.json);
  eq(agc.json.agent.identity.includes('Asks one question at a time.') && agc.json.agent.soul.length > 0 && agc.json.agent.memory.length > 0, 'new agent gets persona + templates', agc.json.agent && agc.json.agent.identity);
  const agv2 = await post('/api/veyora/agents', { id: 'tutor', name: 'Tutor' });
  eq(agv2.status === 409 && agv2.json.code === 'exists', 'duplicate explicit agent id refused 409', agv2.json);
  const agv3 = await post('/api/veyora/agents', { name: 'Tutor' });
  eq(agv3.status === 201 && agv3.json.id === 'tutor-2', 'auto id never collides with an existing agent', agv3.json);
  const agc2 = await post('/api/veyora/agents', { name: 'Tutor' });
  eq(agc2.status === 201 && agc2.json.id === 'tutor-3', 'same name without explicit id gets unique suffix', agc2.json);
  const agvy = await post('/api/veyora/agents', { name: 'Study Buddy', persona: 'Creates flashcards.', creator: 'veyora' });
  eq(agvy.status === 201 && agvy.json.id === 'study-buddy' && agvy.json.agent.creator === 'veyora', 'Veyora can create an agent (creator=veyora)', agvy.json);
  const agbad = await post('/api/veyora/agents', { id: '../evil', name: 'Evil' });
  eq(agbad.status === 400, 'agent id traversal refused', agbad.json);
  const agnoname = await post('/api/veyora/agents', { name: '  ' });
  eq(agnoname.status === 400 && agnoname.json.code === 'name_required', 'agent name required', agnoname.json);
  const ags = await post('/api/veyora/agent', { agent: 'tutor', name: 'soul', content: 'Warm, brief, one question at a time.' });
  eq(ags.status === 200 && ags.json.ok, 'save agent soul', ags.json);
  const ags2 = await get('/api/veyora/agent?agent=tutor');
  eq(ags2.status === 200 && ags2.json.soul === 'Warm, brief, one question at a time.', 'saved soul persisted', ags2.json.soul);
  const agup = await post('/api/veyora/agents/tutor/update', { name: 'Math Tutor', description: 'Algebra and geometry' });
  eq(agup.status === 200 && agup.json.agent.name === 'Math Tutor' && agup.json.agent.description === 'Algebra and geometry', 'update agent name + description', agup.json);
  const agmiss = await get('/api/veyora/agent?agent=ghost');
  eq(agmiss.status === 404, 'unknown agent detail 404', agmiss.json);
  const agdelb = await del('/api/veyora/agents/veyora');
  eq(agdelb.status === 403 && agdelb.json.code === 'builtin_agent', 'built-in veyora cannot be deleted', agdelb.json);
  const agdels = await del('/api/veyora/agents/scout');
  eq(agdels.status === 403, 'built-in scout cannot be deleted', agdels.json);
  const agdel = await del('/api/veyora/agents/tutor-2');
  eq(agdel.status === 200 && agdel.json.ok, 'delete user-created agent', agdel.json);
  const agafter = await get('/api/veyora/agents');
  eq(!agafter.json.some((a) => a.id === 'tutor-2') && agafter.json.some((a) => a.id === 'tutor' && a.name === 'Math Tutor' && a.updatedAt > 0), 'deleted agent gone; edited agent kept', agafter.json);
  const agdel2 = await del('/api/veyora/agents/tutor-2');
  eq(agdel2.status === 404, 'deleting a missing agent 404', agdel2.json);
  // ---- Veyora routines, skills, approvals: CRUD + approval gate ----
  const rt0 = await get('/api/veyora/routines');
  eq(rt0.status === 200 && Array.isArray(rt0.json.routines) && rt0.json.routines.length === 0 && Array.isArray(rt0.json.running), 'routines list starts empty', rt0.json);
  const rtbad = await post('/api/veyora/routines', { prompt: 'no name' });
  eq(rtbad.status === 400 && rtbad.json.code === 'name_required', 'routine create validates name', rtbad.json);
  const rtbad2 = await post('/api/veyora/routines', { name: 'Once', prompt: 'x', freq: 'once' });
  eq(rtbad2.status === 400 && rtbad2.json.code === 'run_at_required', 'one-time routine needs runAt', rtbad2.json);
  const rtbad3 = await post('/api/veyora/routines', { name: 'Ghost', prompt: 'x', agent: 'no-such-agent' });
  eq(rtbad3.status === 404 && rtbad3.json.code === 'not_found', 'routine refuses unknown agent', rtbad3.json);
  const rtbad4 = await post('/api/veyora/routines', { name: 'Ghost skill', prompt: 'x', skill: 'no-such-skill' });
  eq(rtbad4.status === 400 && rtbad4.json.code === 'unknown_skill', 'routine refuses unknown skill', rtbad4.json);
  const rt1 = await post('/api/veyora/routines', { name: 'Daily brief', prompt: 'Summarize my day', freq: 'daily', time: '08:15', agent: 'tutor', deliver: 'mail', deliverTo: 'owner@example.com' });
  eq(rt1.status === 201 && rt1.json.ok && rt1.json.routine.id && rt1.json.routine.freq === 'daily' && rt1.json.routine.agent === 'tutor' && rt1.json.routine.deliverTo === 'owner@example.com' && rt1.json.routine.nextRun > Date.now(), 'POST /api/veyora/routines creates a routine', rt1.json);
  const rtId = rt1.json.routine.id;
  const rt2 = await post('/api/veyora/routines/' + rtId + '/update', { time: '07:45', enabled: false });
  eq(rt2.status === 200 && rt2.json.routine.time === '07:45' && rt2.json.routine.enabled === false && rt2.json.routine.nextRun === null && rt2.json.routine.name === 'Daily brief', 'update routine time + pause', rt2.json);
  const rt3 = await get('/api/veyora/routines');
  eq(rt3.status === 200 && rt3.json.routines.length === 1 && rt3.json.routines[0].id === rtId, 'routines list shows the saved routine', rt3.json);
  const rtupd404 = await post('/api/veyora/routines/does-not-exist/update', { name: 'x' });
  eq(rtupd404.status === 404, 'update missing routine → 404', rtupd404.json);
  const rtrun = await post('/api/veyora/routines/' + rtId + '/run', {});
  eq(rtrun.status === 404 || rtrun.status === 502 || rtrun.status === 200, 'run-now answers (no network provider in tests)', rtrun.json);
  const rtdel = await del('/api/veyora/routines/' + rtId);
  eq(rtdel.status === 200 && rtdel.json.ok && rtdel.json.id === rtId, 'DELETE routine', rtdel.json);
  eq((await del('/api/veyora/routines/' + rtId)).status === 404, 'deleting a missing routine → 404');
  // skills
  const sk0 = await get('/api/veyora/skills?agent=tutor');
  eq(sk0.status === 200 && Array.isArray(sk0.json.skills) && sk0.json.skills.length === 0 && Array.isArray(sk0.json.agents), 'skills list starts empty', sk0.json);
  const skbad = await post('/api/veyora/skills', { agent: 'tutor', name: 'No steps' });
  eq(skbad.status === 400 && skbad.json.code === 'steps_required', 'skill requires steps', skbad.json);
  const skbad2 = await post('/api/veyora/skills', { agent: 'ghost-agent', name: 'X', steps: 'y' });
  eq(skbad2.status === 404, 'skill for unknown agent refused', skbad2.json);
  const sk1 = await post('/api/veyora/skills', { agent: 'tutor', name: 'Explain Step by Step', description: 'How to teach a topic', steps: '1. Ask what they know\n2. Give one example\n3. Check understanding' });
  eq(sk1.status === 201 && sk1.json.ok && sk1.json.skill.id === 'explain-step-by-step' && sk1.json.skill.agent === 'tutor', 'POST /api/veyora/skills creates a skill', sk1.json);
  const skdup = await post('/api/veyora/skills', { agent: 'tutor', name: 'Explain Step by Step', steps: 'other steps' });
  eq(skdup.status === 201 && skdup.json.skill.id === 'explain-step-by-step-2', 'duplicate skill name gets a suffix', skdup.json);
  const skup = await post('/api/veyora/skills/explain-step-by-step/update', { steps: '1. Ask\n2. Example\n3. Check' });
  eq(skup.status === 200 && skup.json.skill.steps === '1. Ask\n2. Example\n3. Check', 'update skill steps', skup.json);
  const sklist = await get('/api/veyora/skills?agent=tutor');
  eq(sklist.status === 200 && sklist.json.skills.length === 2 && sklist.json.skills.every((x) => x.agent === 'tutor'), 'skills are filtered by agent', sklist.json.skills.map((x) => x.id));
  const skother = await get('/api/veyora/skills?agent=veyora');
  eq(skother.status === 200 && skother.json.skills.length === 0, 'other agents do not see tutor skills', skother.json);
  eq((await del('/api/veyora/skills/explain-step-by-step-2')).status === 200, 'DELETE skill');
  eq((await del('/api/veyora/skills/explain-step-by-step-2')).status === 404, 'deleting a missing skill → 404');
  // approvals: rules default to auto; flipping to ask queues the action
  const ap0 = await get('/api/veyora/approvals');
  eq(ap0.status === 200 && ap0.json.rules && ap0.json.rules.call === 'auto' && ap0.json.rules.mail === 'auto' && Array.isArray(ap0.json.pending) && ap0.json.actions.length === 6, 'approvals start with auto rules + empty queue', ap0.json);
  const apr = await post('/api/veyora/approvals/rules', { call: 'ask', mail: 'ask', bogus: 'ask' });
  eq(apr.status === 200 && apr.json.rules.call === 'ask' && apr.json.rules.mail === 'ask' && !('bogus' in apr.json.rules), 'set approval rules', apr.json);
  const stV = await get('/api/status');
  eq(stV.status === 200 && stV.json.veyora && stV.json.veyora.approvalRules.call === 'ask' && stV.json.veyora.skills === 1, 'status reports veyora routines/skills/approvals', stV.json.veyora);
  eq(stV.json.veyra && stV.json.veyra.skills === stV.json.veyora.skills && stV.json.veyra.approvalRules.call === 'ask', 'status keeps the legacy veyra alias for old clients', stV.json.veyra);
  // A preview still answers directly (no approval needed to preview).
  const apPrev = await post('/api/calls', { to: '+966501234567', message: 'hello', preview: true });
  eq(apPrev.status === 503 && apPrev.json.code === 'calls_not_configured' && apPrev.json.code !== 'approval_required', 'preview bypasses the approval gate', apPrev.json);
  // With the rule on "ask", placing a call queues it with 428 and dials nothing.
  const apCall = await post('/api/calls', { to: '+966501234567', message: 'hello', confirm: true, via: 'veyora' });
  eq(apCall.status === 428 && apCall.json.code === 'approval_required' && apCall.json.approval && apCall.json.approval.action === 'call' && apCall.json.approval.status === 'pending' && apCall.json.approval.summary.includes('+966501234567') && apCall.json.approval.source === 'veyora' && apCall.json.error.startsWith('Waiting for your approval'), 'ask-first call is queued, not dialed', apCall.json);
  const apId = apCall.json.approval.id;
  const apList = await get('/api/veyora/approvals');
  eq(apList.status === 200 && apList.json.pending.length === 1 && apList.json.pending[0].id === apId && apList.json.pending[0].payload.token === undefined, 'pending approval listed without secrets', apList.json);
  const apDeny = await post('/api/veyora/approvals/' + apId + '/deny', {});
  eq(apDeny.status === 200 && apDeny.json.ok && apDeny.json.approval.status === 'denied' && !apDeny.json.result, 'deny closes the approval without running it', apDeny.json);
  eq((await get('/api/veyora/approvals')).json.pending.length === 0, 'denied approval leaves the queue');
  eq((await post('/api/veyora/approvals/' + apId + '/approve', {})).status === 409, 'decided approval cannot be approved later');
  eq((await post('/api/veyora/approvals/nope/approve', {})).status === 404, 'approving unknown id → 404');
  // Approve → the stored action runs once (Twilio is unconfigured here → a clean not-configured result, not a crash).
  const apCall2 = await post('/api/calls', { to: '+966501234567', message: 'hello again', confirm: true, via: 'veyora' });
  eq(apCall2.status === 428 && apCall2.json.approval, 'second call queued again', apCall2.json);
  const apApprove = await post('/api/veyora/approvals/' + apCall2.json.approval.id + '/approve', {});
  eq(apApprove.status === 200 && apApprove.json.ok && apApprove.json.approval.status === 'approved' && apApprove.json.result && apApprove.json.result.ok === false && apApprove.json.result.code && apApprove.json.resultStatus >= 400, 'approve runs the action once and returns its real result', apApprove.json);
  // A shell approval queues when the rule is ask, and approving runs the command.
  await post('/api/veyora/approvals/rules', { shell: 'ask', call: 'auto' });
  const apSh = await post('/api/cloud/run', { command: 'echo approved-shell', via: 'veyora' });
  eq(apSh.status === 428 && apSh.json.code === 'approval_required' && apSh.json.approval.action === 'shell' && apSh.json.approval.summary === 'Run command: echo approved-shell', 'ask-first shell command is queued', apSh.json);
  const apShOk = await post('/api/veyora/approvals/' + apSh.json.approval.id + '/approve', {});
  eq(apShOk.status === 200 && apShOk.json.ok && apShOk.json.result && apShOk.json.result.ok !== false && apShOk.json.resultStatus === 200 && String(apShOk.json.result.output).includes('approved-shell'), 'approving a shell command runs it', apShOk.json);
  // With the rule back on auto, calls go straight through (unconfigured Twilio → 503).
  await post('/api/veyora/approvals/rules', { call: 'auto', shell: 'auto' });
  const apAuto = await post('/api/calls', { to: '+966501234567', message: 'direct', confirm: true, via: 'veyora' });
  eq(apAuto.status === 503 && apAuto.json.code === 'calls_not_configured', 'auto rule dials directly again', apAuto.json);
  const apClear = await post('/api/veyora/approvals/clear', {});
  eq(apClear.status === 200 && apClear.json.ok && apClear.json.removed >= 3 && apClear.json.pending.length === 0, 'clear removes decided approvals', apClear.json);
  // Ownership: an agent created by a signed-in user belongs to that user only.
  const reg = await post('/api/auth/register', { username: 'agentowner_' + Date.now().toString(36), password: 'secret123' });
  eq(reg.status === 200 && reg.json.token, 'register user for agent ownership', reg.json);
  const ownTok = reg.json.token;
  const agown = await post('/api/veyora/agents', { name: 'Private Tutor', token: ownTok });
  eq(agown.status === 201 && agown.json.agent.owner === reg.json.username, 'signed-in creator recorded as owner', agown.json);
  const oid = agown.json.id;
  const agsteal = await post('/api/veyora/agent', { agent: oid, name: 'soul', content: 'hijacked' });
  eq(agsteal.status === 403 && agsteal.json.code === 'forbidden', 'another visitor cannot edit a user-owned agent', agsteal.json);
  const agsteal2 = await del('/api/veyora/agents/' + oid);
  eq(agsteal2.status === 403, 'another visitor cannot delete a user-owned agent', agsteal2.json);
  const agmine = await post('/api/veyora/agent', { agent: oid, name: 'soul', content: 'Owned soul.', token: ownTok });
  eq(agmine.status === 200 && agmine.json.ok, 'owner can edit their agent', agmine.json);
  const agdelmine = await del('/api/veyora/agents/' + oid + '?token=' + ownTok);
  eq(agdelmine.status === 200 && agdelmine.json.ok, 'owner can delete their agent', agdelmine.json);
  // Clean up the local agents created above.
  eq((await del('/api/veyora/agents/tutor')).status === 200 && (await del('/api/veyora/agents/tutor-3')).status === 200 && (await del('/api/veyora/agents/study-buddy')).status === 200, 'cleanup local test agents');
  // CORS preflight allows DELETE for agent management.
  const opt = await new Promise((resolve, reject) => {
    const req = http.request(`${BASE}/api/veyora/agents/tutor`, { method: 'OPTIONS' }, (res) => { res.resume(); resolve({ status: res.statusCode, headers: res.headers }); });
    req.on('error', reject); req.end();
  });
  eq(opt.status === 204 && /DELETE/.test(opt.headers['access-control-allow-methods'] || ''), 'CORS preflight allows DELETE', opt.headers['access-control-allow-methods']);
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
  const css = await getRaw('/NorthD/veyora.css');
  eq(css.status === 200 && /text\/css/.test(css.headers['content-type'] || '') && css.text.includes('.vx-calls'), 'static CSS served with text/css MIME');
  const trav = await getRaw('/..%2f..%2fetc%2fpasswd');
  eq(trav.status === 403 || trav.status === 404, 'encoded path traversal blocked', trav.status);
  const st = await get('/api/status');
  eq(st.status === 200 && st.json.calls && st.json.mail && st.json.mail.address === 'veyora@northd.email' && st.json.providers && st.json.providers.pollinations && st.json.providers.pollinations.configured === true, 'status exposes pollinations + calls + mail', st.json);


  // ---- Twilio billing diagnostics end-to-end against a local mock Twilio API ----
  const MOCK_SID = 'AC' + '9'.repeat(32);
  const MOCK_FROM = '+15550009999';
  let mockMode = 'suspended';
  const mockCalls = [];
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = req.url || '';
      const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const authed = req.headers.authorization === 'Basic ' + Buffer.from(MOCK_SID + ':tok').toString('base64');
      if (!authed) return json(401, { code: 20003, message: 'Authenticate', status: 401 });
      if (/\/Accounts\/[^/]+\.json$/.test(u)) {
        if (mockMode === 'badauth') return json(401, { code: 20003, message: 'Authenticate' });
        if (mockMode === 'trial') return json(200, { sid: MOCK_SID, status: 'active', type: 'Trial' });
        if (mockMode === 'suspended') return json(200, { sid: MOCK_SID, status: 'suspended', type: 'Full' });
        return json(200, { sid: MOCK_SID, status: 'active', type: 'Full' });
      }
      if (/\/Balance\.json$/.test(u)) {
        const bal = mockMode === 'suspended' ? '-1.50' : mockMode === 'trial' ? '4.25' : mockMode === 'low' ? '0.75' : '12.29';
        return json(200, { account_sid: MOCK_SID, currency: 'USD', balance: bal });
      }
      if (/\/AvailablePhoneNumbers\//.test(u)) return json(200, { available_phone_numbers: [{ phone_number: '+14155550123', friendly_name: '(415) 555-0123', locality: 'San Francisco', region: 'CA', iso_country: 'US' }] });
      if (/\/IncomingPhoneNumbers\.json$/.test(u) && req.method === 'POST') {
        mockCalls.push({ path: u, body });
        if (mockMode === 'trial') return json(400, { code: 21404, message: 'Trial account cannot purchase phone numbers' });
        return json(201, { sid: 'PN' + '7'.repeat(32), phone_number: '+14155550123', friendly_name: '(415) 555-0123' });
      }
      if (/\/Calls\.json$/.test(u) && req.method === 'POST') {
        mockCalls.push({ path: u, body });
        if (mockMode === 'suspended' || mockMode === 'zero') return json(400, { code: 20005, message: 'Account not active' });
        return json(201, { sid: 'CA' + '8'.repeat(32), status: 'queued', to: '+966501234567', from: MOCK_FROM });
      }
      return json(404, { code: 20404, message: 'Not found: ' + u });
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const MOCK_PORT = mock.address().port;
  const PORT2 = 8798, BASE2 = `http://127.0.0.1:${PORT2}`;
  const proc2 = spawn(process.execPath, [server], {
    env: { ...process.env, PORT: String(PORT2), NORTHD_WORKSPACE: WORKSPACE, NORTHD_DATA_DIR: path.join(WORKSPACE, 'data2'),
      TWILIO_ACCOUNT_SID: MOCK_SID, TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM_NUMBER: MOCK_FROM, TWILIO_API_BASE: `http://127.0.0.1:${MOCK_PORT}`,
      TWILIO_API_KEY: '', TWILIO_API_SECRET: '', RESEND_API_KEY: '', SMTP_HOST: '', WHATSAPP_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let proc2Err = '';
  proc2.stderr.on('data', (d) => { proc2Err += d; });
  try {
    await new Promise((resolve, reject) => {
      const t0 = Date.now();
      (function attempt() {
        const req = http.get(`${BASE2}/api/cloud/types`, (res) => { res.resume(); resolve(); });
        req.on('error', () => { if (Date.now() - t0 > 8000) reject(new Error('server2 did not start: ' + proc2Err)); else setTimeout(attempt, 100); });
      })();
    });
    const jget = (p) => new Promise((resolve, reject) => { http.get(BASE2 + p, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json: j, text: t }); }); }).on('error', reject); });
    const jpost = (p, payload) => new Promise((resolve, reject) => { const data = JSON.stringify(payload); const req = http.request(BASE2 + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json: j, text: t }); }); }); req.on('error', reject); req.end(data); });
    // suspended account (balance -1.50) → billing problem everywhere
    const s1 = await jget('/api/calls/numbers?refresh=1');
    eq(s1.status === 200 && s1.json.configured === true && s1.json.health && s1.json.health.status === 'suspended' && s1.json.health.healthy === false && s1.json.health.balance === -1.5 && s1.json.health.issue && s1.json.health.issue.kind === 'billing' && s1.json.health.issue.title === 'Twilio account is suspended' && s1.json.health.issue.link === 'https://console.twilio.com/us1/account/billing' && /reactivation/i.test(s1.json.health.issue.fix), 'mock Twilio suspended account → numbers health shows billing problem + billing link', s1.json.health);
    const c1 = await jget('/api/calls/status');
    eq(c1.status === 200 && c1.json.configured === true && c1.json.healthy === false && c1.json.problem && c1.json.problem.kind === 'billing' && c1.json.problem.title === 'Twilio account is suspended' && c1.json.health && c1.json.health.status === 'suspended', 'mock Twilio suspended account → calls status not ready, problem attached', { healthy: c1.json.healthy, problem: c1.json.problem });
    const callFail = await jpost('/api/calls', { to: '+966501234567', message: 'Hello there', confirm: true });
    eq(callFail.status === 502 && callFail.json.code === 'provider_error' && callFail.json.billing && callFail.json.billing.kind === 'billing' && callFail.json.billing.title === 'Twilio account is not active' && callFail.json.providerCode === 20005 && /Account not active/.test(callFail.json.error), 'mock Twilio 20005 on call → 502 with billing diagnosis', callFail.json);
    // cached health invalidated after the billing failure, refresh shows current state
    mockMode = 'active';
    const s2 = await jget('/api/calls/numbers?refresh=1');
    eq(s2.json.health.status === 'active' && s2.json.health.healthy === true && s2.json.health.issue === null && s2.json.health.balance === 12.29 && s2.json.health.currency === 'USD' && s2.json.health.type === 'Full', 'mock Twilio active Full account → healthy with balance', s2.json.health);
    const c2 = await jget('/api/calls/status');
    eq(c2.json.healthy === true && !c2.json.problem, 'mock Twilio active account → calls status ready', { healthy: c2.json.healthy, problem: c2.json.problem });
    const callOk = await jpost('/api/calls', { to: '+966501234567', message: 'Hello there', confirm: true });
    eq(callOk.status === 200 && callOk.json.ok === true && callOk.json.call && /^CA8+$/.test(callOk.json.call.sid) && callOk.json.call.fromMasked && callOk.json.call.toMasked, 'mock Twilio active account places a call', callOk.json);
    // trial account → warning, buying a number surfaces 21404 trial diagnosis
    mockMode = 'trial';
    const s3 = await jget('/api/calls/numbers?refresh=1');
    eq(s3.json.health.status === 'active' && s3.json.health.type === 'Trial' && s3.json.health.healthy === true && s3.json.health.issue && s3.json.health.issue.kind === 'trial' && s3.json.health.issue.warning === true && s3.json.health.issue.title === 'Trial account' && /Upgrade/.test(s3.json.health.issue.fix), 'mock Twilio Trial → warning issue with upgrade fix', s3.json.health);
    const searchOk = await jpost('/api/calls/numbers/search', { country: 'US' });
    eq(searchOk.status === 200 && searchOk.json.ok === true && Array.isArray(searchOk.json.numbers) && searchOk.json.numbers.length === 1, 'mock Twilio search returns available numbers', searchOk.json);
    const buyTrial = await jpost('/api/calls/numbers/buy', { number: '+14155550123', confirm: true });
    eq(buyTrial.status === 502 && buyTrial.json.code === 'provider_error' && buyTrial.json.billing && buyTrial.json.billing.kind === 'trial' && buyTrial.json.billing.title === 'Trial accounts cannot buy numbers' && buyTrial.json.providerCode === 21404 && /Upgrade/.test(buyTrial.json.billing.fix), 'mock Twilio trial buy → 502 with trial upgrade diagnosis', buyTrial.json);
    // low balance → warning
    mockMode = 'low';
    const s4 = await jget('/api/calls/numbers?refresh=1');
    eq(s4.json.health.healthy === true && s4.json.health.issue && s4.json.health.issue.kind === 'low_balance' && s4.json.health.issue.warning === true && /USD 0\.75/.test(s4.json.health.issue.fix), 'mock Twilio low balance → warning', s4.json.health.issue);
    // bad credentials → auth problem, not a generic failure
    mockMode = 'badauth';
    const s5 = await jget('/api/calls/numbers?refresh=1');
    eq(s5.json.health.ok === false && s5.json.health.status === 'error' && s5.json.health.healthy === false && s5.json.health.issue && s5.json.health.issue.kind === 'auth' && /credentials/.test(s5.json.health.issue.title) && s5.json.health.providerStatus === 401, 'mock Twilio 401 → bad credentials problem', s5.json.health);
    const c5 = await jget('/api/calls/status');
    eq(c5.json.healthy === false && c5.json.problem && c5.json.problem.kind === 'auth', 'mock Twilio 401 → calls status reports auth problem', c5.json.problem);
    eq(mockCalls.filter((c) => /Calls\.json/.test(c.path)).length === 2 && mockCalls.filter((c) => /IncomingPhoneNumbers\.json/.test(c.path)).length === 1, 'mock Twilio received the expected call + buy requests', mockCalls.map((c) => c.path));
  } finally {
    try { proc2.kill('SIGTERM'); } catch {}
    try { mock.close(); } catch {}
  }

  // ---- Routines, skills and approvals end-to-end against mock model + mock Twilio ----
  let modelMode = 'ok';
  const modelSeen = [];
  const model = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch {}
      modelSeen.push(body);
      if (modelMode === 'fail') { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":"boom"}'); return; }
      const content = 'Routine answer: ' + new Date().toISOString().slice(0, 10) + ' looks clear.';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
    });
  });
  const twSeen = [];
  const tw = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const u = req.url || '';
      if (/\/Calls\.json$/.test(u) && req.method === 'POST') { twSeen.push(raw); return json(201, { sid: 'CA' + '6'.repeat(32), status: 'queued', to: '+966501234567', from: MOCK_FROM }); }
      if (/\/AvailablePhoneNumbers\//.test(u)) return json(200, { available_phone_numbers: [{ phone_number: '+14155550123', friendly_name: '(415) 555-0123', locality: 'San Francisco', region: 'CA', iso_country: 'US' }] });
      if (/\/IncomingPhoneNumbers\.json$/.test(u) && req.method === 'POST') return json(201, { sid: 'PN' + '5'.repeat(32), phone_number: '+14155550123', friendly_name: '(415) 555-0123', locality: 'San Francisco', region: 'CA', iso_country: 'US' });
      if (/\/Accounts\/[^/]+\.json$/.test(u)) return json(200, { sid: MOCK_SID, status: 'active', type: 'Full' });
      if (/\/Balance\.json$/.test(u)) return json(200, { account_sid: MOCK_SID, currency: 'USD', balance: '20.00' });
      return json(404, { code: 20404, message: 'Not found: ' + u });
    });
  });
  await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => tw.listen(0, '127.0.0.1', resolve));
  const MODEL_PORT = model.address().port, TW_PORT = tw.address().port;
  const PORT3 = 8797, BASE3 = `http://127.0.0.1:${PORT3}`;
  const proc3 = spawn(process.execPath, [server], {
    env: { ...process.env, PORT: String(PORT3), NORTHD_WORKSPACE: WORKSPACE, NORTHD_DATA_DIR: path.join(WORKSPACE, 'data3'),
      POLLINATIONS_ENDPOINT: `http://127.0.0.1:${MODEL_PORT}/v1/chat/completions`, POLLINATIONS_API_KEY: '', POLLINATIONS_MODEL: 'mock-model',
      NORTHD_ROUTINE_RUNNER: '0',
      TWILIO_ACCOUNT_SID: MOCK_SID, TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM_NUMBER: MOCK_FROM, TWILIO_API_BASE: `http://127.0.0.1:${TW_PORT}`,
      TWILIO_API_KEY: '', TWILIO_API_SECRET: '', RESEND_API_KEY: '', SMTP_HOST: '', WHATSAPP_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let proc3Err = '';
  proc3.stderr.on('data', (d) => { proc3Err += d; });
  try {
    await new Promise((resolve, reject) => {
      const t0 = Date.now();
      (function attempt() {
        const req = http.get(`${BASE3}/api/cloud/types`, (res) => { res.resume(); resolve(); });
        req.on('error', () => { if (Date.now() - t0 > 8000) reject(new Error('server3 did not start: ' + proc3Err)); else setTimeout(attempt, 100); });
      })();
    });
    const jget = (p) => new Promise((resolve, reject) => { http.get(BASE3 + p, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json: j, text: t }); }); }).on('error', reject); });
    const jpost = (p, payload) => new Promise((resolve, reject) => { const data = JSON.stringify(payload || {}); const req = http.request(BASE3 + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json: j, text: t }); }); }); req.on('error', reject); req.write(data); req.end(); });

    // skills feed the agent's system prompt (routine, and /api/chat with an agent)
    const sk = await jpost('/api/veyora/skills', { agent: 'scout', name: 'Weekly Digest', description: 'How to write the digest', steps: '1. List the top three items\n2. One line each' });
    eq(sk.status === 201 && sk.json.skill.id === 'weekly-digest', 'skill created on mock server', sk.json);
    const rt = await jpost('/api/veyora/routines', { name: 'Weekly digest', prompt: 'Write my weekly digest', freq: 'daily', time: '07:30', agent: 'scout', skill: 'weekly-digest' });
    eq(rt.status === 201 && rt.json.routine.skill === 'weekly-digest' && rt.json.routine.nextRun > Date.now(), 'routine attached to a skill', rt.json);
    const rtId3 = rt.json.routine.id;
    modelSeen.length = 0;
    const run1 = await jpost('/api/veyora/routines/' + rtId3 + '/run', {});
    eq(run1.status === 200 && run1.json.ok === true && run1.json.routine.lastStatus === 'ok' && run1.json.routine.runCount === 1 && run1.json.routine.lastOutput.startsWith('Routine answer:') && run1.json.routine.lastRun > 0, 'run-now calls the model and stores the output', run1.json);
    eq(modelSeen.length === 1 && modelSeen[0].model === 'mock-model' && Array.isArray(modelSeen[0].messages) && modelSeen[0].messages.length === 2, 'routine makes one chat completion to the configured model', modelSeen.length && modelSeen[0].model);
    const sys = String(modelSeen[0] && modelSeen[0].messages[0] && modelSeen[0].messages[0].content || '');
    eq(sys.includes('Scout') && /Skills \(saved procedures/.test(sys) && sys.includes('### Weekly Digest — How to write the digest') && sys.includes('1. List the top three items') && /Follow this saved skill/.test(sys) && /scheduled routine named "Weekly digest"/.test(sys), 'routine prompt carries agent identity, saved skills and the attached skill', sys.slice(0, 300));
    eq(String(modelSeen[0] && modelSeen[0].messages[1] && modelSeen[0].messages[1].content) === 'Write my weekly digest', 'routine sends its prompt as the user message');
    const rtAfter = await jget('/api/veyora/routines');
    eq(rtAfter.status === 200 && rtAfter.json.routines[0].runCount === 1 && rtAfter.json.routines[0].lastOutput.startsWith('Routine answer:'), 'run result is persisted for the UI', rtAfter.json.routines[0]);
    const scoutMem = await jget('/api/veyora/agent?agent=scout');
    eq(scoutMem.status === 200 && scoutMem.json.memory.includes('routine: Weekly digest') && scoutMem.json.memory.includes('Routine answer:'), 'routine run is remembered in the agent memory.md', scoutMem.json.memory.slice(-160));
    modelSeen.length = 0;
    const chatA = await jpost('/api/chat', { provider: 'pollinations', model: 'm', agent: 'scout', messages: [{ role: 'user', content: 'Hello there' }] });
    eq(chatA.status === 200 && chatA.json.content.startsWith('Routine answer:'), '/api/chat with agent answers via the provider', chatA.json);
    eq(modelSeen.length === 1 && modelSeen[0].messages.length === 2 && modelSeen[0].messages[0].role === 'system' && /Skills \(saved procedures/.test(modelSeen[0].messages[0].content) && modelSeen[0].messages[1].content === 'Hello there', '/api/chat with agent injects the agent system prompt + skills', modelSeen[0] && modelSeen[0].messages && modelSeen[0].messages.length);
    modelSeen.length = 0;
    const chatPlain = await jpost('/api/chat', { provider: 'pollinations', model: 'm', messages: [{ role: 'user', content: 'Plain' }] });
    eq(chatPlain.status === 200 && modelSeen.length === 1 && modelSeen[0].messages.length === 1 && modelSeen[0].messages[0].content === 'Plain', '/api/chat without agent is unchanged', modelSeen[0] && modelSeen[0].messages && modelSeen[0].messages.length);
    // model failure is recorded, not swallowed
    modelMode = 'fail';
    const runFail = await jpost('/api/veyora/routines/' + rtId3 + '/run', {});
    eq(runFail.status === 502 && runFail.json.ok === false && runFail.json.code === 'provider_error' && runFail.json.routine.lastStatus === 'error' && /Provider error 500/.test(runFail.json.routine.lastError) && runFail.json.routine.runCount === 2, 'provider failure is stored on the routine', runFail.json);
    modelMode = 'ok';
    // delivery by mail: unconfigured mail → output still saved, delivery problem noted
    const rtMail = await jpost('/api/veyora/routines', { name: 'Mail me', prompt: 'Send it', freq: 'manual', deliver: 'mail', deliverTo: 'owner@example.com' });
    const runMail = await jpost('/api/veyora/routines/' + rtMail.json.routine.id + '/run', {});
    eq(runMail.status === 200 && runMail.json.ok === true && runMail.json.delivered === false && /Email delivery failed/.test(runMail.json.deliveryError || '') && runMail.json.routine.lastStatus === 'ok' && /Email delivery failed/.test(runMail.json.routine.lastError), 'mail delivery failure is reported without losing the output', runMail.json);
    eq((await jpost('/api/veyora/routines/missing-id/run', {})).status === 404, 'run-now unknown routine → 404');
    // approval gate with a real Twilio mock: approve dials once, deny never dials
    await jpost('/api/veyora/approvals/rules', { call: 'ask' });
    const q1 = await jpost('/api/calls', { to: '+966501234567', message: 'Approve me', confirm: true, via: 'veyora', agent: 'scout' });
    eq(q1.status === 428 && q1.json.code === 'approval_required' && q1.json.approval.agent === 'scout' && q1.json.approval.source === 'veyora', 'ask-first call queued on the mock server', q1.json);
    eq((await jget('/api/calls')).json.calls.length === 0, 'queued call has not been dialed yet');
    const ok1 = await jpost('/api/veyora/approvals/' + q1.json.approval.id + '/approve', {});
    eq(ok1.status === 200 && ok1.json.ok === true && ok1.json.approval.status === 'approved' && ok1.json.resultStatus === 200 && ok1.json.result && ok1.json.result.ok === true && ok1.json.result.call && ok1.json.result.call.sid && ok1.json.result.call.toMasked === '+96••••••4567' && ok1.json.result.call.agent === 'scout' && ok1.json.result.call.status === 'queued', 'approving places the call through Twilio once', ok1.json);
    const callsAfter = (await jget('/api/calls')).json.calls;
    eq(callsAfter.length === 1 && callsAfter[0].sid === ok1.json.result.call.sid && callsAfter[0].messagePreview === 'Approve me', 'approved call is recorded in call history', callsAfter);
    eq((await jpost('/api/veyora/approvals/' + q1.json.approval.id + '/approve', {})).status === 409, 'approving twice is refused (no double dial)');
    eq((await jget('/api/calls')).json.calls.length === 1, 'double approve did not dial again');
    const q2 = await jpost('/api/calls', { to: '+966501234567', message: 'Deny me', confirm: true });
    const deny2 = await jpost('/api/veyora/approvals/' + q2.json.approval.id + '/deny', {});
    eq(deny2.status === 200 && deny2.json.ok === true && deny2.json.approval.status === 'denied' && deny2.json.result === undefined, 'deny answers without running', deny2.json);
    eq((await jget('/api/calls')).json.calls.length === 1, 'denied call was never dialed');
    // mail approval with unconfigured mail: queued, approved, and the real not-configured result comes back
    await jpost('/api/veyora/approvals/rules', { mail: 'ask' });
    const qm = await jpost('/api/mail', { to: 'owner@example.com', subject: 'Routine report', body: 'All good', confirm: true, via: 'veyora' });
    eq(qm.status === 428 && qm.json.approval && qm.json.approval.action === 'mail' && qm.json.approval.summary === 'Email owner@example.com — Routine report', 'ask-first mail is queued', qm.json);
    const okm = await jpost('/api/veyora/approvals/' + qm.json.approval.id + '/approve', {});
    eq(okm.status === 200 && okm.json.ok === true && okm.json.result && okm.json.result.ok === false && okm.json.result.code === 'mail_not_configured' && okm.json.resultStatus === 503, 'approving mail returns the real mail result', okm.json);
    // buy_number approval with the Twilio mock: approve buys and stores the owned number
    await jpost('/api/veyora/approvals/rules', { buy_number: 'ask' });
    const qb = await jpost('/api/calls/numbers/buy', { number: '+14155550123', confirm: true, via: 'veyora' });
    eq(qb.status === 428 && qb.json.approval && qb.json.approval.action === 'buy_number' && qb.json.approval.summary === 'Buy number +14155550123', 'ask-first number purchase is queued', qb.json);
    const okb = await jpost('/api/veyora/approvals/' + qb.json.approval.id + '/approve', {});
    eq(okb.status === 200 && okb.json.ok === true && okb.json.resultStatus === 200 && okb.json.result && okb.json.result.ok === true && okb.json.result.number && okb.json.result.number.number === '+14155550123' && Array.isArray(okb.json.result.owned) && okb.json.result.owned.some((n) => n.number === '+14155550123'), 'approving buys the number and records it', okb.json);
    // shell approval on a cloud computer: approve runs the command in its workspace
    const cc = await jpost('/api/cloud/computers', { name: 'Ops box' });
    eq(cc.status === 201 && cc.json.computer && cc.json.computer.id, 'cloud computer created for shell approval', cc.json);
    await jpost('/api/veyora/approvals/rules', { shell: 'ask' });
    const qs = await jpost('/api/cloud/computers/' + cc.json.computer.id + '/run', { command: 'echo shell-ok && pwd', via: 'veyora' });
    eq(qs.status === 428 && qs.json.approval && qs.json.approval.action === 'shell' && qs.json.approval.summary === 'Run command: echo shell-ok && pwd', 'ask-first computer command is queued', qs.json);
    const oks = await jpost('/api/veyora/approvals/' + qs.json.approval.id + '/approve', {});
    eq(oks.status === 200 && oks.json.ok === true && oks.json.resultStatus === 200 && oks.json.result && String(oks.json.result.output).includes('shell-ok') && oks.json.result.computerId === cc.json.computer.id && oks.json.result.exitCode === 0, 'approving the computer command runs it in that computer workspace', oks.json);
    const pendingNow = await jget('/api/veyora/approvals');
    eq(pendingNow.status === 200 && pendingNow.json.pending.length === 0 && pendingNow.json.rules.call === 'ask' && pendingNow.json.rules.shell === 'ask', 'no pending approvals remain after decisions', pendingNow.json);
    // ---- Per-agent call voice: saved on the agent, used when the call leaves voice/language on auto ----
    const av0 = await jget('/api/veyora/agent?agent=scout');
    eq(av0.status === 200 && av0.json.voice === '' && av0.json.language === '', 'agents start with auto call voice', av0.json);
    const av1 = await jpost('/api/veyora/agents/scout/update', { voice: 'Polly.Joey', language: 'en-US' });
    eq(av1.status === 200 && av1.json.agent.voice === 'Polly.Joey' && av1.json.agent.language === 'en-US', 'agent call voice + language saved', av1.json);
    const avList = await jget('/api/veyora/agents');
    eq(avList.json.some((a) => a.id === 'scout' && a.voice === 'Polly.Joey' && a.language === 'en-US'), 'agents list exposes the call voice', avList.json.find((a) => a.id === 'scout'));
    const avBad = await jpost('/api/veyora/agents/scout/update', { voice: 'bad voice!; drop', language: 'not a locale!!' });
    eq(avBad.status === 200 && avBad.json.agent.voice === '' && avBad.json.agent.language === '', 'invalid voice/language are dropped, not stored', avBad.json);
    await jpost('/api/veyora/agents/scout/update', { voice: 'Polly.Joey', language: 'en-US' });
    const avPrev = await jpost('/api/calls', { to: '+966501234567', message: 'Pick up the kids at five', agent: 'scout', preview: true });
    eq(avPrev.status === 200 && avPrev.json.plan.voice === 'Polly.Joey' && avPrev.json.plan.language === 'en-US' && avPrev.json.plan.agent === 'scout', 'preview uses the agent call voice when voice/language are unset', avPrev.json);
    const avPrevAuto = await jpost('/api/calls', { to: '+966501234567', message: 'Pick up the kids at five', agent: 'scout', voice: 'auto', language: 'auto', preview: true });
    eq(avPrevAuto.status === 200 && avPrevAuto.json.plan.voice === 'Polly.Joey' && avPrevAuto.json.plan.language === 'en-US', 'explicit auto voice/language falls back to the agent call voice', avPrevAuto.json);
    const avPrevOver = await jpost('/api/calls', { to: '+966501234567', message: 'Pick up the kids at five', agent: 'scout', voice: 'Polly.Zeina', language: 'arb', preview: true });
    eq(avPrevOver.status === 200 && avPrevOver.json.plan.voice === 'Polly.Zeina' && avPrevOver.json.plan.language === 'arb', 'explicit voice/language overrides the agent call voice', avPrevOver.json);
    await jpost('/api/veyora/approvals/rules', { call: 'auto' });
    twSeen.length = 0;
    const avCall = await jpost('/api/calls', { to: '+966501234567', message: 'Pick up the kids at five', agent: 'scout', confirm: true });
    eq(avCall.status === 200 && avCall.json.call.voice === 'Polly.Joey' && avCall.json.call.language === 'en-US' && avCall.json.call.agent === 'scout', 'placed call records the agent call voice', avCall.json);
    eq(twSeen.length === 1 && /Polly\.Joey/.test(decodeURIComponent(twSeen[0].replace(/\+/g, ' '))) && /language="en-US"/.test(decodeURIComponent(twSeen[0].replace(/\+/g, ' '))), 'Twilio receives TwiML with the agent voice', twSeen[0] && twSeen[0].slice(0, 200));
    const avOther = await jpost('/api/calls', { to: '+966501234567', message: 'Hello', agent: 'scribe', voice: 'auto', language: 'auto', preview: true });
    eq(avOther.status === 200 && avOther.json.plan.voice === 'Polly.Joanna' && avOther.json.plan.language === 'en-US', 'agents without a saved voice keep auto behavior', avOther.json);
  } finally {
    try { proc3.kill('SIGTERM'); } catch {}
    try { model.close(); } catch {}
    try { tw.close(); } catch {}
  }
} catch (e) {
  fail++; console.log('FAIL harness', e.message);
} finally {
  try { proc.kill('SIGTERM'); } catch {}
  fs.rmSync(WORKSPACE, { recursive: true, force: true });
  try { fs.rmSync('/tmp/northd_guard_test', { force: true }); } catch {}
}

console.log(`server endpoints: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
