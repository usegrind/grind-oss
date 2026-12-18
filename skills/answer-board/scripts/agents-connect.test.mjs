import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync, lstatSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connectStatus, setClientConnection } from './agents-connect.mjs';

function fakeCodex(home) {
  const bin = path.join(home, 'codex');
  writeFileSync(bin, `#!${process.execPath}
const fs = require('node:fs'), f = process.env.CODEX_HOME + '/config.toml', a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(home, 'calls'))}, a[1] + '\\n');
const all = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8') || '{}') : {};
if (a[1] === 'get') { if (!all[a[2]]) { console.error('Error: No MCP server named ' + a[2]); process.exit(1); } console.log(JSON.stringify({ name: a[2], transport: all[a[2]] })); }
if (a[1] === 'add') { all[a[2]] = { command: a[4], args: a.slice(5) }; fs.writeFileSync(f, JSON.stringify(all)); }
if (a[1] === 'remove') { delete all[a[2]]; fs.writeFileSync(f, JSON.stringify(all)); }
`, { mode: 0o755 });
  return bin;
}

test('Codex changes its own settings, is asked again only when they changed, and says why when it cannot', () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-mcp-codex-')), codex = fakeCodex(home), o = { homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs', codex }, file = path.join(home, '.codex/config.toml');
  const row = () => connectStatus(o).find((c) => c.id === 'codex'), calls = () => readFileSync(path.join(home, 'calls'), 'utf8').trim().split('\n').length;
  try {
    assert.deepEqual([row().installed, row().connected], [true, false]);
    assert.equal(setClientConnection('codex', true, o).ok, true);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).grind, { command: '/bin/node', args: ['/app/mcp.mjs'] });
    const n = calls(); assert.equal(row().connected, true); row(); assert.equal(calls(), n, 'the page can ask often');
    assert.equal(setClientConnection('codex', false, o).ok, true); assert.equal(row().connected, false);
    writeFileSync(file, 'not settings'); assert.equal(row().connected, false);
    const bad = setClientConnection('codex', true, o); assert.equal(bad.ok, false); assert.match(bad.error, /^Codex could not change its settings/);
    assert.equal(readFileSync(file, 'utf8'), 'not settings', 'a file Codex cannot read is left alone');
    assert.equal(setClientConnection('codex', true, { ...o, codex: '' }).ok, false);
    assert.equal(connectStatus({ ...o, codex: '' }).find((c) => c.id === 'codex').installed, false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

// With the real Codex, where it is on this Mac: files people write by hand come through whole.
const real = [process.env.GRIND_CODEX, '/opt/homebrew/bin/codex', '/usr/local/bin/codex'].find((f) => f && f !== 'none' && existsSync(f));
test('the real Codex keeps comments, other servers and other spellings', { skip: !real && 'Codex is not on this Mac' }, () => {
  for (const toml of ['model = "x"\n\n[mcp_servers.grind]\ncommand = "old"\n# [mcp_servers.off]\n# command = "z"\n\n[profiles.a]\nmodel = "y"\n', '[ mcp_servers.grind ]\ncommand = "old"\n[tui]\ntheme = "x"\n', '[mcp_servers."grind"]\ncommand = "old"\n', '[mcp_servers]\ngrind = { command = "o" }\n', 'mcp_servers = { other = { command = "o" } }\n', 'notes = """\n[mcp_servers.grind]\nkeep me\n"""\n']) {
    const home = mkdtempSync(path.join(os.tmpdir(), 'grind-mcp-real-')), o = { homeDir: home, nodePath: '/bin/node', mcpScript: '/a b/mcp.mjs', codex: real }, file = path.join(home, '.codex/config.toml');
    try {
      mkdirSync(path.dirname(file)); writeFileSync(file, toml);
      assert.equal(setClientConnection('codex', true, o).ok, true, toml);
      assert.equal(connectStatus(o).find((c) => c.id === 'codex').connected, true, toml);
      const on = readFileSync(file, 'utf8'); assert.match(on, /\/a b\/mcp\.mjs/);
      for (const keep of ['# command = "z"', 'theme = "x"', 'other = {', 'keep me', 'model = "y"']) if (toml.includes(keep)) assert.ok(on.includes(keep), `${keep} in ${on}`);
      assert.equal(setClientConnection('codex', false, o).ok, true, toml);
      assert.equal(connectStatus(o).find((c) => c.id === 'codex').connected, false, toml);
    } finally { rmSync(home, { recursive: true, force: true }); }
  }
});

test('a settings file that is a link stays a link', () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-mcp-link-')), o = { homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs' }, dots = path.join(home, 'dotfiles');
  try {
    mkdirSync(dots); writeFileSync(path.join(dots, 'claude.json'), '{"theme":"x"}'); symlinkSync(path.join(dots, 'claude.json'), path.join(home, '.claude.json'));
    assert.equal(setClientConnection('claude-code', true, o).ok, true);
    assert.ok(lstatSync(path.join(home, '.claude.json')).isSymbolicLink());
    const j = JSON.parse(readFileSync(path.join(dots, 'claude.json'), 'utf8')); assert.equal(j.theme, 'x'); assert.ok(j.mcpServers.grind);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('connect and disconnect JSON clients without clobbering existing servers', () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-mcp-test-'));
  try {
    mkdirSync(path.join(home, '.gemini/config'), { recursive: true });
    const claudeFile = path.join(home, '.claude.json');
    writeFileSync(claudeFile, JSON.stringify({ mcpServers: { existing: { url: 'https://example.com/mcp' } } }, null, 2));

    const before = connectStatus({ homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs' });
    assert.equal(before.find((c) => c.id === 'claude-code').connected, false);
    assert.equal(before.find((c) => c.id === 'agy').connected, false);

    for (const id of ['claude-code', 'agy']) {
      const r = setClientConnection(id, true, { homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs' });
      assert.equal(r.ok, true);
      assert.equal(r.connected, true);
    }

    const claudeAfter = JSON.parse(readFileSync(claudeFile, 'utf8'));
    assert.ok(claudeAfter.mcpServers.existing, 'preserved existing server');
    assert.deepEqual(claudeAfter.mcpServers.grind, { command: '/bin/node', args: ['/app/mcp.mjs'] });
    assert.ok(existsSync(`${claudeFile}.grind-bak`), 'created backup before editing');

    const mid = connectStatus({ homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs' });
    for (const id of ['claude-code', 'agy']) {
      assert.equal(mid.find((c) => c.id === id).connected, true, `${id} should be connected`);
    }

    assert.equal(setClientConnection('claude-code', false, { homeDir: home }).ok, true);
    const claudeFinal = JSON.parse(readFileSync(claudeFile, 'utf8'));
    assert.ok(claudeFinal.mcpServers.existing, 'still preserved existing server');
    assert.equal(claudeFinal.mcpServers.grind, undefined);
    const after = connectStatus({ homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs' });
    assert.equal(after.find((c) => c.id === 'claude-code').connected, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("Gemini's own command line is only listed while it is still connected, and can only be taken off", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-mcp-gem-')), opts = { homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs' };
  try {
    mkdirSync(path.join(home, '.gemini'), { recursive: true });
    assert.equal(connectStatus(opts).some((c) => c.id === 'gemini'), false);
    assert.equal(setClientConnection('gemini', true, opts).ok, false);
    writeFileSync(path.join(home, '.gemini/settings.json'), JSON.stringify({ theme: 'x', mcpServers: { grind: { command: 'node' } } }));
    assert.equal(connectStatus(opts).find((c) => c.id === 'gemini').connected, true);
    assert.equal(setClientConnection('gemini', false, opts).ok, true);
    assert.deepEqual(JSON.parse(readFileSync(path.join(home, '.gemini/settings.json'), 'utf8')), { theme: 'x', mcpServers: {} });
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('a Codex that is stopped leaves nothing running, and changes nothing afterwards', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-mcp-npm-')), codex = path.join(home, 'codex'), o = { homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs', codex }, done = path.join(home, 'changed');
  try {   // as npm installs it: a small script that starts the real program and waits for it. The program takes 12 seconds
    writeFileSync(codex, `#!/bin/sh\n/bin/sh -c 'echo $$ >> "${home}/pids"; sleep 12; echo x >> "${done}"' &\nwait\n`, { mode: 0o755 });
    mkdirSync(path.join(home, '.codex')); writeFileSync(path.join(home, '.codex/config.toml'), '');
    connectStatus(o); const pids = readFileSync(path.join(home, 'pids'), 'utf8').trim().split('\n').map(Number); assert.equal(pids.length, 1);
    await new Promise((r) => setTimeout(r, 200)); for (const p of pids) assert.throws(() => process.kill(p, 0), { code: 'ESRCH' }, 'the real program is still running');
    assert.equal(setClientConnection('codex', true, o).ok, false); await new Promise((r) => setTimeout(r, 3000)); assert.equal(existsSync(done), false, 'it went on after "it did not answer"');
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('a Codex that gives no answer is not taken for "not connected", and is asked again later, not at every look', (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-mcp-slow-')), codex = fakeCodex(home), o = { homeDir: home, nodePath: '/bin/node', mcpScript: '/app/mcp.mjs', codex }, good = readFileSync(codex, 'utf8');
  const on = () => connectStatus(o).find((c) => c.id === 'codex').connected, calls = () => readFileSync(path.join(home, 'calls'), 'utf8').trim().split('\n').length, file = path.join(home, '.codex/config.toml');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  try {
    setClientConnection('codex', true, o); assert.equal(on(), true);
    writeFileSync(codex, `#!/bin/sh\necho get >> '${home}/calls'\nkill -9 $$\n`); writeFileSync(file, `${readFileSync(file, 'utf8')}\n`);   // the settings changed, and Codex is cut off
    assert.equal(on(), true, 'what was known stands'); const n = calls(); on(); on(); assert.equal(calls(), n);
    writeFileSync(codex, good); t.mock.timers.tick(61e3); assert.equal(on(), true); assert.equal(calls(), n + 1);
    // It never answers: the board waits for it less and less often, and starts again at a minute once it has answered.
    const cut = () => writeFileSync(codex, `#!/bin/sh\necho get >> '${home}/calls'\nkill -9 $$\n`), asks = (ms) => { const m = calls(); t.mock.timers.tick(ms); on(); return calls() - m; };
    cut(); writeFileSync(file, `${readFileSync(file, 'utf8')}\n`); on();
    assert.deepEqual([59e3, 2e3, 290e3, 11e3, 1790e3, 11e3, 1790e3, 11e3].map(asks), [0, 1, 0, 1, 0, 1, 0, 1], 'after 1, 5, 30 and 30 minutes');
    writeFileSync(codex, good); assert.deepEqual([asks(1801e3), asks(9e9)], [1, 0], 'it answered: not asked again until the settings change');
    cut(); writeFileSync(file, `${readFileSync(file, 'utf8')}\n`); on(); assert.equal(asks(61e3), 1, 'a minute again');
  } finally { rmSync(home, { recursive: true, force: true }); }
});
