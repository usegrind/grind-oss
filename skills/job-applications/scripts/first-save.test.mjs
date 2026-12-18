import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fresh = (t) => { const ws = mkdtempSync(path.join(os.tmpdir(), 'grind-first-save-')); t.after(() => rmSync(ws, { recursive: true, force: true })); return ws; };
// Every request is answered "not found" inside the process, and the notes on each site go to the test's own home.
const offline = (ws) => ({ ...process.env, HOME: ws, NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent("globalThis.fetch = async () => new Response('', { status: 404 });")}` });

test('the first company found is saved', (t) => {
  const ws = fresh(t); mkdirSync(path.join(ws, 'profile')); writeFileSync(path.join(ws, 'profile', 'targeting.md'), '# Targeting\n');
  const r = spawnSync(process.execPath, [path.join(HERE, 'add-boards.mjs'), '--workspace', ws, '--write', 'Pretend Pottery'], { cwd: ws, env: offline(ws), encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr); assert.match(readFileSync(path.join(ws, 'data', 'watch-companies.json'), 'utf8'), /Pretend Pottery/);
});
test('the first CV version is dealt and kept', (t) => {
  const ws = fresh(t), content = path.join(ws, 'resume', 'content'); mkdirSync(content, { recursive: true });
  writeFileSync(path.join(content, 'variants.mjs'), "export const variants = ['designer', 'designer-1p', 'designer-impact', 'designer-design'].map((id) => ({ id })), GROUP_1 = ['designer'], GROUP_2 = [], ONE_PAGE = { designer: 'designer-1p' }, DESIGN_FIRST = { designer: 'designer-design' };\n");
  const r = spawnSync(process.execPath, [path.join(HERE, 'russian-roulette.mjs'), '--workspace', ws, '--role', 'pretend-pottery-designer', '--family', 'designer'], { cwd: ws, env: offline(ws), encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr || r.stdout); assert.ok(existsSync(path.join(ws, 'data', 'russian-roulette.json')));
});
