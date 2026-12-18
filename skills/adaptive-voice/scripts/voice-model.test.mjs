// Tests for voice-model.mjs on a fixture log; the person's real log is never read.
//   node --test scripts/voice-model.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'voice-model.mjs');
const LOG = `# Voice training

## Principles so far

1. **Human, slightly formal.** No fillers. (1.1)

## Rounds

### Round 1 · 30 Oct 2026
Channel: applications

| # | Stock line | Claude's guess | His verdict | His version (the rule) |
|---|---|---|---|---|
| 1.1 | I designed back-office tools. | I designed eight back-office products for internal staff. | close | **At Northwind I designed eight back-office products, the tools used by internal staff to manage client investments.** |

### Real drafts · 31 Oct 2026 (README)
Channel: product-docs

| # | Stock line | Claude's guess | Verdict | Approved version |
|---|---|---|---|---|
| D.1 | (new) | Your library stays in your browser, on this device. [predicted: accepted] | accepted | **The same.** |

### Real drafts · 31 Oct 2026 (no channel yet)

| # | Stock line | Claude's guess | Verdict | Approved version |
|---|---|---|---|---|
| D.2 | (new) | Back-office products for staff, untagged. | accepted | **The same.** |
`;
function ws() {
  const dir = mkdtempSync(join(tmpdir(), 'voice-'));
  mkdirSync(join(dir, 'profile'));
  writeFileSync(join(dir, 'profile', 'voice-training.md'), LOG);
  return dir;
}
const run = (dir, ...args) => spawnSync('node', [CLI, ...args, '--workspace', dir], { encoding: 'utf8' });

test('examples needs a channel and lists them', () => {
  const r = run(ws(), 'examples', 'back-office products');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--channel applications \| outreach \| messages \| product-docs/);
  assert.match(r.stderr, /applications\s+.*\(1 pairs\)/);
});

test('examples stay inside the channel; untagged pairs never appear', () => {
  const dir = ws();
  const app = run(dir, 'examples', 'back-office products library browser', '--channel', 'applications', '--k', '9');
  assert.equal(app.status, 0);
  assert.match(app.stdout, /^1\.1 /m);
  assert.doesNotMatch(app.stdout, /^D\.1 |^D\.2 /m);
  const docs = run(dir, 'examples', 'back-office products library browser', '--channel', 'product-docs', '--k', '9');
  assert.match(docs.stdout, /^D\.1 .*Your library stays in your browser/m);
  assert.doesNotMatch(docs.stdout, /^1\.1 |^D\.2 /m);
});

test('"The same." resolves to the guess', () => {
  const docs = run(ws(), 'examples', 'library', '--channel', 'product-docs');
  assert.doesNotMatch(docs.stdout, /D\.1 \(\d+%\)\s+The same\./);
});

test('an empty channel says so instead of borrowing from others', () => {
  const r = run(ws(), 'examples', 'keep in touch', '--channel', 'messages');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /No approved pairs in this channel yet/);
  assert.doesNotMatch(r.stdout, /^1\.1 |^D\./m);
});

test('unknown channel is refused', () => {
  assert.equal(run(ws(), 'examples', 'x', '--channel', 'letters').status, 2);
});

test('stats shows channels and flags untagged sections', () => {
  const r = run(ws(), 'stats');
  assert.match(r.stdout, /By channel: applications 1, outreach 0, messages 0, product-docs 1, untagged 1/);
  assert.match(r.stdout, /Sections without a known Channel line \(untagged\)/);
});

test('score still works with and without a channel', () => {
  const dir = ws();
  assert.equal(run(dir, 'score', '--text', 'I designed eight products.').status, 0);
  assert.equal(run(dir, 'score', '--text', 'So basically I designed it.', '--channel', 'applications').status, 1);
});
