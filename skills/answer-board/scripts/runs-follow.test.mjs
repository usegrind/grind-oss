// Runs installed by an older version get this folder's program when the board starts with --follow-runs on: only a folder's own runs, only when
// they differ, and with the jobs, the times, the model and a run that is going left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

test('installed runs follow an app update', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-follow-')), dir = path.join(home, 'board'), ws = path.join(home, 'ws'), kit = path.join(ws, 'kit/runs');
  const state = path.join(home, 'Library/Application Support/grind/runs'), agents = path.join(home, 'Library/LaunchAgents'), watch = path.join(agents, 'com.grind.run.watch.plist'), went = path.join(home, 'went.txt'), installed = path.join(home, 'installed');
  const json = (p, v) => writeFileSync(p, JSON.stringify(v)), read = (p) => JSON.parse(readFileSync(p, 'utf8')), now = () => Object.fromEntries(readdirSync(state).sort().map((f) => [f, readFileSync(path.join(state, f), 'utf8')]));
  const cat = { label_prefix: 'com.grind.run', plans: { pro: { name: 'Pro' } }, kinds: [{ id: 'apply', setting: 'apply', name: 'Apply', per_day: { pro: 2 } }] }, was = { workspace: ws, plan: 'pro', model: 'claude-sonnet-5-5', from: '09:00', to: '21:00', kinds: ['apply'] };
  for (const d of [dir, state, agents, kit]) mkdirSync(d, { recursive: true });
  const older = (config = was) => { json(path.join(state, 'catalogue.json'), cat); json(path.join(state, 'config.json'), config); writeFileSync(path.join(state, 'watch.py'), '# old\n'); writeFileSync(path.join(state, 'run.sh'), `#!/bin/zsh\nsleep 2\n${'# more\n'.repeat(1500)}print -r -- "old" >> ${JSON.stringify(went)}\n`); };
  json(path.join(kit, 'catalogue.json'), { ...cat, newer: true }); writeFileSync(path.join(kit, 'watch.py'), '# new\n'); writeFileSync(path.join(kit, 'run.sh'), `#!/bin/zsh\n# ${'x"('.repeat(9000)}\nprint -r -- "new" >> ${JSON.stringify(went)}\n`);
  writeFileSync(path.join(kit, 'runs.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(installed)}, '');\n`);   // an installer that must not be called
  json(path.join(dir, 'questions.json'), { questions: [] }); json(path.join(dir, 'timetable.json'), { planId: 'pro', from: '09:00', to: '21:00', byKind: { apply: ['09:00', '15:00'] } });
  const board = async () => {
    const port = await freePort(), srv = spawn(process.execPath, [path.join(HERE, 'serve.mjs'), '--follow-runs', 'on', '--workspace', ws, '--dir', dir, '--port', String(port)], { env: { ...process.env, HOME: home, GRIND_HOME: home, GRIND_CLAUDE: 'none', GRIND_CODEX: 'none', GRIND_AGY: 'none' }, stdio: ['ignore', 'pipe', 'ignore'] });
    let said = ''; srv.stdout.on('data', (d) => { said += d; });
    let up = false; try { for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${port}`)).ok; } catch { await wait(100); } } assert.ok(up, 'the board did not open'); await wait(200); } finally { const gone = new Promise((r) => srv.on('exit', r)); srv.kill(); await gone; }
    return said;
  };
  const follows = /brought up to this folder's version/, KIT = ['run.sh', 'watch.py', 'catalogue.json'], isNew = () => KIT.every((f) => now()[f] === readFileSync(path.join(kit, f), 'utf8'));
  try {
    // Runs that are not switched on (no job for them): nothing is put in place.
    older(); let before = now(); assert.doesNotMatch(await board(), follows); assert.deepEqual(now(), before);
    // Updated while a run is going: that run ends as it began, and the next one is the new program.
    writeFileSync(watch, ''); const go = () => new Promise((r) => spawn('/bin/zsh', [path.join(state, 'run.sh')], { stdio: 'ignore' }).on('exit', r)), going = go(); await wait(300);
    assert.match(await board(), follows); assert.ok(isNew()); assert.equal(await going, 0, 'the run that was going broke'); assert.equal(await go(), 0); assert.equal(readFileSync(went, 'utf8'), 'old\nnew\n');
    assert.ok(statSync(path.join(state, 'run.sh')).mode & 0o100); assert.deepEqual(read(path.join(state, 'config.json')), { ...was, applyAt: ['09:00', '15:00'] });
    assert.deepEqual(readdirSync(state).sort(), ['catalogue.json', 'config.json', 'run.sh', 'watch.py']); assert.deepEqual(readdirSync(agents), ['com.grind.run.watch.plist']); assert.ok(!existsSync(installed), 'installed again, which can change the jobs');
    // Once they are the same, the next start copies nothing.
    const first = statSync(path.join(state, 'run.sh')).ino; assert.doesNotMatch(await board(), follows); assert.equal(statSync(path.join(state, 'run.sh')).ino, first);
    // The runs of another folder on the same Mac are not touched.
    older({ ...was, workspace: path.join(home, 'another folder') }); before = now(); assert.doesNotMatch(await board(), follows); assert.deepEqual(now(), before);
    // A folder with a file missing: the runs stay whole, and the board still opens.
    older(); before = now(); rmSync(path.join(kit, 'watch.py')); assert.match(await board(), /not brought up to this folder's version: watch\.py is missing\. They carry on as they were/); assert.deepEqual(now(), before);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
