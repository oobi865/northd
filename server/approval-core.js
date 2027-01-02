'use strict';
/**
 * Veyora approvals — rules that decide which side-effect actions must wait for
 * a person, and the queue of actions waiting right now.
 *
 * Actions: "call" (place a phone call), "mail" (send email), "whatsapp" (send
 * a WhatsApp message), "buy_number" (spend money on a Twilio number),
 * "release_number" (give a number back), "shell" (run a shell command on the
 * cloud computer).
 *
 * Each action has a rule: "auto" (runs immediately, the default so existing
 * behaviour is unchanged) or "ask" (waits for a person). Turn an action to
 * "ask" in the Veyora panel or via POST /api/veyora/approvals/rules.
 * A request that needs approval returns 428 { code: 'approval_required',
 * approval: {...} }; approving it executes the action once and returns the
 * real result. Everything lives in DATA_DIR/veyora/approvals.json.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const ACTIONS = ['call', 'mail', 'whatsapp', 'buy_number', 'release_number', 'shell'];
const DEFAULT_RULES = {
  call: 'auto', mail: 'auto', whatsapp: 'auto', buy_number: 'auto', release_number: 'auto', shell: 'auto',
};
const RULE_VALUES = new Set(['ask', 'auto']);
const PENDING_TTL_MS = 30 * 60 * 1000; // an approval left waiting for 30 min goes stale
const SUMMARY_MAX = 300;

// Data dir for Veyora state. Installs from before the Veyra -> Veyora rename
// kept everything in DATA_DIR/veyra; move that folder over once so existing
// approval rules and pending actions are not lost.
function veyoraDataDir(dataDir) {
  const next = path.join(dataDir, 'veyora'), prev = path.join(dataDir, 'veyra');
  if (!fs.existsSync(next) && fs.existsSync(prev)) {
    try { fs.renameSync(prev, next); } catch { return prev; }
  }
  return next;
}
function approvalsFile(dataDir) { return path.join(veyoraDataDir(dataDir), 'approvals.json'); }
function emptyStore() { return { rules: Object.assign({}, DEFAULT_RULES), pending: [] }; }
function load(dataDir) {
  try {
    const v = JSON.parse(fs.readFileSync(approvalsFile(dataDir), 'utf8'));
    if (!v || typeof v !== 'object') return emptyStore();
    const rules = Object.assign({}, DEFAULT_RULES);
    if (v.rules && typeof v.rules === 'object') {
      for (const a of ACTIONS) if (RULE_VALUES.has(v.rules[a])) rules[a] = v.rules[a];
    }
    const pending = Array.isArray(v.pending) ? v.pending.filter((p) => p && typeof p.id === 'string' && ACTIONS.includes(p.action)) : [];
    return { rules, pending };
  } catch { return emptyStore(); }
}
function save(dataDir, store) {
  const file = approvalsFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ rules: store.rules, pending: store.pending.slice(-100) }, null, 2));
  fs.renameSync(tmp, file);
}
function cleanRules(rules) {
  const out = Object.assign({}, DEFAULT_RULES);
  if (rules && typeof rules === 'object') for (const a of ACTIONS) if (RULE_VALUES.has(rules[a])) out[a] = rules[a];
  return out;
}
function publicRules(store) { return Object.assign({}, store.rules); }
function getRules(dataDir) { return publicRules(load(dataDir)); }
function setRules(dataDir, patch) {
  const store = load(dataDir);
  const next = Object.assign({}, store.rules);
  if (patch && typeof patch === 'object') for (const a of ACTIONS) if (RULE_VALUES.has(patch[a])) next[a] = patch[a];
  store.rules = next;
  save(dataDir, store);
  return { ok: true, rules: publicRules(store) };
}
function needsApproval(dataDir, action) {
  if (!ACTIONS.includes(action)) return false;
  const store = load(dataDir);
  return store.rules[action] !== 'auto';
}
function prune(store, now = Date.now()) {
  // Drop pending requests that went stale; decided ones stay as history until cleared.
  store.pending = store.pending.filter((p) => p.status !== 'pending' || now - (p.createdAt || 0) < PENDING_TTL_MS);
}
/** Queue an action for approval. Returns the public pending record. */
function request(dataDir, { action, summary, payload, agent, source } = {}) {
  if (!ACTIONS.includes(action)) return null;
  const store = load(dataDir);
  prune(store);
  const rec = {
    id: randomUUID(), action, summary: String(summary || summaryFor(action, payload)).replace(/\s+/g, ' ').slice(0, SUMMARY_MAX),
    payload: payload && typeof payload === 'object' ? payload : {}, agent: String(agent || 'veyora').trim() === 'veyra' ? 'veyora' : String(agent || 'veyora').slice(0, 64),
    source: String(source || 'ui').slice(0, 24), status: 'pending', createdAt: Date.now(), decidedAt: null,
  };
  store.pending.push(rec);
  save(dataDir, store);
  return publicPending(rec);
}
function publicPending(p) {
  return { id: p.id, action: p.action, summary: p.summary, payload: p.payload || {}, agent: p.agent === 'veyra' ? 'veyora' : (p.agent || 'veyora'), source: p.source || 'ui', status: p.status, createdAt: p.createdAt || 0, decidedAt: p.decidedAt || null };
}
function listPending(dataDir) {
  const store = load(dataDir);
  prune(store);
  save(dataDir, store);
  return store.pending.filter((p) => p.status === 'pending').map(publicPending);
}
function get(dataDir, id) {
  const store = load(dataDir);
  const p = store.pending.find((x) => x.id === id);
  return p ? publicPending(p) : null;
}
/** Mark a pending action approved/denied. Returns {ok, approval} or {ok:false,status,error,code}. */
function decide(dataDir, id, decision) {
  const store = load(dataDir);
  prune(store);
  const p = store.pending.find((x) => x.id === id);
  if (!p) return { ok: false, status: 404, error: 'approval not found or expired', code: 'not_found' };
  if (p.status !== 'pending') return { ok: false, status: 409, error: 'this approval was already decided', code: 'already_decided', approval: publicPending(p) };
  if (decision !== 'approve' && decision !== 'deny') return { ok: false, status: 400, error: 'decision must be approve or deny', code: 'bad_decision' };
  p.status = decision === 'approve' ? 'approved' : 'denied';
  p.decidedAt = Date.now();
  save(dataDir, store);
  return { ok: true, status: 200, approval: publicPending(p) };
}
function clearDecided(dataDir) {
  const store = load(dataDir);
  prune(store);
  const before = store.pending.length;
  store.pending = store.pending.filter((p) => p.status === 'pending');
  save(dataDir, store);
  return { ok: true, removed: before - store.pending.length, pending: store.pending.map(publicPending) };
}
function summaryFor(action, payload) {
  const p = payload || {};
  if (action === 'call') return `Call ${p.to || '?'}${p.message ? ': ' + String(p.message).slice(0, 90) : ''}`;
  if (action === 'mail') return `Email ${p.to || '?'}${p.subject ? ' — ' + String(p.subject).slice(0, 90) : ''}`;
  if (action === 'whatsapp') return `WhatsApp ${p.to || '?'}${p.message ? ': ' + String(p.message).slice(0, 80) : ''}`;
  if (action === 'buy_number') return `Buy number ${p.number || '?'}`;
  if (action === 'release_number') return `Release number ${p.sid || '?'}`;
  if (action === 'shell') return `Run command: ${String(p.command || '').split('\n')[0].slice(0, 120)}`;
  return action;
}

module.exports = { ACTIONS, DEFAULT_RULES, RULE_VALUES, PENDING_TTL_MS, approvalsFile, emptyStore, load, save, cleanRules, getRules, setRules, needsApproval, request, listPending, get, decide, clearDecided, summaryFor };
