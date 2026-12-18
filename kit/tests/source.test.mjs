import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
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
