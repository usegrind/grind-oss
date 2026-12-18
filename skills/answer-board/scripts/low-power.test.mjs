// The Low-power switch: only known values are taken, and runs installed before the mode existed get this folder's files,
// once, before it is turned on: with a run going, and with the jobs, the times and the person's own model left alone.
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

test('the Low-power switch', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-low-test-')), dir = path.join(home, 'board'), ws = path.join(home, 'ws'), port = await freePort();
  const state = path.join(home, 'Library/Application Support/grind/runs'), agents = path.join(home, 'Library/LaunchAgents'), kit = path.join(ws, 'kit/runs'), went = path.join(home, 'went.txt');
  for (const d of [dir, state, agents, path.join(ws, 'profile'), path.join(ws, 'kit/runs')]) mkdirSync(d, { recursive: true });
  const json = (p, v) => writeFileSync(p, JSON.stringify(v)), read = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const kinds = [{ id: 'apply', flag: '--apply', setting: 'apply', name: 'Apply', per_day: { pro: 2 } }], old = { label_prefix: 'com.grind.run', plans: { pro: { name: 'Pro' } }, kinds };
  json(path.join(ws, 'kit/runs/catalogue.json'), { ...old, low_power: { on_by_default: { pro: false }, per_apply_run: [1, 2, 3], default_per_run: 2 } });
  json(path.join(state, 'catalogue.json'), old); const was = { plan: 'pro', model: 'claude-sonnet-5-5', from: '09:00', to: '21:00', kinds: ['apply'] }; json(path.join(state, 'config.json'), was); writeFileSync(path.join(agents, 'com.grind.run.watch.plist'), '');
  json(path.join(dir, 'questions.json'), { questions: [] }); json(path.join(dir, 'timetable.json'), { planId: 'pro', from: '09:00', to: '21:00', byKind: { apply: ['09:00', '15:00'] }, days: { apply: ['mon'] } });
  // An installer that must not be called, and a run that reads itself line by line, as zsh does, while the files change.
  writeFileSync(path.join(kit, 'runs.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(path.join(home, 'installed'))}, '');\n`);
  const script = (pad, say) => `#!/bin/zsh\n${pad}\nsleep 2\n${'# more\n'.repeat(1500)}print -r -- "${say} $1" >> ${JSON.stringify(went)}\n`;
  writeFileSync(path.join(state, 'run.sh'), script('# the old one', 'old')); writeFileSync(path.join(state, 'watch.py'), '# old\n');
  writeFileSync(path.join(kit, 'run.sh'), script(`# ${'x"('.repeat(9000)}`, 'new'));
  const srv = spawn(process.execPath, [path.join(HERE, 'serve.mjs'), '--workspace', ws, '--dir', dir, '--port', String(port)], { env: { ...process.env, HOME: home, GRIND_HOME: home, GRIND_CLAUDE: 'none', GRIND_CODEX: 'none', GRIND_AGY: 'none' }, stdio: 'ignore' });
  const at = `http://127.0.0.1:${port}`; let token = '';
  const set = async (key, value) => { const r = await fetch(`${at}/api/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: at, 'x-grind-token': token }, body: JSON.stringify({ key, value }) }); return { status: r.status, ...(await r.json()) }; };
  const saved = () => existsSync(path.join(dir, 'settings.json')) ? read(path.join(dir, 'settings.json')).runs || {} : {};
  try {
    for (let i = 0; i < 60; i++) { try { const page = await (await fetch(at)).text(); token = page.match(/grind-token" content="([^"]+)/)?.[1] || ''; break; } catch { await wait(100); } }
    for (const [k, v] of [['runs.lowPower', 'yes'], ['runs.perApplyRun', 4], ['runs.perApplyRun', true], ['runs.perApplyRun', '2']]) assert.equal((await set(k, v)).status, 400, `${k} = ${JSON.stringify(v)}`);
    // A file this folder should have is missing: the switch stays off and the installed runs are as they were.
    const no = await set('runs.lowPower', true);
    assert.equal(no.status, 400); assert.match(no.error, /could not be updated for it: watch\.py is missing\. Your runs carry on as they were/); assert.equal(saved().lowPower, undefined, 'turned on although the runs do not know it');
    assert.deepEqual(read(path.join(state, 'config.json')), was); assert.equal(readFileSync(path.join(state, 'watch.py'), 'utf8'), '# old\n'); assert.deepEqual(readdirSync(state).sort(), ['catalogue.json', 'config.json', 'run.sh', 'watch.py']);
    writeFileSync(path.join(kit, 'watch.py'), '# new\n');
    // Turned on while a run is going: that run ends as it began, and the next one is the new program.
    const go = (n) => new Promise((r) => spawn('/bin/zsh', [path.join(state, 'run.sh'), n], { stdio: 'ignore' }).on('exit', r)), going = go('first'); await wait(500);
    assert.equal((await set('runs.lowPower', true)).status, 200); assert.equal(saved().lowPower, true); assert.equal(readFileSync(path.join(state, 'watch.py'), 'utf8'), '# new\n');
    assert.equal(await going, 0, 'the run that was going broke'); assert.equal(await go('second'), 0); assert.equal(readFileSync(went, 'utf8'), 'old first\nnew second\n');
    assert.deepEqual(read(path.join(state, 'config.json')), { ...was, applyAt: ['09:00', '15:00'] }); assert.ok(read(path.join(state, 'catalogue.json')).low_power); assert.ok(statSync(path.join(state, 'run.sh')).mode & 0o100);
    assert.deepEqual(readdirSync(state).sort(), ['catalogue.json', 'config.json', 'run.sh', 'watch.py']); assert.deepEqual(readdirSync(agents), ['com.grind.run.watch.plist']); assert.ok(!existsSync(path.join(home, 'installed')), 'installed again, which can change the jobs');
    // Once they know it, nothing is copied again.
    const first = statSync(path.join(state, 'run.sh')).ino;
    await set('runs.lowPower', false); await set('runs.lowPower', true); assert.equal((await set('runs.perApplyRun', 3)).status, 200);
    assert.equal(statSync(path.join(state, 'run.sh')).ino, first, 'copied again although the runs know the mode'); assert.deepEqual([saved().lowPower, saved().perApplyRun], [true, 3]);
    const { autoRuns } = await (await fetch(`${at}/api/state`)).json(); assert.deepEqual(autoRuns.lowPower, { on: true, per: 3, choices: [1, 2, 3] });
  } finally { srv.kill(); rmSync(home, { recursive: true, force: true }); }
});
