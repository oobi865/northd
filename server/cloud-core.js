'use strict';
/**
 * Persistent cloud computers.
 *
 * A cloud computer is a named, saved machine record with its own workspace
 * directory on the server host. Starting it opens a PTY shell in that
 * workspace; commands and file edits run there, so files survive stop/start
 * and server restarts. The registry is a small JSON file in the data dir.
 *
 * Nothing here claims isolation it does not have: the shell runs as the
 * server user on the host. Docker isolation is reported separately when the
 * host has a working Docker daemon.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const COMPUTER_TYPES = {
  linux: { label: 'Linux', shell: 'bash', os: 'linux' },
  mac: { label: 'macOS', shell: 'zsh', os: 'darwin' },
  posix: { label: 'POSIX (sh)', shell: 'sh', os: 'posix' },
  windows: { label: 'Windows', shell: 'powershell', os: 'windows' },
};
const DEFAULT_TYPE = 'linux';
const NAME_MAX = 60;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

function sanitizeName(name, fallback) {
  const s = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  return s || fallback || 'Cloud computer';
}

function sanitizeType(type) {
  return Object.prototype.hasOwnProperty.call(COMPUTER_TYPES, type) ? type : DEFAULT_TYPE;
}

function registryPath(dataDir) {
  return path.join(dataDir, 'computers.json');
}

function computersRoot(dataDir) {
  return path.join(dataDir, 'computers');
}

function loadComputers(dataDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(registryPath(dataDir), 'utf8'));
    return Array.isArray(raw) ? raw.filter((c) => c && c.id) : [];
  } catch {
    return [];
  }
}

function saveComputers(dataDir, list) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(registryPath(dataDir), JSON.stringify(list.slice(0, 100), null, 2));
    return true;
  } catch {
    return false;
  }
}

function workspaceFor(dataDir, id) {
  return path.join(computersRoot(dataDir), String(id), 'workspace');
}

function ensureWorkspace(dataDir, id) {
  const dir = workspaceFor(dataDir, id);
  fs.mkdirSync(dir, { recursive: true });
  // A small README makes a fresh computer feel like a real machine.
  const readme = path.join(dir, 'README.md');
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(readme, '# Cloud computer workspace\n\nFiles you create here stay with this computer across stop/start and server restarts.\n', 'utf8');
  }
  return dir;
}

function getComputer(dataDir, id) {
  return loadComputers(dataDir).find((c) => c.id === id) || null;
}

function createComputer(dataDir, input, { available = null, now = Date.now() } = {}) {
  const body = input && typeof input === 'object' ? input : {};
  const type = sanitizeType(body.type);
  const meta = COMPUTER_TYPES[type];
  if (available && available[type] === false) {
    return { ok: false, status: 409, error: `${meta.label} needs ${meta.shell} on the host, which is not available here. Pick a type this host can run.` };
  }
  const list = loadComputers(dataDir);
  const name = sanitizeName(body.name, `${meta.label} computer ${list.length + 1}`);
  const id = randomUUID();
  const computer = {
    id,
    name,
    type,
    shell: meta.shell,
    os: meta.os,
    createdAt: now,
    lastStartedAt: null,
    workspace: `computers/${id}/workspace`,
  };
  try {
    ensureWorkspace(dataDir, id);
  } catch (err) {
    return { ok: false, status: 500, error: `Could not create workspace: ${err.message}` };
  }
  list.push(computer);
  saveComputers(dataDir, list);
  return { ok: true, status: 201, computer };
}

function removeComputer(dataDir, id) {
  const list = loadComputers(dataDir);
  const idx = list.findIndex((c) => c.id === id);
  if (idx < 0) return { ok: false, status: 404, error: 'Unknown cloud computer' };
  const [removed] = list.splice(idx, 1);
  saveComputers(dataDir, list);
  try { fs.rmSync(path.join(computersRoot(dataDir), removed.id), { recursive: true, force: true }); } catch { /* ignore */ }
  return { ok: true, computer: removed };
}

function markStarted(dataDir, id, now = Date.now()) {
  const list = loadComputers(dataDir);
  const idx = list.findIndex((c) => c.id === id);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], lastStartedAt: now };
  saveComputers(dataDir, list);
  return list[idx];
}

// Resolve a path inside the computer workspace; null if it escapes.
function resolveInside(root, rel) {
  const clean = String(rel == null ? '' : rel).replace(/^\/+/, '').replace(/\\/g, '/');
  const full = path.resolve(root, clean);
  if (full === root || full.startsWith(root + path.sep)) return full;
  return null;
}

function listFiles(root, rel = '.') {
  const dir = resolveInside(root, rel || '.');
  if (!dir) return { ok: false, status: 400, error: 'Invalid path (escapes workspace)' };
  let st;
  try { st = fs.statSync(dir); } catch { return { ok: false, status: 404, error: 'Path not found' }; }
  if (!st.isDirectory()) return { ok: false, status: 400, error: 'Not a directory' };
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.name !== '.git')
    .slice(0, 500)
    .map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' }));
  return { ok: true, entries, path: path.relative(root, dir) || '.' };
}

function readWorkspaceFile(root, rel) {
  const file = resolveInside(root, rel);
  if (!file) return { ok: false, status: 400, error: 'Invalid path (escapes workspace)' };
  let st;
  try { st = fs.statSync(file); } catch { return { ok: false, status: 404, error: 'File not found' }; }
  if (st.isDirectory()) return { ok: false, status: 400, error: 'That path is a directory' };
  if (st.size > MAX_FILE_BYTES) return { ok: false, status: 413, error: 'File too large to preview (>2 MB)' };
  const content = fs.readFileSync(file, 'utf8');
  return { ok: true, path: path.relative(root, file) || '.', content, size: st.size };
}

function writeWorkspaceFile(root, rel, content, mode = 'write') {
  const file = resolveInside(root, rel);
  if (!file) return { ok: false, status: 400, error: 'Invalid path (escapes workspace)' };
  const text = typeof content === 'string' ? content : '';
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) return { ok: false, status: 413, error: 'Content too large (>2 MB)' };
  let before = '';
  try { before = fs.readFileSync(file, 'utf8'); } catch { before = ''; }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, mode === 'append' ? before + text : text, 'utf8');
  } catch (err) {
    return { ok: false, status: 500, error: `Write failed: ${err.message}` };
  }
  const after = fs.readFileSync(file, 'utf8');
  return { ok: true, path: path.relative(root, file) || '.', size: after.length, mode: mode === 'append' ? 'append' : 'write', before, after };
}

function publicComputer(computer, runtime = {}) {
  const meta = COMPUTER_TYPES[computer.type] || COMPUTER_TYPES[DEFAULT_TYPE];
  const running = Boolean(runtime.running);
  const startedAt = running ? runtime.startedAt || computer.lastStartedAt : null;
  return {
    id: computer.id,
    name: computer.name,
    type: computer.type,
    label: meta.label,
    shell: computer.shell || meta.shell,
    os: computer.os || meta.os,
    createdAt: computer.createdAt,
    lastStartedAt: computer.lastStartedAt || null,
    workspace: computer.workspace || `computers/${computer.id}/workspace`,
    running,
    uptime: startedAt ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : 0,
  };
}

module.exports = {
  COMPUTER_TYPES,
  DEFAULT_TYPE,
  NAME_MAX,
  MAX_FILE_BYTES,
  sanitizeName,
  sanitizeType,
  registryPath,
  computersRoot,
  workspaceFor,
  ensureWorkspace,
  loadComputers,
  saveComputers,
  getComputer,
  createComputer,
  removeComputer,
  markStarted,
  resolveInside,
  listFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  publicComputer,
};
