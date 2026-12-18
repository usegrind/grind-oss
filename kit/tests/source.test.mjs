import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
function sandbox(t) {
  const home = mkdtempSync(path.join(tmpdir(), 'grind source '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return { cwd, env: { PATH: process.env.PATH, HOME: home, GRIND_HOME: home,
    GRIND_CLAUDE: 'none', GRIND_AGY: 'none', GRIND_CODEX: 'none', GRIND_SECURITY: '/usr/bin/false' } };
}

test('setup previews a checkout install without touching the home folder', t => {
  const opts = sandbox(t);
  const call = (...args) => spawnSync(process.execPath, ['kit/bin/outreach-kit.mjs', ...args], opts);
  const preview = call('--here', '--dry');
  assert.equal(preview.status, 0);
  assert.match(String(preview.stdout), /npm ci --ignore-scripts/);
  assert.doesNotMatch(String(preview.stdout), /kit\/install.sh/);
  assert.equal(call('--dir', opts.env.HOME).status, 2);
  assert.deepEqual(readdirSync(opts.env.HOME), []);
});

test('the board checks write access and keeps bug reports local', { timeout: 15000 }, async t => {
  const opts = sandbox(t);
  const folder = opts.env.HOME;
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const child = spawn(process.execPath, ['skills/answer-board/scripts/serve.mjs',
    '--workspace', folder, '--dir', folder, '--port', String(port)], opts);
  try {
    await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => assert.fail('Board exited early'))]);
    const origin = 'http://127.0.0.1:' + port;
    const html = await (await fetch(origin)).text();
    const token = html.match(/name="grind-token" content="([^"]+)"/)?.[1];
    assert.ok(token);
    const post = (headers, text = 'Synthetic test report') => fetch(origin + '/api/bug', {
      method: 'POST', headers, body: JSON.stringify({ text, place: 'Test' })
    });
    const headers = { 'x-grind-token': token };
    assert.equal((await post({})).status, 403);
    assert.equal((await post({ ...headers, origin: 'https://example.invalid' })).status, 403);
    assert.equal((await post(headers, 'short')).status, 400);
    assert.deepEqual(await (await post(headers)).json(), { ok: true, kept: 'here' });
    const reports = JSON.parse(readFileSync(path.join(folder, 'bug-reports.json'), 'utf8'));
    assert.deepEqual(reports.map(r => r.text), ['Synthetic test report']);
  } finally {
    if (child.kill()) await once(child, 'exit');
  }
});

test('coverage writes a complete large JSON report through a pipe', t => {
  const { env } = sandbox(t);
  const workspace = env.HOME;
  const script = path.join(workspace, 'scripts', 'coverage.mjs');
  mkdirSync(path.dirname(script));
  mkdirSync(path.join(workspace, 'profile'));
  copyFileSync(path.join(cwd, 'scripts', 'coverage.mjs'), script);
  const doc = JSON.parse(readFileSync(path.join(cwd, 'kit/templates/profile/coverage.json'), 'utf8'));
  const [id, area] = Object.entries(doc.areas).find(([, a]) => a.status === 'unknown');
  area.question = 'Synthetic coverage question. '.repeat(10000);
  writeFileSync(path.join(workspace, 'profile', 'coverage.json'), JSON.stringify(doc));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], {env, cwd: workspace, encoding: 'utf8'});
  const result = run('--json');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.length > area.question.length, 'large coverage output was truncated');
  const report = JSON.parse(result.stdout);
  assert.equal(report.gaps.find(row => row.id === id)?.question, area.question);
  const text = run();
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^Coverage of what the system knows/);
  assert.ok(text.stdout.includes(area.question));
});
