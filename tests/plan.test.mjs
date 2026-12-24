// Tests the plan parser and diff renderer extracted from NorthD/app.js.
// Run: node tests/plan.test.mjs
import fs from 'fs';
import path from 'path';

const __dirname = new URL('.', import.meta.url).pathname;
const app = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'app.js'), 'utf8');
const m = app.match(/\/\/ === TESTABLE: parsePlan\/renderDiff ===([\s\S]*?)\/\/ === END TESTABLE ===/);
if (!m) { console.error('Testable block not found in app.js'); process.exit(1); }

const esc = (s) => String(s);
const factory = new Function('console', 'JSON', 'String', 'Number', 'esc', m[1] + "\nreturn { parsePlan, renderDiff };");
const { parsePlan, renderDiff } = factory(console, JSON, String, Number, esc);

let pass = 0, fail = 0;
const eq = (a, b, m) => { if (a === b) pass++; else { fail++; console.log('FAIL', m, 'got', JSON.stringify(a), 'want', JSON.stringify(b)); } };

eq(parsePlan('1. Do the thing\n2. Do the other\nThen answer.').join('|'), 'Do the thing|Do the other', 'parsePlan leading steps');
eq(parsePlan('Prose first.\n1. Not a plan start').length, 1, 'parsePlan lenient after prose');
eq(parsePlan('just prose, no numbers').length, 0, 'parsePlan no numbers = 0');
eq(parsePlan('1. Only one').length, 1, 'parsePlan single step');
eq(parsePlan('').length, 0, 'parsePlan empty');

const d = { lines: [{ type: 'equal', line: 'a' }, { type: 'del', line: 'b' }, { type: 'add', line: 'c' }], added: 1, removed: 1 };
const out = renderDiff(d);
eq(out.includes('d-add') && out.includes('+ c'), true, 'renderDiff add');
eq(out.includes('d-del') && out.includes('- b'), true, 'renderDiff del');
eq(out.includes('d-eq') && out.includes(' a'), true, 'renderDiff equal');
eq(renderDiff({ lines: [{ type: 'eq-summary', line: 'skipped' }] }), 'skipped', 'renderDiff summary passthrough');

console.log(`plan/diff: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
