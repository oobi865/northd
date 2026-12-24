// Tests the toad mascot definition extracted from NorthD/app.js.
// Run: node tests/mascot.test.mjs
import fs from 'fs';
import path from 'path';

const __dirname = new URL('.', import.meta.url).pathname;
const app = fs.readFileSync(path.join(__dirname, '..', 'NorthD', 'app.js'), 'utf8');
const m = app.match(/\/\/ === TESTABLE: toad ===([\s\S]*?)\/\/ === END TESTABLE ===/);
if (!m) { console.error('Toad testable block not found in app.js'); process.exit(1); }

const sandbox = { console, JSON, String, Number, Math };
const factory = new Function(...Object.keys(sandbox), m[1] + "\nreturn { TOAD_QUIPS, buildToadSVG };");
const { TOAD_QUIPS, buildToadSVG } = factory(...Object.values(sandbox));

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.log('FAIL', name); } };

ok(Array.isArray(TOAD_QUIPS) && TOAD_QUIPS.length >= 6, `quips >= 6 (got ${TOAD_QUIPS.length})`);
ok(TOAD_QUIPS.every((q) => typeof q === 'string' && q.trim().length > 3), 'all quips non-trivial strings');
ok(new Set(TOAD_QUIPS).size === TOAD_QUIPS.length, 'quips unique');

const svg = buildToadSVG();
ok(typeof svg === 'string' && svg.startsWith('<svg'), 'buildToadSVG returns an svg string');
ok(svg.includes('aria-label="NorthD toad mascot"'), 'toad has an accessible label');
ok((svg.match(/r="23"/g) || []).length === 2, 'two eye whites');
ok(svg.includes('toad-eyes') && svg.includes('toad-bob'), 'toad has blink + bob animation hooks');
ok(svg.includes('<path d="M78 128'), 'wide toad smile path present');
ok((svg.match(/#5fa83a/g) || []).length >= 5, 'warts/details in toad green');
ok(svg.includes('toadSkinGrad'), 'toad has a skin gradient');

console.log(`mascot: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
