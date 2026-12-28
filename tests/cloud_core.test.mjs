// Unit tests for persistent cloud computers (server/cloud-core.js).
// Run: node tests/cloud_core.test.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const CloudCore = require('../server/cloud-core.js');

let pass = 0, fail = 0;
const eq = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northd-cc-'));
try {
  eq(CloudCore.loadComputers(dataDir).length === 0, 'starts with no computers');
  eq(CloudCore.sanitizeName('  My   box\u0007 ', 'fallback') === 'My box', 'sanitizeName collapses whitespace and control chars');
  eq(CloudCore.sanitizeName('', 'Linux computer 1') === 'Linux computer 1', 'sanitizeName uses fallback');
  eq(CloudCore.sanitizeType('bogus') === 'linux', 'unknown type falls back to linux');

  // Create
  const created = CloudCore.createComputer(dataDir, { name: 'Build box', type: 'linux' });
  eq(created.ok === true && created.status === 201 && created.computer.name === 'Build box' && created.computer.type === 'linux' && created.computer.shell === 'bash', 'createComputer returns a linux computer', created);
  const id = created.computer.id;
  const ws = CloudCore.workspaceFor(dataDir, id);
  eq(fs.existsSync(path.join(ws, 'README.md')), 'workspace created with README');
  eq(created.computer.workspace === `computers/${id}/workspace`, 'computer record carries relative workspace path', created.computer);

  // Windows refused when unavailable
  const win = CloudCore.createComputer(dataDir, { type: 'windows', name: 'Win' }, { available: { windows: false } });
  eq(win.ok === false && win.status === 409 && /powershell/i.test(win.error), 'unavailable type rejected with 409', win);

  // Registry persists across loads (simulated restart)
  const list = CloudCore.loadComputers(dataDir);
  eq(list.length === 1 && list[0].id === id, 'computer persisted to registry', list);
  eq(CloudCore.getComputer(dataDir, 'nope') === null, 'unknown id returns null');

  // File operations inside the workspace
  const w = CloudCore.writeWorkspaceFile(ws, 'notes/hello.txt', 'alpha\nbeta\n');
  eq(w.ok === true && w.path === 'notes/hello.txt' && w.before === '' && w.after === 'alpha\nbeta\n', 'write creates nested file', w);
  const r = CloudCore.readWorkspaceFile(ws, 'notes/hello.txt');
  eq(r.ok === true && r.content === 'alpha\nbeta\n', 'read returns content', r);
  const app = CloudCore.writeWorkspaceFile(ws, 'notes/hello.txt', 'gamma\n', 'append');
  eq(app.ok === true && app.after === 'alpha\nbeta\ngamma\n' && app.mode === 'append', 'append mode appends', app);
  const esc1 = CloudCore.writeWorkspaceFile(ws, '../../escape.txt', 'pwn');
  eq(esc1.ok === false && esc1.status === 400, 'path traversal write blocked', esc1);
  const esc2 = CloudCore.readWorkspaceFile(ws, '../other/secret.txt');
  eq(esc2.ok === false && esc2.status === 400, 'path traversal read blocked', esc2);
  const esc3 = CloudCore.listFiles(ws, '../../');
  eq(esc3.ok === false && esc3.status === 400, 'path traversal list blocked', esc3);
  const big = CloudCore.writeWorkspaceFile(ws, 'big.txt', 'x'.repeat(CloudCore.MAX_FILE_BYTES + 1));
  eq(big.ok === false && big.status === 413, 'oversized write rejected', big);
  const ls = CloudCore.listFiles(ws, '.');
  eq(ls.ok === true && ls.entries.some((e) => e.name === 'notes' && e.type === 'dir') && ls.entries.some((e) => e.name === 'README.md'), 'list shows dirs and files', ls);

  // Public shape + running state
  const pub = CloudCore.publicComputer(CloudCore.getComputer(dataDir, id), { running: true, startedAt: Date.now() - 5000 });
  eq(pub.running === true && pub.label === 'Linux' && pub.uptime >= 4 && pub.workspace === `computers/${id}/workspace`, 'publicComputer reports running + uptime', pub);
  const stopped = CloudCore.publicComputer(CloudCore.getComputer(dataDir, id), { running: false });
  eq(stopped.running === false && stopped.uptime === 0, 'publicComputer reports stopped', stopped);

  // markStarted
  const marked = CloudCore.markStarted(dataDir, id, 123456);
  eq(marked && marked.lastStartedAt === 123456 && CloudCore.getComputer(dataDir, id).lastStartedAt === 123456, 'markStarted persists lastStartedAt');

  // Delete removes record + workspace
  const del = CloudCore.removeComputer(dataDir, id);
  eq(del.ok === true && CloudCore.getComputer(dataDir, id) === null && !fs.existsSync(path.join(CloudCore.computersRoot(dataDir), id)), 'removeComputer deletes record and files', del);
  eq(CloudCore.removeComputer(dataDir, id).status === 404, 'removing missing computer returns 404');
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true });
}

console.log(`cloud core: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
