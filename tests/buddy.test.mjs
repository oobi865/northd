// Tests the weekly buddy easter egg in BOTH hosts (new tab + terminal),
// plus ISO-week bucketing and per-week determinism. Run: node tests/buddy.test.mjs
import fs from 'fs';
import path from 'path';

const __dirname = new URL('.', import.meta.url).pathname;
const app = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'app.js'), 'utf8');
const start = app.indexOf('  /* ---------- weekly easter egg');
const end = app.indexOf('  /* ---------- command palette');
if (start < 0 || end < 0 || end <= start) {
  console.error('Could not locate the buddy helpers in NorthD/app.js');
  process.exit(1);
}
const block = app.slice(start, end)
  .split('\n')
  .map((l) => (l.startsWith('  ') ? l.slice(2) : l))
  .join('\n');

const esc = (s) => String(s);
const sandbox = { console, Date, Math, JSON, String, Number, esc, setInterval: () => 0, clearInterval: () => {} };
const factory = new Function(...Object.keys(sandbox), block + "\nreturn { weekKey, buddyForWeek };");
const { weekKey, buddyForWeek } = factory(...Object.values(sandbox));

let pass = 0, fail = 0;
const eq = (a, b, m) => { if (a === b) pass++; else { fail++; console.log('FAIL', m, 'got', a, 'want', b); } };

// ISO-week bucketing (2026-12-24 is a Thursday -> week of Mon 21 .. Sun 27)
const wed = weekKey(new Date(2026, 11, 24));
eq(weekKey(new Date(2026, 11, 21)), wed, 'Monday in same week');
eq(weekKey(new Date(2026, 11, 27)), wed, 'Sunday in same week');
eq(wed !== weekKey(new Date(2026, 11, 28)), true, 'next week differs');
eq(wed !== weekKey(new Date(2026, 11, 20)), true, 'previous week differs');

// determinism + shape
const b1 = buddyForWeek(wed);
const b2 = buddyForWeek(weekKey(new Date(2026, 11, 25)));
eq(b1.name, b2.name, 'deterministic name');
eq(b1.line, b2.line, 'deterministic line');
eq(/^\d{4}-W\d{2}$/.test(wed), true, 'weekKey format');
eq(typeof b1.name === 'string' && b1.name.length > 0, true, 'buddy name');
eq(typeof b1.line === 'string' && b1.line.length > 0, true, 'buddy line');
eq(b1.hue >= 0 && b1.hue < 360, true, 'buddy hue');

// buddies vary across weeks
const seen = new Set();
for (let i = 0; i < 20; i++) {
  const k = weekKey(new Date(Date.UTC(2026, 0, 5 + i * 7)));
  const b = buddyForWeek(k);
  seen.add(b.name + '|' + b.line);
}
eq(seen.size >= 15, true, 'buddies vary across weeks');

// multi-host: new tab + terminal both render, and hatching in one hatches both
function makeEl() { return { innerHTML: '', querySelector: () => null, addEventListener() {}, animate() {} }; }
const els = { ntBuddy: makeEl(), termBuddy: makeEl() };
const $ = (sel) => (sel === '#ntBuddy' ? els.ntBuddy : sel === '#termBuddy' ? els.termBuddy : null);
const data = { buddyWeek: null };
const saveData = () => {};
let toastMsg = '';
const P = { toast: (m) => { toastMsg = m; } };
const s2 = { console, Date, Math, JSON, String, Number, esc, $, data, saveData, P, setInterval: () => 0, clearInterval: () => {} };
const fn2 = new Function(...Object.keys(s2), block + "\nreturn { buddyHosts, renderBuddy, hatchBuddy };");
const { buddyHosts, renderBuddy, hatchBuddy } = fn2(...Object.values(s2));

eq(buddyHosts().length, 2, 'two hosts discovered');
renderBuddy();
eq(els.ntBuddy.innerHTML.includes('buddy-card egg'), true, 'new tab shows egg');
eq(els.termBuddy.innerHTML.includes('buddy-card egg'), true, 'terminal shows egg');
hatchBuddy(els.termBuddy);
eq(data.buddyWeek, weekKey(), 'buddy week recorded after hatch');
eq(els.ntBuddy.innerHTML.includes('buddy-card hatched'), true, 'new tab now hatched');
eq(els.termBuddy.innerHTML.includes('buddy-card hatched'), true, 'terminal now hatched');
eq(toastMsg.length > 0, true, 'toast shown on hatch');

console.log(`buddy: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
