'use strict';
/**
 * Veyora skills — reusable procedures an agent saves and reuses.
 *
 * A skill is a short named set of steps ("how to write a class reminder call",
 * "how to summarize a repo"). Skills belong to an agent and live in
 * DATA_DIR/veyora/skills.json, never in the repo. The Veyora system prompt
 * includes the agent's skills so every job and routine can follow them.
 */
const fs = require('node:fs');
const path = require('node:path');
const AGENT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SKILL_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const NAME_MAX = 60;
const STEPS_MAX = 8000;
const DESC_MAX = 240;

// Data dir for Veyora state. Installs from before the Veyra -> Veyora rename
// kept everything in DATA_DIR/veyra; move that folder over once so existing
// skills are not lost (and fall back to it if the move is not possible).
function veyoraDataDir(dataDir) {
  const next = path.join(dataDir, 'veyora'), prev = path.join(dataDir, 'veyra');
  if (!fs.existsSync(next) && fs.existsSync(prev)) {
    try { fs.renameSync(prev, next); } catch { return prev; }
  }
  return next;
}
function skillsFile(dataDir) { return path.join(veyoraDataDir(dataDir), 'skills.json'); }
function load(dataDir) {
  try {
    const v = JSON.parse(fs.readFileSync(skillsFile(dataDir), 'utf8'));
    return Array.isArray(v) ? v.filter((s) => s && typeof s === 'object' && typeof s.id === 'string') : [];
  } catch { return []; }
}
function save(dataDir, list) {
  const file = skillsFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list.slice(0, 500), null, 2));
  fs.renameSync(tmp, file);
}
function sanitizeName(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
}
function sanitizeSteps(v) {
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, STEPS_MAX);
}
function sanitizeDesc(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, DESC_MAX);
}
function slug(name) {
  const s = String(name == null ? '' : name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
  return s && SKILL_ID.test(s) ? s : 'skill';
}
function validId(id) { return typeof id === 'string' && SKILL_ID.test(id); }
// Legacy agent id: records saved before the rename point at 'veyra'.
function sanitizeAgent(v) { const s = String(v == null ? '' : v).trim(); if (s === 'veyra') return 'veyora'; return AGENT_ID.test(s) ? s : 'veyora'; }
function publicSkill(s) {
  return { id: s.id, agent: sanitizeAgent(s.agent), name: s.name, description: s.description || '', steps: s.steps, createdAt: s.createdAt || 0, updatedAt: s.updatedAt || 0 };
}
function list(dataDir, agent) {
  const all = load(dataDir).map(publicSkill);
  if (!agent) return all;
  const a = sanitizeAgent(agent);
  return all.filter((s) => s.agent === a);
}
function get(dataDir, id) {
  if (!validId(id)) return null;
  const s = load(dataDir).find((x) => x.id === id);
  return s ? publicSkill(s) : null;
}
function create(dataDir, { agent, name, description, steps, id } = {}) {
  const cleanName = sanitizeName(name);
  if (!cleanName) return { ok: false, status: 400, error: 'name required', code: 'name_required' };
  const cleanSteps = sanitizeSteps(steps);
  if (!cleanSteps) return { ok: false, status: 400, error: 'steps required', code: 'steps_required' };
  const a = sanitizeAgent(agent);
  const all = load(dataDir);
  let wanted = id == null ? '' : String(id).trim().toLowerCase();
  if (wanted && !validId(wanted)) return { ok: false, status: 400, error: 'bad skill id', code: 'bad_id' };
  if (!wanted) {
    wanted = slug(cleanName);
    let n = 2;
    const base = wanted;
    while (all.some((s) => s.id === wanted && s.agent === a)) { const suffix = '-' + n++; wanted = base.slice(0, 64 - suffix.length) + suffix; }
    // ids are global: if another agent already owns the slug, keep it unique too.
    while (all.some((s) => s.id === wanted)) { const suffix = '-' + n++; wanted = base.slice(0, 64 - suffix.length) + suffix; }
  } else if (all.some((s) => s.id === wanted)) {
    return { ok: false, status: 409, error: 'a skill with that id already exists', code: 'exists' };
  }
  const now = Date.now();
  const s = { id: wanted, agent: a, name: cleanName, description: sanitizeDesc(description), steps: cleanSteps, createdAt: now, updatedAt: now };
  all.push(s);
  save(dataDir, all);
  return { ok: true, status: 201, skill: publicSkill(s) };
}
function update(dataDir, id, patch) {
  if (!validId(id)) return { ok: false, status: 400, error: 'bad skill id', code: 'bad_id' };
  const all = load(dataDir);
  const i = all.findIndex((s) => s.id === id);
  if (i < 0) return { ok: false, status: 404, error: 'skill not found', code: 'not_found' };
  const prev = all[i];
  const name = patch && patch.name != null ? sanitizeName(patch.name) : prev.name;
  const steps = patch && patch.steps != null ? sanitizeSteps(patch.steps) : prev.steps;
  const description = patch && patch.description != null ? sanitizeDesc(patch.description) : (prev.description || '');
  if (!name) return { ok: false, status: 400, error: 'name required', code: 'name_required' };
  if (!steps) return { ok: false, status: 400, error: 'steps required', code: 'steps_required' };
  all[i] = Object.assign({}, prev, { name, steps, description, updatedAt: Date.now() });
  save(dataDir, all);
  return { ok: true, status: 200, skill: publicSkill(all[i]) };
}
function remove(dataDir, id) {
  if (!validId(id)) return { ok: false, status: 400, error: 'bad skill id', code: 'bad_id' };
  const all = load(dataDir);
  const next = all.filter((s) => s.id !== id);
  if (next.length === all.length) return { ok: false, status: 404, error: 'skill not found', code: 'not_found' };
  save(dataDir, next);
  return { ok: true, status: 200, id };
}
/** Text block appended to an agent's system prompt so it can follow its skills. */
function promptFor(dataDir, agent, max = 4000) {
  const skills = list(dataDir, agent);
  if (!skills.length) return '';
  const parts = skills.map((s) => `### ${s.name}${s.description ? ' — ' + s.description : ''}\n${s.steps}`);
  const text = 'Skills (saved procedures for this agent; follow them when they apply):\n\n' + parts.join('\n\n');
  return text.length > max ? text.slice(0, Math.max(0, max - 2)) + '\n…' : text;
}

module.exports = { AGENT_ID, SKILL_ID, NAME_MAX, STEPS_MAX, skillsFile, load, save, sanitizeName, sanitizeSteps, sanitizeAgent, slug, validId, publicSkill, list, get, create, update, remove, promptFor };
