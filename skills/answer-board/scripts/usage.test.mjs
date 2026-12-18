import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseAgyUsage, getAgentsUsage } from './usage.mjs';

test('parseAgyUsage parses Antigravity CLI tab-separated limits and clamps out-of-range values', () => {
  const sample = [
    'Gemini Models\tWeekly Limit Remaining\t28%\t2026-12-09T17:17:51Z',
    'Gemini Models\tFive Hour Limit Remaining\t59%\t2026-12-04T20:50:30Z',
    'Claude and GPT models\tWeekly Limit Remaining\t0%\t2026-12-10T19:50:38Z',
    'Claude and GPT models\tFive Hour Limit Remaining\tdisabled\t',
    'Unknown Bucket\tWeekly Limit Remaining\t150%\t',
  ].join('\n');
  const parsed = parseAgyUsage(sample);
  assert.equal(parsed.gemini.fiveHour.remainingPct, 59);
  assert.equal(parsed.gemini.fiveHour.usedPct, 41);
  assert.equal(parsed.gemini.weekly.usedPct, 72);
  assert.equal(parsed.claudeGpt.weekly.usedPct, 100);
  assert.equal(parsed.claudeGpt.fiveHour.disabled, true);
  assert.equal(parsed['unknown bucket'], undefined);
});

test('getAgentsUsage combines external usage snapshot, Grok cap, and expired resetExpected windows', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'grind-usage-test-'));
  try {
    const snap = path.join(dir, 'usage.v1.json');
    writeFileSync(snap, JSON.stringify({
      schemaVersion: 1,
      limits: [
        { provider: 'claude-code', window: 'fiveHour', usedPercent: 31, state: 'resetExpected', resetsAt: '2026-12-03T01:10:00Z' },
        { provider: 'claude-code', window: 'weekly', usedPercent: 83, state: 'reported', resetsAt: '2026-12-05T18:00:00Z' },
        { provider: 'codex', window: 'weekly', usedPercent: 100, state: 'reported', resetsAt: '2026-12-09T18:07:02Z' },
        { provider: 'codex', window: 'fiveHour', usedPercent: 100, state: 'reported', resetsAt: '2026-12-04T17:00:00Z' },
      ],
    }));

    const nowMs = Date.parse('2026-12-04T18:00:00Z');
    const u = await getAgentsUsage({
      snapshotPath: snap,
      agyBin: '',
      grok: { on: true, usedToday: 12, cap: 30 },
      chats: { chats: [{ messages: [{ role: 'agent', agent: 'agy', at: '2026-12-04T17:30:00Z' }] }] },
      nowMs,
    });

    assert.equal(u.claude.fiveHour.usedPct, 0, 'expired resetExpected window resets to 0%');
    assert.equal(u.claude.weekly.usedPct, 83);
    assert.equal(u.claude.limited, false);
    assert.equal(u.codex.fiveHour.usedPct, 0, 'a reading from before the reset no longer counts');
    assert.equal(u.codex.weekly.usedPct, 100);
    assert.equal(u.codex.limited, true);
    assert.equal(u.grok.summary, '12 of 30 today');
    assert.equal(u.agy.summary, '1 asked in 5h');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Antigravity's two allowances are read apart", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'grind-usage-agy-')), bin = path.join(dir, 'agy');
  try {
    writeFileSync(bin, "#!/bin/sh\nprintf 'Gemini Models\\tWeekly Limit Remaining\\t0%%\\t2099-12-13T11:43:49Z\\nGemini Models\\tFive Hour Limit Remaining\\tdisabled\\t\\nClaude and GPT models\\tWeekly Limit Remaining\\t48%%\\t2099-12-17T21:53:07Z\\n'\n", { mode: 0o755 });
    const gem = await getAgentsUsage({ agyBin: bin, agyModel: 'gemini-4-neon', force: true });
    assert.equal(gem.agy.summary, 'week 52% used', 'its Gemini allowance is used up, so the one that answers next shows');
    assert.deepEqual([gem.agy.limited, gem.agy.groups.gemini.limited, gem.agy.groups.claudeGpt.limited], [false, true, false]);
    const cl = await getAgentsUsage({ agyBin: bin, agyModel: 'claude-sonnet-5-5' });
    assert.equal(cl.agy.summary, 'week 52% used');
    // The reading is kept between asks: past its own reset time it no longer holds anybody back.
    const later = await getAgentsUsage({ agyBin: bin, agyModel: 'gemini-4-neon', wait: false, nowMs: Date.parse('2099-12-13T11:44:00Z') });
    assert.deepEqual([later.agy.groups.gemini.limited, later.agy.groups.gemini.weekly.usedPct, later.agy.summary], [false, 0, 'week 0% used']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
