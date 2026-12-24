// Tests the weekly buddy easter-egg helpers extracted from NorthD/app.js.
// Verifies ISO-week bucketing, per-week determinism, and that buddies vary.
// Run: node tests/buddy.test.mjs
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

const sandbox = { console, Date, Math, JSON, String, Number };
const factory = new Function(...Object.keys(sandbox), block + "\nreturn { weekKey, buddyForWeek };");
const { weekKey, buddyForWeek } = factory(...Object.values(sandbox));

let pass = 0, fail = 0;
const eq = (a, b, m) => { if (a === b) pass++; else { fail++; console.log('FAIL', m, 'got', a, 'want', b); } };

// 2026-12-24 is a Thursday -> ISO week Mon Dec 21 .. Sun Dec 27.
const wed = weekKey(new Date(2026, 11, 24));
eq(weekKey(new Date(2026, 11, 21)), wed, 'Monday in same week');
eq(weekKey(new Date(2026, 11, 27)), wed, 'Sunday in same week');
eq(wed !== weekKey(new Date(2026, 11, 28)), true, 'next week differs');
eq(wed !== weekKey(new Date(2026, 11, 20)), true, 'previous week differs');

// determinism within a week
const b1 = buddyForWeek(wed);
const b2 = buddyForWeek(weekKey(new Date(2026, 11, 25)));
eq(b1.name, b2.name, 'deterministic name');
eq(b1.line, b2.line, 'deterministic line');

// shape + format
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

console.log(`buddy: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
