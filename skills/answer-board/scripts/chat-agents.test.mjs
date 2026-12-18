// The chat end to end with stand-in agents: a limit on Claude, Antigravity taking over inside its fence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcp } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gate } from './agy-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = createTcp().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

test("the gate lets through Grind's own read tools and nothing else", () => {
  const call = (name, args) => JSON.stringify({ toolCall: { name, args } }), mcp = (s, t) => call('call_mcp_tool', { ServerName: s, ToolName: t });
  assert.equal(gate(mcp('grind', 'grind_overview'), true).decision, 'allow');
  for (const raw of [mcp('github', 'grind_overview'), mcp('grind', 'delete_all'), mcp('grind', 'grind_overview; rm'), call('run_command', { CommandLine: 'ls' }), call('read_file', { Path: '/etc/hosts' }), '{"toolCall":', '', 'null']) assert.equal(gate(raw, true).decision, 'deny', raw);
  assert.equal(gate(mcp('grind', 'grind_overview'), false).decision, 'deny', 'no tools on the board\'s own asks');
});

test('Claude at its limit: Antigravity answers, is fenced, and the reply says who stood in', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-agents-test-')), dir = path.join(home, 'board'), ws = path.join(home, 'ws'), port = await freePort();
  mkdirSync(dir); mkdirSync(path.join(ws, 'profile'), { recursive: true }); mkdirSync(path.join(home, '.gemini/config'), { recursive: true });
  writeFileSync(path.join(home, '.gemini/config/mcp_config.json'), JSON.stringify({ mcpServers: { other: { command: 'x' } } }));
  writeFileSync(path.join(dir, 'questions.json'), JSON.stringify({ questions: [] }));
  const claude = path.join(home, 'claude'), agy = path.join(home, 'agy'), seen = path.join(home, 'seen.json');
  writeFileSync(claude, `#!${process.execPath}\nprocess.stdin.resume(); process.stdin.on('end', () => console.log(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your limit · resets 3am" })));\n`, { mode: 0o755 });
  writeFileSync(agy, `#!${process.execPath}
const fs = require('node:fs'), a = process.argv.slice(2);
if (a[0] === 'usage') { console.log('Gemini Models\\tWeekly Limit Remaining\\t80%\\t'); process.exit(0); }
if (a[0] === 'conversations') { fs.writeFileSync(${JSON.stringify(path.join(home, 'cleaned'))}, a.join(' ')); process.exit(0); }
let raw = ''; process.stdin.on('data', (d) => { raw += d; }).on('end', () => {
  fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args: a, raw, hooks: fs.readFileSync('.agents/hooks.json', 'utf8'), files: fs.readdirSync('.'), key: process.env.GEMINI_API_KEY || '' }));
  const say = (o) => console.log(JSON.stringify(o)), id = '00000000-0000-4000-8000-000000000001';
  say({ event: 'init', conversation_id: id });
  say({ event: 'step_update', step_update: { step_index: 1, step_type: 'tool', state: 'ACTIVE', tool_name: 'call_mcp_tool', tool_info: { parameters: { ServerName: 'grind', ToolName: 'grind_overview' } } } });
  say({ event: 'step_update', step_update: { step_index: 2, step_type: 'agent_response', state: 'ACTIVE', text_delta: 'You have 12 open cards.' } });
  say({ event: 'result', result: { conversation_id: id, status: 'SUCCESS', response: 'You have 12 open cards.' } });
});
`, { mode: 0o755 });
  const srv = spawn(process.execPath, [path.join(HERE, 'serve.mjs'), '--workspace', ws, '--dir', dir, '--port', String(port)], { env: { ...process.env, HOME: home, GRIND_CLAUDE: claude, GRIND_AGY: agy, GRIND_CODEX: 'none', GEMINI_API_KEY: 'never-passed-on' }, stdio: 'ignore' });
  const at = `http://127.0.0.1:${port}`, get = async (p) => (await fetch(at + p)).json(); let token = '';
  const post = async (p, body) => { const r = await fetch(at + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: at, 'x-grind-token': token }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  const reply = async (id) => { for (let i = 0; i < 60; i++) { const { chat, live } = await get(`/api/chat?id=${id}`); if (!live && chat.messages.at(-1).role === 'agent') return chat.messages.at(-1); await wait(150); } throw new Error('no reply'); };
  try {
    for (let i = 0; i < 60; i++) { try { await get('/api/build'); break; } catch { await wait(100); } }
    token = (/name="grind-token" content="([^"]+)"/.exec(await (await fetch(`${at}/`)).text()) || [])[1];   // the page proves itself with it
    const alone = await post('/api/chat', { agent: 'claude', text: 'How many cards are open?' }); const r1 = await reply(alone.chat.id);
    assert.ok(r1.error && r1.agent === 'claude' && /hit your limit/.test(r1.text), 'Antigravity is on the Mac but not connected, so it is not asked');
    assert.ok(!existsSync(seen));
    assert.equal((await post('/api/chat', { agent: 'agy', text: 'Hi' })).status, 400, 'nor can it be picked');

    assert.equal((await post('/api/agents/connect', { client: 'agy', connect: true })).status, 200);
    const said = async () => (await get('/api/chats')).agents.find((a) => a.id === 'claude');
    assert.deepEqual([(await said()).limited, (await said()).standIn], [true, 'agy'], 'the page knows who answers next, from what Claude said a moment ago');
    const two = await post('/api/chat', { agent: 'claude', text: 'How many cards are open?' }), r2 = await reply(two.chat.id);
    assert.deepEqual([r2.agent, r2.insteadOf, r2.text, r2.tools], ['agy', 'claude', 'You have 12 open cards.', ['your board']]);
    const s = JSON.parse(readFileSync(seen, 'utf8')), rules = JSON.parse(s.args[s.args.indexOf('--settings') + 1]), hook = JSON.parse(s.hooks).grind.PreToolUse[0];
    assert.ok(!s.args.some((x) => x.includes('How many cards')), 'the words never go on the command line');
    assert.match(JSON.parse(s.raw).message.content, /How many cards are open\?/);
    assert.deepEqual([s.files, s.key], [['.agents'], ''], 'an empty folder, and no key from the environment');
    assert.ok(hook.matcher === '*' && /agy-gate\.mjs' --board/.test(hook.hooks[0].command));
    for (const d of ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)']) assert.ok(rules.permissions.deny.includes(d));
    for (let i = 0; i < 80 && !existsSync(path.join(home, 'cleaned')); i++) await wait(100);   // done after the answer is sent; a busy Mac takes longer
    assert.match(readFileSync(path.join(home, 'cleaned'), 'utf8'), /clean -y 00000000-0000-4000-8000-000000000001/, 'the conversation it saved is removed');

    assert.equal((await post('/api/settings', { key: 'agentRouting.autoFallback', value: false })).status, 200);
    const three = await post('/api/chat', { agent: 'claude', text: 'And now?' }), r3 = await reply(three.chat.id);
    assert.ok(r3.error && r3.agent === 'claude', 'switching off: Claude alone');
    assert.deepEqual([(await said()).limited, (await said()).standIn], [true, '']);
  } finally { srv.kill('SIGTERM'); await wait(200); rmSync(home, { recursive: true, force: true }); }
});

test('Grok standing in on "How would I answer this?" gets the voice rules and the facts, never an answer, a letter or a company', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-grok-test-')), dir = path.join(home, 'board'), ws = path.join(home, 'ws'), port = await freePort(), bin = (n, body) => { const f = path.join(home, n); writeFileSync(f, body, { mode: 0o755 }); return f; };
  mkdirSync(path.join(dir, 'context'), { recursive: true }); mkdirSync(path.join(ws, 'profile'), { recursive: true });
  writeFileSync(path.join(dir, 'questions.json'), JSON.stringify({ questions: [] }));
  writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ grok: { last4: 'abcd' } }));
  writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ applications: [{ company: 'Northwind Robotics' }] }));
  writeFileSync(path.join(dir, 'context', 'voice.md'), '# How I write\n\n## Keep\n- Short sentences.\n- Plain words, as I wrote to Northwind Robotics.\n\n## Answers I sent\n- I rebuilt the onboarding at my last job.\n\n## Cover letters\n> Dear team, I would love a go at it.\n');
  writeFileSync(path.join(dir, 'context', 'voice-training.md'), '## Principles\n- He changed "leverage" to "use" in the letter to Northwind Robotics.\n');
  writeFileSync(path.join(dir, 'context', 'facts.md'), '# Facts\n- Designing since 2019.\n');
  const claude = bin('claude', `#!${process.execPath}\nlet t = ''; process.stdin.on('data', (d) => { t += d; }).on('end', () => { require('node:fs').writeFileSync(${JSON.stringify(path.join(home, 'claude-saw'))}, t + process.argv.join(' ')); console.log(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your 5-hour limit · resets 3am" })); });\n`);
  const security = bin('security', '#!/bin/sh\necho xai-test-aaaaaaaaaaaaaaaaaaaaaaaa\n'), sent = [];
  const xai = createServer((req, res) => { let t = ''; req.on('data', (d) => { t += d; }).on('end', () => { if (req.method === 'POST') sent.push(t); res.end(req.method === 'GET' ? JSON.stringify({ data: [{ id: 'grok-9' }] }) : `data: ${JSON.stringify({ choices: [{ delta: { content: '{"guess": "I design products.", "note": ""}' } }] })}\n\ndata: [DONE]\n`); }); });
  await new Promise((r) => xai.listen(0, '127.0.0.1', r));
  const srv = spawn(process.execPath, [path.join(HERE, 'serve.mjs'), '--workspace', ws, '--dir', dir, '--port', String(port)], { env: { ...process.env, HOME: home, GRIND_CLAUDE: claude, GRIND_AGY: 'none', GRIND_CODEX: 'none', GRIND_SECURITY: security, GRIND_XAI_URL: `http://127.0.0.1:${xai.address().port}` }, stdio: 'ignore' });
  const at = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${at}/api/build`); break; } catch { await wait(100); } }
    const token = (/name="grind-token" content="([^"]+)"/.exec(await (await fetch(`${at}/`)).text()) || [])[1];
    const r = await fetch(`${at}/api/voice/try`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: at, 'x-grind-token': token }, body: JSON.stringify({ text: 'What do you do?' }) }); assert.equal(r.status, 202);
    let t; for (let i = 0; i < 80; i++) { try { t = JSON.parse(readFileSync(path.join(dir, 'voice-state.json'), 'utf8')).tries[0]; } catch {} if (/ready|error/.test(t?.status)) break; await wait(150); }
    assert.deepEqual([t.status, t.guess], ['ready', 'I design products.']);
    assert.match(readFileSync(path.join(home, 'claude-saw'), 'utf8'), /rebuilt the onboarding/, 'Claude, asked first, works from the whole file');
    assert.equal(sent.length, 1);
    for (const has of ['Short sentences.', 'Designing since 2019.', 'What do you do?']) assert.ok(sent[0].includes(has), has);
    for (const not of ['rebuilt the onboarding', 'Dear team', 'Northwind', 'leverage']) assert.ok(!sent[0].includes(not), not);
  } finally { srv.kill('SIGTERM'); xai.close(); await wait(200); rmSync(home, { recursive: true, force: true }); }
});
