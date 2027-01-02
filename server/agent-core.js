'use strict';
/**
 * Veyora agents — people (and Veyora itself) can create their own agents.
 *
 * Every agent is a small folder with identity.md, soul.md and memory.md plus
 * an entry in index.json. Agents live in DATA_DIR/veyora/agents/<id>/ so users
 * never write into the source tree. Built-in agents (Veyora, Scout, Scribe) are
 * seeded from the repo on first use and can be edited, but never deleted.
 *
 * Created agents remember who made them: `owner` is the signed-in username,
 * or 'local' on an unauthenticated local deployment; `creator` is 'user' or
 * 'veyora' (when Veyora creates the agent on the user's behalf).
 */
const fs = require('node:fs');
const path = require('node:path');
const FILES = { identity: 'identity.md', soul: 'soul.md', memory: 'memory.md' };
const AGENT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const NAME_MAX = 60;
const DESCRIPTION_MAX = 280;
const PERSONA_MAX = 4000;
const CONTENT_MAX = 400000;
const CREATORS = new Set(['user', 'veyora', 'builtin']);

function sanitizeName(value, fallback) {
  const s = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  return s || fallback || '';
}
function sanitizeDescription(value) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, DESCRIPTION_MAX);
}
function sanitizePersona(value) {
  return String(value == null ? '' : value).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, PERSONA_MAX);
}
// Per-agent call voice: a Twilio voice name (e.g. Polly.Matthew) or '' for auto.
function sanitizeVoice(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw || raw.toLowerCase() === 'auto') return '';
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(raw) ? raw : '';
}
// Per-agent call language: a locale code or alias (e.g. ar-XA, fr-FR) or '' for auto.
function sanitizeLanguage(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw || raw.toLowerCase() === 'auto') return '';
  return /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/.test(raw) ? raw : '';
}
function idFromName(name) {
  const slug = String(name == null ? '' : name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
  return slug && AGENT_ID.test(slug) ? slug : 'agent';
}
function validId(id) { return typeof id === 'string' && AGENT_ID.test(id); }
// Legacy agent id: clients from before the rename still ask for 'veyra'.
function canonicalId(id) { return id === 'veyra' ? 'veyora' : id; }

function identityTemplate(name, description, persona) {
  const lines = [`# ${name} — identity`, '', `Name: ${name}.`];
  if (description) lines.push(`Description: ${description}`);
  if (persona) lines.push('', 'Persona:', persona);
  lines.push('', 'Role: a Veyora agent. Run jobs within the enabled permissions; be concise, cite sources, and say plainly when you can\'t answer.', '');
  return lines.join('\n');
}
function soulTemplate(name) {
  return `# ${name} — soul / voice

Plain, concise, honest-first. No filler or hype. Ask one sharp question if ambiguous, or state an assumption and proceed. Let the user edit or clear memory.
`;
}
function memoryTemplate(name) {
  return `# ${name} — persistent memory

Read before each job; append after each job. The user can edit or clear this.

## Jobs
<!-- Jobs are appended automatically: date, task, outcome. -->
`;
}

// Data dir for Veyora state. Installs from before the Veyra -> Veyora rename
// kept agents in DATA_DIR/veyra; move that folder over once so existing agents
// and their memory are not lost (and fall back to it if the move fails).
function veyoraDataDir(dataDir) {
  const next = path.join(dataDir, 'veyora'), prev = path.join(dataDir, 'veyra');
  if (!fs.existsSync(next) && fs.existsSync(prev)) {
    try { fs.renameSync(prev, next); } catch { return prev; }
  }
  return next;
}
function createAgentStore({ dataDir, seedDir, veyoraDir }) {
  const root = veyoraDataDir(dataDir);
  const agentsDir = path.join(root, 'agents');
  const indexPath = path.join(agentsDir, 'index.json');
  const BUILTINS = [
    { id: 'veyora', name: 'Veyora', description: 'NorthD’s default browser agent.', default: true },
    { id: 'scout', name: 'Scout', description: 'Research, compare, and synthesize sources.' },
    { id: 'scribe', name: 'Scribe', description: 'Draft, edit, summarize, and format notes/text.' },
  ];

  function readJson(file, fallback) {
    try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(v) ? v : fallback; } catch { return fallback; }
  }
  function writeIndex(list) {
    fs.mkdirSync(agentsDir, { recursive: true });
    const tmp = indexPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
    fs.renameSync(tmp, indexPath);
  }
  function agentDir(id) {
    if (!validId(id)) return null;
    const dir = path.join(agentsDir, id);
    if (path.dirname(dir) !== agentsDir) return null;
    return dir;
  }
  function seedFiles(id, entry) {
    const dir = agentDir(id);
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    const srcDir = id === 'veyora' ? veyoraDir : path.join(seedDir, id);
    for (const key of Object.keys(FILES)) {
      const dest = path.join(dir, FILES[key]);
      if (fs.existsSync(dest)) continue;
      let text = '';
      try { text = fs.readFileSync(path.join(srcDir, FILES[key]), 'utf8'); } catch { /* fall back to template */ }
      if (!text) {
        text = key === 'identity' ? identityTemplate(entry.name, entry.description || '', '')
          : key === 'soul' ? soulTemplate(entry.name) : memoryTemplate(entry.name);
      }
      fs.writeFileSync(dest, text);
    }
  }
  function ensureSeeded() {
    let list = readJson(indexPath, null);
    if (!Array.isArray(list)) {
      list = BUILTINS.map((b) => ({
        id: b.id, name: b.name, description: b.description, builtin: true, creator: 'builtin', owner: 'system', createdAt: 0, updatedAt: 0,
      }));
      writeIndex(list);
    }
    // Legacy: pre-rename installs seeded the default agent under id 'veyra'.
    // Rename its folder and drop the old entry so its memory carries over and
    // the old name never shows up in the roster.
    if (list.some((e) => e && e.id === 'veyra' && e.builtin)) {
      const hasNew = list.some((e) => e && e.id === 'veyora');
      const from = path.join(agentsDir, 'veyra'), to = path.join(agentsDir, 'veyora');
      if (!hasNew && fs.existsSync(from) && !fs.existsSync(to)) {
        try { fs.renameSync(from, to); } catch { /* the built-in is re-seeded below */ }
      }
      list = list.filter((e) => !(e && e.id === 'veyra' && e.builtin));
      writeIndex(list);
    }
    // Seed any missing built-in entry or files (e.g. after an upgrade).
    let changed = false;
    for (const b of BUILTINS) {
      if (!list.some((e) => e && e.id === b.id)) {
        list.push({ id: b.id, name: b.name, description: b.description, builtin: true, creator: 'builtin', owner: 'system', createdAt: 0, updatedAt: 0 });
        changed = true;
      }
    }
    if (changed) writeIndex(list);
    for (const e of list) { if (e && e.builtin && validId(e.id)) seedFiles(e.id, e); }
    return list;
  }
  function publicMeta(e) {
    return {
      id: e.id, name: e.name, description: e.description || '', builtin: !!e.builtin,
      creator: e.creator || (e.builtin ? 'builtin' : 'user'), owner: e.owner || 'local',
      voice: e.voice || '', language: e.language || '',
      default: e.id === 'veyora', createdAt: e.createdAt || 0, updatedAt: e.updatedAt || 0,
    };
  }
  function list() {
    const entries = ensureSeeded().filter((e) => e && validId(e.id));
    entries.sort((a, b) => (a.id === 'veyora' ? -1 : b.id === 'veyora' ? 1 : 0));
    return entries.map(publicMeta);
  }
  function readFile(id, key) {
    const dir = agentDir(id);
    if (!dir || !FILES[key]) return '';
    try { return fs.readFileSync(path.join(dir, FILES[key]), 'utf8'); } catch { return ''; }
  }
  function get(id) {
    id = canonicalId(id);
    if (!validId(id)) return null;
    const entries = ensureSeeded();
    const e = entries.find((x) => x && x.id === id);
    if (!e) return null;
    if (e.builtin) seedFiles(id, e);
    return Object.assign(publicMeta(e), { identity: readFile(id, 'identity'), soul: readFile(id, 'soul'), memory: readFile(id, 'memory') });
  }
  function uniqueId(base) {
    const entries = ensureSeeded();
    const taken = new Set(entries.map((e) => e.id));
    let id = base, n = 2;
    while (taken.has(id)) { const suffix = '-' + n++; id = base.slice(0, 64 - suffix.length) + suffix; }
    return id;
  }
  function create({ id, name, description, persona, voice, language, owner, creator } = {}) {
    const cleanName = sanitizeName(name);
    if (!cleanName) return { status: 400, error: 'name required', code: 'name_required' };
    const cleanDesc = sanitizeDescription(description);
    const cleanPersona = sanitizePersona(persona);
    const who = String(owner || 'local').slice(0, 64);
    const by = CREATORS.has(creator) && creator !== 'builtin' ? creator : 'user';
    let wanted = canonicalId(id == null ? '' : String(id).trim().toLowerCase());
    if (wanted && !validId(wanted)) return { status: 400, error: 'bad id', code: 'bad_id' };
    const entries = ensureSeeded();
    if (wanted) {
      if (entries.some((e) => e.id === wanted)) return { status: 409, error: 'exists', code: 'exists' };
    } else {
      wanted = uniqueId(idFromName(cleanName));
    }
    if (wanted === 'veyora') return { status: 400, error: 'bad id', code: 'bad_id' };
    const entry = {
      id: wanted, name: cleanName, description: cleanDesc, builtin: false, creator: by, owner: who,
      voice: sanitizeVoice(voice), language: sanitizeLanguage(language),
      createdAt: Date.now(), updatedAt: Date.now(),
    };
    try {
      const dir = agentDir(wanted);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, FILES.identity), identityTemplate(cleanName, cleanDesc, cleanPersona));
      fs.writeFileSync(path.join(dir, FILES.soul), soulTemplate(cleanName));
      fs.writeFileSync(path.join(dir, FILES.memory), memoryTemplate(cleanName));
      entries.push(entry);
      writeIndex(entries);
    } catch (e) {
      return { status: 500, error: 'Write failed', code: 'write_failed' };
    }
    return { ok: true, status: 201, agent: get(wanted) };
  }
  function canEdit(entry, owner) {
    if (!entry) return false;
    if (entry.builtin) return true;
    if ((entry.owner || 'local') === 'local') return true;
    return String(entry.owner) === String(owner || 'local');
  }
  function saveFile(id, key, content, { owner } = {}) {
    id = canonicalId(id);
    if (!validId(id)) return { status: 400, error: 'bad agent id', code: 'bad_id' };
    if (!FILES[key]) return { status: 400, error: 'name/content required', code: 'bad_field' };
    if (typeof content !== 'string') return { status: 400, error: 'name/content required', code: 'bad_field' };
    if (content.length > CONTENT_MAX) return { status: 413, error: 'content too large', code: 'too_large' };
    const entries = ensureSeeded();
    const e = entries.find((x) => x && x.id === id);
    if (!e) return { status: 404, error: 'unknown agent', code: 'not_found' };
    if (!canEdit(e, owner)) return { status: 403, error: 'only its owner can edit this agent', code: 'forbidden' };
    try {
      const dir = agentDir(id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, FILES[key]), content);
      e.updatedAt = Date.now();
      writeIndex(entries);
      return { ok: true, agent: id, name: key };
    } catch (err) { return { status: 500, error: 'Write failed', code: 'write_failed' }; }
  }
  function updateMeta(id, { name, description, voice, language } = {}, { owner } = {}) {
    id = canonicalId(id);
    if (!validId(id)) return { status: 400, error: 'bad agent id', code: 'bad_id' };
    const entries = ensureSeeded();
    const e = entries.find((x) => x && x.id === id);
    if (!e) return { status: 404, error: 'unknown agent', code: 'not_found' };
    if (!canEdit(e, owner)) return { status: 403, error: 'only its owner can edit this agent', code: 'forbidden' };
    if (name !== undefined) {
      const clean = sanitizeName(name);
      if (!clean) return { status: 400, error: 'name required', code: 'name_required' };
      e.name = clean;
    }
    if (description !== undefined) e.description = sanitizeDescription(description);
    if (voice !== undefined) e.voice = sanitizeVoice(voice);
    if (language !== undefined) e.language = sanitizeLanguage(language);
    e.updatedAt = Date.now();
    try { writeIndex(entries); } catch { return { status: 500, error: 'Write failed', code: 'write_failed' }; }
    return { ok: true, agent: get(id) };
  }
  function remove(id, { owner } = {}) {
    id = canonicalId(id);
    if (!validId(id)) return { status: 400, error: 'bad agent id', code: 'bad_id' };
    const entries = ensureSeeded();
    const e = entries.find((x) => x && x.id === id);
    if (!e) return { status: 404, error: 'unknown agent', code: 'not_found' };
    if (e.builtin) return { status: 403, error: 'Built-in agents can be edited but not deleted.', code: 'builtin_agent' };
    if (!canEdit(e, owner)) return { status: 403, error: 'only its owner can delete this agent', code: 'forbidden' };
    try {
      const dir = agentDir(id);
      if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      writeIndex(entries.filter((x) => x.id !== id));
    } catch (err) { return { status: 500, error: 'Delete failed', code: 'delete_failed' }; }
    return { ok: true, id };
  }
  return { list, get, create, saveFile, updateMeta, remove, agentsDir };
}

module.exports = { createAgentStore, idFromName, sanitizeName, sanitizeVoice, sanitizeLanguage, validId, canonicalId, FILES, AGENT_ID };
