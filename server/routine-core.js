'use strict';
/**
 * Veyora routines — scheduled work that runs on the server.
 *
 * A routine is a saved prompt for a Veyora agent with a schedule (manual, once,
 * daily, weekly or every N minutes). Routines live in DATA_DIR/veyora/routines.json
 * so they survive restarts and keep running when no browser tab is open.
 * The server's runner supplies the model call; this module only owns the
 * data, the schedule math and the validation.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const AGENT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const NAME_MAX = 80;
const PROMPT_MAX = 4000;
const OUTPUT_MAX = 6000;
const FREQS = new Set(['manual', 'once', 'daily', 'weekly', 'interval']);
const MIN_EVERY = 5;
const MAX_EVERY = 10080; // one week in minutes
const DELIVER = new Set(['none', 'mail']);

// Data dir for Veyora state. Installs from before the Veyra -> Veyora rename
// kept everything in DATA_DIR/veyra; move that folder over once so existing
// routines are not lost (and fall back to it if the move is not possible).
function veyoraDataDir(dataDir) {
  const next = path.join(dataDir, 'veyora'), prev = path.join(dataDir, 'veyra');
  if (!fs.existsSync(next) && fs.existsSync(prev)) {
    try { fs.renameSync(prev, next); } catch { return prev; }
  }
  return next;
}
function routinesFile(dataDir) { return path.join(veyoraDataDir(dataDir), 'routines.json'); }
function load(dataDir) {
  try {
    const v = JSON.parse(fs.readFileSync(routinesFile(dataDir), 'utf8'));
    return Array.isArray(v) ? v.filter((r) => r && typeof r === 'object' && typeof r.id === 'string') : [];
  } catch { return []; }
}
function save(dataDir, list) {
  const file = routinesFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list.slice(0, 200), null, 2));
  fs.renameSync(tmp, file);
}
function sanitizeName(value) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
}
function sanitizePrompt(value) {
  return String(value == null ? '' : value).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, PROMPT_MAX);
}
function sanitizeTime(value) {
  const m = String(value == null ? '' : value).match(/^(\d{1,2}):(\d{1,2})$/);
  if (!m) return '09:00';
  const h = Number(m[1]), mm = Number(m[2]);
  if (h > 23 || mm > 59) return '09:00';
  return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}
function sanitizeWeekday(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 6 ? n : 1;
}
function sanitizeEvery(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 60;
  return Math.max(MIN_EVERY, Math.min(MAX_EVERY, n));
}
// Legacy agent id: records saved before the rename point at 'veyra'.
function sanitizeAgent(value) { const s = String(value == null ? '' : value).trim(); if (s === 'veyra') return 'veyora'; return AGENT_ID.test(s) ? s : 'veyora'; }
function sanitizeSkill(value) { const s = String(value == null ? '' : value).trim(); return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(s) ? s : ''; }
function sanitizeDeliver(value) { const s = String(value == null ? '' : value).trim(); return DELIVER.has(s) ? s : 'none'; }
function sanitizeEmail(value) {
  const s = String(value == null ? '' : value).trim().toLowerCase().slice(0, 200);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}
function validId(id) { return typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id); }

/** Next run timestamp (ms) for a routine, or null when it will not run again. */
function nextRun(r, now = Date.now()) {
  if (!r || !r.enabled) return null;
  const freq = r.freq;
  if (freq === 'manual') return null;
  if (freq === 'once') {
    if (r.lastRun) return null;
    const at = Number(r.runAt);
    return Number.isFinite(at) && at > 0 ? at : null;
  }
  const [h, m] = sanitizeTime(r.time).split(':').map(Number);
  if (freq === 'interval') {
    const every = sanitizeEvery(r.everyMinutes) * 60000;
    const base = Number(r.lastRun) || Number(r.createdAt) || now;
    let t = base + every;
    while (t <= now) t += every; // catch up to the next future slot
    return t;
  }
  if (freq === 'daily') {
    const d = new Date(now); d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  if (freq === 'weekly') {
    const target = sanitizeWeekday(r.weekday);
    const d = new Date(now); d.setHours(h, m, 0, 0);
    d.setDate(d.getDate() + ((target - d.getDay() + 7) % 7));
    if (d.getTime() <= now) d.setDate(d.getDate() + 7);
    return d.getTime();
  }
  return null;
}

function publicRoutine(r, now = Date.now()) {
  return {
    id: r.id, name: r.name, prompt: r.prompt, freq: r.freq, time: r.time || '09:00', weekday: r.weekday == null ? 1 : r.weekday,
    everyMinutes: r.everyMinutes || 60, runAt: r.runAt || null, enabled: !!r.enabled, agent: sanitizeAgent(r.agent), skill: r.skill || '',
    deliver: r.deliver || 'none', deliverTo: r.deliverTo || '',
    createdAt: r.createdAt || 0, updatedAt: r.updatedAt || 0,
    lastRun: r.lastRun || null, lastOutput: r.lastOutput || '', lastError: r.lastError || '', lastStatus: r.lastStatus || '',
    runCount: r.runCount || 0, nextRun: nextRun(r, now),
  };
}

function clean(input, prev) {
  const name = sanitizeName(input && input.name != null ? input.name : (prev && prev.name));
  const prompt = sanitizePrompt(input && input.prompt != null ? input.prompt : (prev && prev.prompt));
  const freqIn = input && input.freq;
  const freq = FREQS.has(freqIn) ? freqIn : (prev && FREQS.has(prev.freq) ? prev.freq : 'manual');
  const time = sanitizeTime(input && input.time != null ? input.time : (prev && prev.time));
  const weekday = sanitizeWeekday(input && input.weekday != null ? input.weekday : (prev && prev.weekday));
  const everyMinutes = sanitizeEvery(input && input.everyMinutes != null ? input.everyMinutes : (prev && prev.everyMinutes));
  const enabled = input && input.enabled != null ? !!input.enabled : (prev ? !!prev.enabled : true);
  const agent = sanitizeAgent(input && input.agent != null ? input.agent : (prev && prev.agent));
  const skill = sanitizeSkill(input && input.skill != null ? input.skill : (prev && prev.skill));
  const deliver = sanitizeDeliver(input && input.deliver != null ? input.deliver : (prev && prev.deliver));
  const deliverTo = sanitizeEmail(input && input.deliverTo != null ? input.deliverTo : (prev && prev.deliverTo));
  let runAt = prev && prev.runAt ? prev.runAt : null;
  if (input && input.runAt != null && input.runAt !== '') {
    const n = Number(input.runAt);
    runAt = Number.isFinite(n) && n > 0 ? n : null;
  } else if (input && input.minutesFromNow != null) {
    const mins = Number(input.minutesFromNow);
    if (Number.isFinite(mins) && mins > 0) runAt = Date.now() + Math.min(43200, mins) * 60000;
  }
  return { name, prompt, freq, time, weekday, everyMinutes, runAt, enabled, agent, skill, deliver, deliverTo };
}

function create(dataDir, input) {
  const c = clean(input, null);
  if (!c.name) return { ok: false, status: 400, error: 'name required', code: 'name_required' };
  if (!c.prompt) return { ok: false, status: 400, error: 'prompt required', code: 'prompt_required' };
  if (c.freq === 'once' && !c.runAt) return { ok: false, status: 400, error: 'runAt (or minutesFromNow) is required for a one-time routine', code: 'run_at_required' };
  if (c.freq === 'once' && c.runAt <= Date.now()) return { ok: false, status: 400, error: 'runAt must be in the future', code: 'run_at_past' };
  if (c.deliver === 'mail' && !c.deliverTo) return { ok: false, status: 400, error: 'deliverTo email is required when delivering by mail', code: 'deliver_to_required' };
  const list = load(dataDir);
  const now = Date.now();
  const r = Object.assign({ id: randomUUID(), createdAt: now, updatedAt: now, lastRun: null, lastOutput: '', lastError: '', lastStatus: '', runCount: 0 }, c);
  list.push(r);
  save(dataDir, list);
  return { ok: true, status: 201, routine: publicRoutine(r, now) };
}

function update(dataDir, id, patch) {
  if (!validId(id)) return { ok: false, status: 400, error: 'bad routine id', code: 'bad_id' };
  const list = load(dataDir);
  const i = list.findIndex((r) => r.id === id);
  if (i < 0) return { ok: false, status: 404, error: 'routine not found', code: 'not_found' };
  const prev = list[i];
  const c = clean(patch || {}, prev);
  if (!c.name) return { ok: false, status: 400, error: 'name required', code: 'name_required' };
  if (!c.prompt) return { ok: false, status: 400, error: 'prompt required', code: 'prompt_required' };
  if (c.freq === 'once' && !c.runAt) return { ok: false, status: 400, error: 'runAt is required for a one-time routine', code: 'run_at_required' };
  if (c.deliver === 'mail' && !c.deliverTo) return { ok: false, status: 400, error: 'deliverTo email is required when delivering by mail', code: 'deliver_to_required' };
  // Re-enabling or rescheduling a finished one-time routine gives it a fresh slot.
  const next = Object.assign({}, prev, c, { updatedAt: Date.now() });
  if (c.freq === 'once' && c.enabled && prev.freq === 'once' && prev.lastRun && !(patch && (patch.runAt != null || patch.minutesFromNow != null))) {
    next.runAt = null;
  }
  list[i] = next;
  save(dataDir, list);
  return { ok: true, status: 200, routine: publicRoutine(next) };
}

function remove(dataDir, id) {
  if (!validId(id)) return { ok: false, status: 400, error: 'bad routine id', code: 'bad_id' };
  const list = load(dataDir);
  const next = list.filter((r) => r.id !== id);
  if (next.length === list.length) return { ok: false, status: 404, error: 'routine not found', code: 'not_found' };
  save(dataDir, next);
  return { ok: true, status: 200, id };
}

/**
 * The most recent scheduled slot at or before `now` (null when the routine
 * has no schedule yet). A routine is due when that slot is newer than its
 * last run — so a daily 08:30 routine that missed its slot still runs once.
 */
function lastSlot(r, now = Date.now()) {
  if (!r || !r.enabled) return null;
  if (r.freq === 'once') {
    if (r.lastRun) return null;
    const at = Number(r.runAt);
    return Number.isFinite(at) && at > 0 && at <= now ? at : null;
  }
  if (r.freq === 'interval') {
    const every = sanitizeEvery(r.everyMinutes) * 60000;
    const base = Number(r.lastRun) || Number(r.createdAt) || now;
    return base + every <= now ? base + every : null;
  }
  const [h, m] = sanitizeTime(r.time).split(':').map(Number);
  const d = new Date(now); d.setHours(h, m, 0, 0);
  if (r.freq === 'daily') {
    if (d.getTime() > now) d.setDate(d.getDate() - 1);
    return d.getTime();
  }
  if (r.freq === 'weekly') {
    const target = sanitizeWeekday(r.weekday);
    d.setDate(d.getDate() - ((d.getDay() - target + 7) % 7));
    if (d.getTime() > now) d.setDate(d.getDate() - 7);
    return d.getTime();
  }
  return null;
}
/** Routines that are due at `now` (enabled and a scheduled slot has passed since the last run). */
function due(dataDir, now = Date.now()) {
  return load(dataDir).filter((r) => {
    if (!r.enabled || r.freq === 'manual') return false;
    const slot = lastSlot(r, now);
    if (slot == null) return false;
    // A routine never fires for a slot from before it existed (or from before
    // its last edit that re-armed it); markRun records lastRun.
    const since = Math.max(Number(r.lastRun) || 0, r.freq === 'once' ? 0 : (Number(r.createdAt) || 0));
    return slot > since;
  });
}

function markRun(dataDir, id, { ok, output, error, note, at } = {}) {
  const list = load(dataDir);
  const i = list.findIndex((r) => r.id === id);
  if (i < 0) return null;
  const r = list[i];
  r.lastRun = at || Date.now();
  r.runCount = (r.runCount || 0) + 1;
  if (ok) { r.lastOutput = String(output || '').slice(0, OUTPUT_MAX); r.lastError = String(note || '').slice(0, 600); r.lastStatus = 'ok'; }
  else { r.lastError = String(error || 'Routine failed').slice(0, 600); r.lastStatus = 'error'; }
  if (r.freq === 'once') r.enabled = false;
  r.updatedAt = Date.now();
  list[i] = r;
  save(dataDir, list);
  return publicRoutine(r);
}

module.exports = {
  AGENT_ID, NAME_MAX, PROMPT_MAX, OUTPUT_MAX, FREQS, MIN_EVERY, MAX_EVERY, DELIVER,
  routinesFile, load, save, sanitizeName, sanitizePrompt, sanitizeTime, sanitizeWeekday, sanitizeEvery, sanitizeAgent, sanitizeSkill, sanitizeEmail,
  validId, nextRun, lastSlot, publicRoutine, create, update, remove, due, markRun,
};
