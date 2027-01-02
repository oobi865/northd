// Tests the Veyora agent store (server/agent-core.js).
// Run: node tests/agent_core.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = new URL('.', import.meta.url).pathname;
const ROOT = path.join(__dirname, '..');
const AgentCore = require(path.join(ROOT, 'server', 'agent-core.js'));

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northd-agents-'));
try {
  const store = AgentCore.createAgentStore({
    dataDir,
    seedDir: path.join(ROOT, 'NorthD', 'veyora', 'agents'),
    veyoraDir: path.join(ROOT, 'NorthD', 'veyora'),
  });
  // Seeding built-ins into DATA_DIR (never into the repo).
  const seeded = store.list();
  ok(seeded.length === 3 && seeded[0].id === 'veyora' && seeded[0].default === true, 'seeds veyora first', seeded);
  ok(seeded.some((a) => a.id === 'scout' && a.builtin) && seeded.some((a) => a.id === 'scribe' && a.builtin), 'seeds scout + scribe as built-in');
  ok(seeded.every((a) => a.owner === 'system' && a.creator === 'builtin'), 'built-ins are marked builtin');
  const veyora = store.get('veyora');
  ok(veyora && veyora.identity.length > 0 && veyora.soul.length > 0 && veyora.memory.length > 0, 'veyora files seeded from repo');
  ok(!fs.existsSync(path.join(ROOT, 'NorthD', 'veyora', 'agents', 'index.json.tmp')), 'no temp index left behind');
  ok(fs.existsSync(path.join(dataDir, 'veyora', 'agents', 'index.json')), 'index lives in DATA_DIR');

  // Create by id, with persona + description.
  const c1 = store.create({ id: 'tutor', name: 'Tutor', description: 'Patient math tutor', persona: 'Asks one question at a time.', owner: 'local', creator: 'user' });
  ok(c1.ok && c1.status === 201 && c1.agent.id === 'tutor', 'creates agent with explicit id', c1);
  ok(c1.agent.identity.includes('Tutor') && c1.agent.identity.includes('Asks one question at a time.') && c1.agent.identity.includes('Patient math tutor'), 'identity template carries name, description, persona');
  ok(c1.agent.soul.includes('Tutor') && c1.agent.memory.includes('Tutor'), 'soul + memory templates written');
  ok(c1.agent.creator === 'user' && c1.agent.owner === 'local' && c1.agent.builtin === false, 'created agent records creator + owner');
  const dup = store.create({ id: 'tutor', name: 'Tutor 2' });
  ok(!dup.ok && dup.status === 409 && dup.code === 'exists', 'duplicate id refused with 409', dup);

  // Create without id: slugified, unique.
  const c2 = store.create({ name: 'Study Buddy', creator: 'veyora' });
  ok(c2.ok && c2.agent.id === 'study-buddy' && c2.agent.creator === 'veyora', 'auto id from name + creator veyora', c2.agent);
  const c3 = store.create({ name: 'Study Buddy' });
  ok(c3.ok && c3.agent.id === 'study-buddy-2', 'second same-name agent gets unique id', c3.agent);
  const c4 = store.create({ name: '   ' });
  ok(!c4.ok && c4.status === 400 && c4.code === 'name_required', 'blank name refused');
  const c5 = store.create({ id: 'Bad Id!', name: 'X' });
  ok(!c5.ok && c5.status === 400 && c5.code === 'bad_id', 'bad id refused');
  const c6 = store.create({ id: 'veyora', name: 'Fake' });
  ok(!c6.ok && c6.status === 409, 'cannot recreate veyora id');
  const c7 = store.create({ id: '../evil', name: 'Evil' });
  ok(!c7.ok && c7.status === 400, 'path traversal id refused');
  const c8 = store.create({ name: 'عربي agent' });
  ok(c8.ok && /^[a-z0-9][a-z0-9_-]*$/.test(c8.agent.id), 'non-latin name still yields a valid id', c8.agent && c8.agent.id);

  // Edit + ownership.
  const s1 = store.saveFile('tutor', 'soul', 'Warm and brief.', { owner: 'local' });
  ok(s1.ok && store.get('tutor').soul === 'Warm and brief.', 'save soul file');
  const s2 = store.saveFile('tutor', 'identity', 42, { owner: 'local' });
  ok(!s2.ok && s2.status === 400, 'non-string content refused');
  const s3 = store.saveFile('tutor', 'bogus', 'x', { owner: 'local' });
  ok(!s3.ok && s3.status === 400, 'unknown file key refused');
  const s4 = store.saveFile('ghost', 'soul', 'x', { owner: 'local' });
  ok(!s4.ok && s4.status === 404, 'unknown agent save 404');
  const owned = store.create({ id: 'private-tutor', name: 'Private', owner: 'alice' });
  ok(owned.ok && owned.agent.owner === 'alice', 'owner recorded');
  ok(!store.saveFile('private-tutor', 'soul', 'hijack', { owner: 'bob' }).ok && store.saveFile('private-tutor', 'soul', 'hijack', { owner: 'bob' }).status === 403, 'other user cannot edit');
  ok(store.saveFile('private-tutor', 'soul', 'mine', { owner: 'alice' }).ok, 'owner can edit');
  ok(!store.remove('private-tutor', { owner: 'bob' }).ok && store.remove('private-tutor', { owner: 'bob' }).status === 403, 'other user cannot delete');
  ok(store.remove('private-tutor', { owner: 'alice' }).ok, 'owner can delete');

  // Update meta.
  const u1 = store.updateMeta('tutor', { name: 'Math Tutor', description: 'Algebra + geometry' }, { owner: 'local' });
  ok(u1.ok && u1.agent.name === 'Math Tutor' && u1.agent.description === 'Algebra + geometry', 'update name + description');
  ok(!store.updateMeta('tutor', { name: '  ' }, { owner: 'local' }).ok, 'blank name refused on update');

  // Built-in protection.
  const d1 = store.remove('veyora', { owner: 'local' });
  ok(!d1.ok && d1.status === 403 && d1.code === 'builtin_agent', 'veyora cannot be deleted');
  const d2 = store.remove('scout', { owner: 'local' });
  ok(!d2.ok && d2.status === 403, 'scout cannot be deleted');
  ok(store.saveFile('scout', 'soul', 'Sharper.', { owner: 'local' }).ok, 'built-ins remain editable');
  const d3 = store.remove('tutor', { owner: 'local' });
  ok(d3.ok && !store.get('tutor') && !store.list().some((a) => a.id === 'tutor'), 'delete removes agent from index + disk');
  ok(!fs.existsSync(path.join(dataDir, 'veyora', 'agents', 'tutor')), 'delete removes its folder');
  ok(store.remove('tutor', { owner: 'local' }).status === 404, 'deleting twice gives 404');

  // Persistence: a fresh store on the same data dir sees the same agents.
  const store2 = AgentCore.createAgentStore({ dataDir, seedDir: path.join(ROOT, 'NorthD', 'veyora', 'agents'), veyoraDir: path.join(ROOT, 'NorthD', 'veyora') });
  const list2 = store2.list();
  ok(list2.some((a) => a.id === 'study-buddy' && a.creator === 'veyora') && list2.some((a) => a.id === 'study-buddy-2'), 'agents persist across restarts');
  ok(store2.get('study-buddy-2').identity.includes('Study Buddy'), 'files persist across restarts');

  // Legacy alias: clients from before the rename still ask for agent id 'veyra'.
  ok(store.get('veyra') && store.get('veyra').id === 'veyora' && store.get('veyra').default === true, 'legacy agent id veyra resolves to veyora');
  ok(AgentCore.canonicalId('veyra') === 'veyora' && AgentCore.canonicalId('tutor') === 'tutor', 'canonicalId only rewrites the legacy id');
  // Legacy data dir: a DATA_DIR/veyra from before the rename moves to DATA_DIR/veyora
  // and the old default agent keeps its memory under the new id.
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'northd-agents-legacy-'));
  try {
    fs.mkdirSync(path.join(legacyDir, 'veyra', 'agents', 'veyra'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'veyra', 'agents', 'index.json'), JSON.stringify([
      { id: 'veyra', name: 'Veyra', description: 'Old default', builtin: true, creator: 'builtin', owner: 'system', createdAt: 0, updatedAt: 0 },
    ], null, 2));
    fs.writeFileSync(path.join(legacyDir, 'veyra', 'agents', 'veyra', 'memory.md'), '# Old memory\nKeep me.\n');
    const legacyStore = AgentCore.createAgentStore({ dataDir: legacyDir, seedDir: path.join(ROOT, 'NorthD', 'veyora', 'agents'), veyoraDir: path.join(ROOT, 'NorthD', 'veyora') });
    const migrated = legacyStore.list();
    ok(migrated.length === 3 && migrated[0].id === 'veyora' && !migrated.some((a) => a.id === 'veyra'), 'legacy veyra agent entry migrates to veyora', migrated);
    ok(fs.existsSync(path.join(legacyDir, 'veyora', 'agents', 'index.json')) && !fs.existsSync(path.join(legacyDir, 'veyra')), 'DATA_DIR/veyra moves to DATA_DIR/veyora');
    ok(legacyStore.get('veyora').memory.includes('Keep me.'), 'migrated default agent keeps its memory');
  } finally { fs.rmSync(legacyDir, { recursive: true, force: true }); }
  // Sanitizers.
  ok(AgentCore.idFromName('Hello, World! 2026') === 'hello-world-2026', 'idFromName slugifies');
  ok(AgentCore.idFromName('') === 'agent' && AgentCore.idFromName('!!!') === 'agent', 'idFromName fallback');
  ok(AgentCore.sanitizeName('  A\u0000B  ') === 'A B', 'sanitizeName strips control chars');
  ok(AgentCore.validId('a') && !AgentCore.validId('A') && !AgentCore.validId('a/b') && !AgentCore.validId('') && !AgentCore.validId(null), 'validId rules');
} catch (e) {
  fail++; console.log('FAIL harness', e && e.stack || e);
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true });
}
console.log(`agent core: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
