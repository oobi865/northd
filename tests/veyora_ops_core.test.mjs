// Tests Veyora routines, skills and approvals (server/routine-core.js,
// server/skill-core.js, server/approval-core.js).
// Run: node tests/veyora_ops_core.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const __dirname = new URL('.', import.meta.url).pathname;
const ROOT = path.join(__dirname, '..');
const RoutineCore = require(path.join(ROOT, 'server', 'routine-core.js'));
const SkillCore = require(path.join(ROOT, 'server', 'skill-core.js'));
const ApprovalCore = require(path.join(ROOT, 'server', 'approval-core.js'));
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northd-ops-'));
try {
  // ---------- routines ----------
  ok(RoutineCore.load(dataDir).length === 0 && fs.existsSync(path.join(dataDir, 'veyora')) === false, 'empty routine store before any write');
  const bad = RoutineCore.create(dataDir, { prompt: 'x' });
  ok(!bad.ok && bad.status === 400 && bad.code === 'name_required', 'routine requires a name', bad);
  ok(RoutineCore.create(dataDir, { name: 'n' }).code === 'prompt_required', 'routine requires a prompt');
  ok(RoutineCore.create(dataDir, { name: 'n', prompt: 'p', freq: 'once' }).code === 'run_at_required', 'once routine requires runAt');
  ok(RoutineCore.create(dataDir, { name: 'n', prompt: 'p', freq: 'once', runAt: Date.now() - 1000 }).code === 'run_at_past', 'once routine must be in the future');
  ok(RoutineCore.create(dataDir, { name: 'n', prompt: 'p', freq: 'daily', deliver: 'mail' }).code === 'deliver_to_required', 'mail delivery requires deliverTo');
  ok(RoutineCore.create(dataDir, { name: 'n', prompt: 'p', deliver: 'mail', deliverTo: 'not-an-email' }).code === 'deliver_to_required', 'mail delivery validates the address');

  // daily: next occurrence at the given local time
  const d1 = RoutineCore.create(dataDir, { name: 'Morning brief', prompt: 'Summarize the news', freq: 'daily', time: '08:30', agent: 'scout' });
  ok(d1.ok && d1.status === 201 && d1.routine.id && d1.routine.freq === 'daily' && d1.routine.time === '08:30' && d1.routine.agent === 'scout' && d1.routine.enabled === true, 'creates a daily routine', d1);
  const base = new Date(2026, 0, 5, 9, 0, 0, 0).getTime(); // Jan 5 2026 09:00 local
  const nrDaily = RoutineCore.nextRun(d1.routine, base);
  const nd = new Date(nrDaily);
  ok(nd.getDate() === 6 && nd.getHours() === 8 && nd.getMinutes() === 30, 'daily nextRun rolls to tomorrow when time passed', nd.toString());
  const early = new Date(2026, 0, 5, 7, 0, 0, 0).getTime();
  const nrDaily2 = new Date(RoutineCore.nextRun(d1.routine, early));
  ok(nrDaily2.getDate() === 5 && nrDaily2.getHours() === 8 && nrDaily2.getMinutes() === 30, 'daily nextRun stays today when time is ahead', nrDaily2.toString());
  const todayEarly = new Date(); todayEarly.setHours(0, 1, 0, 0);
  ok(RoutineCore.due(dataDir, todayEarly.getTime()).every((r) => r.id !== d1.routine.id), 'daily routine not due before its slot');
  const tomorrowLate = new Date(); tomorrowLate.setDate(tomorrowLate.getDate() + 1); tomorrowLate.setHours(8, 31, 0, 0);
  ok(RoutineCore.due(dataDir, tomorrowLate.getTime()).some((r) => r.id === d1.routine.id), 'daily routine due after its slot', RoutineCore.due(dataDir, tomorrowLate.getTime()).map((r) => r.name));

  // weekly
  const w1 = RoutineCore.create(dataDir, { name: 'Weekly review', prompt: 'Review the week', freq: 'weekly', weekday: 5, time: '17:00' });
  ok(w1.ok && w1.routine.weekday === 5, 'creates a weekly routine', w1);
  const mon = new Date(2026, 0, 5, 12, 0, 0, 0).getTime(); // Monday Jan 5 2026
  const nrWeek = new Date(RoutineCore.nextRun(w1.routine, mon));
  ok(nrWeek.getDay() === 5 && nrWeek.getDate() === 9 && nrWeek.getHours() === 17, 'weekly nextRun lands on the chosen weekday', nrWeek.toString());
  const friLate = new Date(2026, 0, 9, 18, 0, 0, 0).getTime();
  const nrWeek2 = new Date(RoutineCore.nextRun(w1.routine, friLate));
  ok(nrWeek2.getDay() === 5 && nrWeek2.getDate() === 16, 'weekly nextRun rolls a week when this week passed', nrWeek2.toString());

  // interval
  const i1 = RoutineCore.create(dataDir, { name: 'Check inbox', prompt: 'Check', freq: 'interval', everyMinutes: 30 });
  ok(i1.ok && i1.routine.everyMinutes === 30, 'creates an interval routine', i1);
  const created = RoutineCore.load(dataDir).find((r) => r.id === i1.routine.id);
  const nrInt = RoutineCore.nextRun(created, created.createdAt + 1000);
  ok(nrInt === created.createdAt + 30 * 60000, 'interval nextRun is createdAt + everyMinutes', nrInt - created.createdAt);
  const nrIntLate = RoutineCore.nextRun(Object.assign({}, created, { lastRun: created.createdAt + 30 * 60000 }), created.createdAt + 95 * 60000);
  ok(nrIntLate === created.createdAt + 120 * 60000, 'interval nextRun rolls forward past now', nrIntLate - created.createdAt);
  ok(RoutineCore.sanitizeEvery(1) === 5 && RoutineCore.sanitizeEvery(999999) === 10080, 'interval minutes are clamped to 5..10080');

  // manual + disabled
  const m1 = RoutineCore.create(dataDir, { name: 'Manual', prompt: 'Do it', freq: 'manual' });
  ok(m1.ok && m1.routine.nextRun === null && RoutineCore.due(dataDir, Date.now() + 10 * 365 * 86400000).every((r) => r.id !== m1.routine.id), 'manual routines never come due');
  const off = RoutineCore.update(dataDir, d1.routine.id, { enabled: false });
  ok(off.ok && off.routine.enabled === false && off.routine.nextRun === null, 'disabling a routine clears nextRun', off);
  ok(!RoutineCore.due(dataDir, tomorrowLate.getTime()).some((r) => r.id === d1.routine.id), 'disabled routine is not due');
  ok(RoutineCore.update(dataDir, d1.routine.id, { enabled: true, time: '07:15' }).routine.time === '07:15', 'update edits fields and keeps the rest');
  ok(RoutineCore.update(dataDir, d1.routine.id, { name: 'x' }).routine.prompt === 'Summarize the news', 'update keeps unspecified fields');
  ok(RoutineCore.update(dataDir, 'nope', {}).status === 404, 'update unknown routine → 404');
  ok(RoutineCore.update(dataDir, '../x', {}).code === 'bad_id', 'update bad id → 400');

  // once
  const runAt = Date.now() + 60000;
  const o1 = RoutineCore.create(dataDir, { name: 'One shot', prompt: 'Ping', freq: 'once', runAt });
  ok(o1.ok && o1.routine.runAt === runAt && o1.routine.nextRun === runAt, 'once routine nextRun is runAt', o1);
  ok(RoutineCore.due(dataDir, runAt + 5).some((r) => r.id === o1.routine.id), 'once routine is due at runAt');
  ok(RoutineCore.due(dataDir, runAt - 5).every((r) => r.id !== o1.routine.id), 'once routine not due before runAt');
  const done = RoutineCore.markRun(dataDir, o1.routine.id, { ok: true, output: 'Pong' });
  ok(done && done.enabled === false && done.lastStatus === 'ok' && done.lastOutput === 'Pong' && done.runCount === 1 && done.nextRun === null && done.lastRun, 'markRun records output and retires a once routine', done);
  ok(RoutineCore.due(dataDir, runAt + 10).every((r) => r.id !== o1.routine.id), 'finished once routine is never due again');
  const re = RoutineCore.update(dataDir, o1.routine.id, { enabled: true });
  ok(re.ok && re.routine.runAt === null, 're-enabling a finished once routine asks for a fresh runAt', re);
  ok(RoutineCore.update(dataDir, o1.routine.id, { minutesFromNow: 5 }).routine.runAt > Date.now(), 'minutesFromNow schedules a fresh one-time slot');
  const failedRun = RoutineCore.markRun(dataDir, i1.routine.id, { ok: false, error: 'boom' });
  ok(failedRun && failedRun.lastStatus === 'error' && failedRun.lastError === 'boom' && failedRun.enabled === true, 'markRun records errors without disabling', failedRun);
  ok(RoutineCore.markRun(dataDir, 'missing', { ok: true }) === null, 'markRun unknown id → null');

  // persistence + sanitizers
  const raw = JSON.parse(fs.readFileSync(path.join(dataDir, 'veyora', 'routines.json'), 'utf8'));
  ok(Array.isArray(raw) && raw.length === RoutineCore.load(dataDir).length && raw.every((r) => typeof r.id === 'string'), 'routines persist to veyora/routines.json');
  ok(RoutineCore.sanitizeTime('25:99') === '09:00' && RoutineCore.sanitizeTime('7:5') === '07:05', 'time sanitizer');
  ok(RoutineCore.sanitizeWeekday(9) === 1 && RoutineCore.sanitizeWeekday(0) === 0 && RoutineCore.sanitizeWeekday('6') === 6, 'weekday sanitizer');
  ok(RoutineCore.sanitizeAgent('Bad Id!') === 'veyora' && RoutineCore.sanitizeAgent('scout') === 'scout', 'agent sanitizer');
  ok(RoutineCore.sanitizePrompt('  ' + 'x'.repeat(5000)).length === 4000, 'prompt is capped at 4000');
  ok(RoutineCore.sanitizeName('  a\nb  ') === 'a b' && RoutineCore.sanitizeName('x'.repeat(200)).length === 80, 'name is cleaned and capped');
  ok(RoutineCore.remove(dataDir, m1.routine.id).ok && RoutineCore.remove(dataDir, m1.routine.id).status === 404, 'remove deletes once, then 404');
  ok(!fs.existsSync(path.join(dataDir, 'veyora', 'routines.json.tmp')), 'no temp file left behind');

  // ---------- skills ----------
  ok(SkillCore.list(dataDir).length === 0, 'empty skill store');
  ok(SkillCore.create(dataDir, { name: 'x' }).code === 'steps_required', 'skill requires steps');
  ok(SkillCore.create(dataDir, { steps: 'x' }).code === 'name_required', 'skill requires a name');
  const s1 = SkillCore.create(dataDir, { agent: 'scout', name: 'Source Check!', description: 'Verify a claim', steps: '1. Find the primary source\n2. Quote it' });
  ok(s1.ok && s1.status === 201 && s1.skill.id === 'source-check' && s1.skill.agent === 'scout' && s1.skill.name === 'Source Check!', 'creates a skill with a slug id', s1);
  const s2 = SkillCore.create(dataDir, { agent: 'scout', name: 'Source Check', steps: 'other' });
  ok(s2.ok && s2.skill.id === 'source-check-2', 'duplicate names get a numeric suffix', s2);
  ok(SkillCore.create(dataDir, { agent: 'scout', name: 'X', steps: 'y', id: 'source-check' }).code === 'exists' && SkillCore.create(dataDir, { name: 'X', steps: 'y', id: 'source-check' }).status === 409, 'explicit duplicate id → 409');
  ok(SkillCore.create(dataDir, { name: 'X', steps: 'y', id: 'Bad Id' }).code === 'bad_id', 'explicit bad id → 400');
  const s3 = SkillCore.create(dataDir, { agent: 'veyora', name: 'Daily report', steps: 'Write a short report' });
  ok(s3.ok && SkillCore.list(dataDir, 'scout').length === 2 && SkillCore.list(dataDir, 'veyora').length === 1 && SkillCore.list(dataDir).length === 3, 'skills are scoped per agent');
  ok(SkillCore.list(dataDir, 'nobody').length === 0 && SkillCore.list(dataDir, 'Bad!').length === 1, 'unknown agent has no skills; bad agent id falls back to veyora');
  const up = SkillCore.update(dataDir, 'source-check', { steps: '1. Find two sources', description: 'Updated' });
  ok(up.ok && up.skill.steps === '1. Find two sources' && up.skill.description === 'Updated' && up.skill.name === 'Source Check!', 'update edits a skill', up);
  ok(SkillCore.update(dataDir, 'source-check', { steps: '  ' }).code === 'steps_required' && SkillCore.update(dataDir, 'missing', {}).status === 404, 'update validates');
  const prompt = SkillCore.promptFor(dataDir, 'scout');
  ok(/Skills \(saved procedures/.test(prompt) && prompt.includes('### Source Check! — Updated') && prompt.includes('1. Find two sources') && !prompt.includes('Daily report'), 'promptFor lists only this agent’s skills', prompt);
  ok(SkillCore.promptFor(dataDir, 'scribe') === '', 'agent without skills gets no block');
  ok(SkillCore.promptFor(dataDir, 'scout', 40).length <= 41 && SkillCore.promptFor(dataDir, 'scout', 40).endsWith('…'), 'promptFor respects max length');
  ok(SkillCore.get(dataDir, 'source-check').name === 'Source Check!' && SkillCore.get(dataDir, 'nope') === null, 'get by id');
  ok(SkillCore.remove(dataDir, 'source-check-2').ok && SkillCore.remove(dataDir, 'source-check-2').status === 404, 'remove skill');
  ok(SkillCore.sanitizeSteps('x'.repeat(9000)).length === 8000 && SkillCore.sanitizeName('x'.repeat(100)).length === 60, 'skill sanitizers cap length');
  ok(JSON.parse(fs.readFileSync(path.join(dataDir, 'veyora', 'skills.json'), 'utf8')).length === 2, 'skills persist to veyora/skills.json');

  // ---------- approvals ----------
  const defRules = ApprovalCore.getRules(dataDir);
  ok(ApprovalCore.ACTIONS.every((a) => defRules[a] === 'auto') && ApprovalCore.ACTIONS.length === 6, 'default rules are auto (existing behaviour unchanged)', defRules);
  ok(!ApprovalCore.needsApproval(dataDir, 'call') && !ApprovalCore.needsApproval(dataDir, 'not-an-action'), 'auto rule does not need approval');
  const set = ApprovalCore.setRules(dataDir, { call: 'ask', mail: 'ask', bogus: 'ask', shell: 'nope' });
  ok(set.ok && set.rules.call === 'ask' && set.rules.mail === 'ask' && set.rules.shell === 'auto' && !('bogus' in set.rules), 'setRules accepts known actions and values only', set.rules);
  ok(ApprovalCore.needsApproval(dataDir, 'call') && !ApprovalCore.needsApproval(dataDir, 'whatsapp'), 'needsApproval follows the rules');
  ok(ApprovalCore.summaryFor('call', { to: '+966500000000', message: 'Hi' }) === 'Call +966500000000: Hi', 'summaryFor call');
  ok(ApprovalCore.summaryFor('mail', { to: 'a@b.co', subject: 'Hi' }) === 'Email a@b.co — Hi', 'summaryFor mail');
  ok(ApprovalCore.summaryFor('buy_number', { number: '+1555' }) === 'Buy number +1555', 'summaryFor buy_number');
  ok(ApprovalCore.summaryFor('shell', { command: 'ls -la\nrm x' }) === 'Run command: ls -la', 'summaryFor shell takes the first line');
  const req1 = ApprovalCore.request(dataDir, { action: 'call', payload: { to: '+966500000000', message: 'Hi', token: 'secret' }, agent: 'scout', source: 'veyora' });
  ok(req1 && req1.id && req1.status === 'pending' && req1.action === 'call' && req1.summary === 'Call +966500000000: Hi' && req1.source === 'veyora' && req1.agent === 'scout', 'request queues a pending approval', req1);
  ok(ApprovalCore.request(dataDir, { action: 'nope', payload: {} }) === null, 'request rejects unknown actions');
  ok(ApprovalCore.listPending(dataDir).length === 1, 'listPending shows the queued approval');
  ok(ApprovalCore.decide(dataDir, req1.id, 'maybe').code === 'bad_decision', 'decide rejects bad decisions');
  ok(ApprovalCore.decide(dataDir, 'missing', 'approve').status === 404, 'decide unknown → 404');
  const denied = ApprovalCore.decide(dataDir, req1.id, 'deny');
  ok(denied.ok && denied.approval.status === 'denied' && denied.approval.decidedAt > 0, 'deny marks the approval denied', denied);
  ok(ApprovalCore.decide(dataDir, req1.id, 'approve').code === 'already_decided', 'an approval is decided once');
  ok(ApprovalCore.listPending(dataDir).length === 0, 'decided approvals leave the pending list');
  const req2 = ApprovalCore.request(dataDir, { action: 'mail', payload: { to: 'x@y.co', subject: 'S', body: 'B' } });
  const approved = ApprovalCore.decide(dataDir, req2.id, 'approve');
  ok(approved.ok && approved.approval.status === 'approved' && approved.approval.payload.to === 'x@y.co', 'approve marks it approved and keeps the payload', approved);
  const cleared = ApprovalCore.clearDecided(dataDir);
  ok(cleared.ok && cleared.removed === 2 && cleared.pending.length === 0 && ApprovalCore.get(dataDir, req2.id) === null, 'clearDecided removes decided entries', cleared);
  // stale pending approvals expire
  const store = ApprovalCore.load(dataDir);
  store.pending.push({ id: 'stale-1', action: 'call', summary: 'old', payload: {}, agent: 'veyora', source: 'ui', status: 'pending', createdAt: Date.now() - ApprovalCore.PENDING_TTL_MS - 1000, decidedAt: null });
  ApprovalCore.save(dataDir, store);
  ok(ApprovalCore.listPending(dataDir).length === 0 && ApprovalCore.decide(dataDir, 'stale-1', 'approve').code === 'not_found', 'pending approvals expire after 30 minutes');
  ok(JSON.parse(fs.readFileSync(path.join(dataDir, 'veyora', 'approvals.json'), 'utf8')).rules.call === 'ask', 'rules persist to veyora/approvals.json');
  ok(ApprovalCore.cleanRules({ call: 'ask', x: 1 }).call === 'ask' && ApprovalCore.cleanRules(null).mail === 'auto', 'cleanRules fills defaults');
} catch (e) {
  fail++; console.log('FAIL harness', e && e.stack || e);
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true });
}
console.log(`veyora ops core: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
