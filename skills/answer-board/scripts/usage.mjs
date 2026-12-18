// Live hourly / 5-hour and weekly usage & limits for each AI agent in Grind's Ask panel.
// Reads an optional local usage snapshot JSON (configured via GRIND_USAGE_SNAPSHOT or board config.usageSnapshot),
// `agy usage` for Antigravity (cached 60s with failure backoff), Grind's daily cap for Grok,
// runs-status.json limit notices, and local chat counters as universal fallback.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let agyCache = null, agyAt = 0, agyBusy = null;

/** Parse tab-separated output of `agy usage`:
 *  Gemini Models\tWeekly Limit Remaining\t28%\t2026-12-09T17:17:51Z
 *  Gemini Models\tFive Hour Limit Remaining\t59%\t2026-12-04T20:50:30Z
 */
export function parseAgyUsage(stdout) {
  const groups = {};
  for (const raw of String(stdout || '').split('\n')) {
    const parts = raw.split('\t').map((s) => s.trim());
    if (parts.length < 3) continue;
    const [bucket, label, val, resetsAt = ''] = parts;
    const key = /gemini/i.test(bucket) ? 'gemini' : /claude|gpt/i.test(bucket) ? 'claudeGpt' : '';
    if (!key) continue;
    const g = (groups[key] ||= { fiveHour: null, weekly: null });
    const m = /^(\d+(?:\.\d+)?)%$/.exec(val);
    const disabled = /disabled/i.test(val);
    const entry = disabled
      ? { disabled: true, usedPct: null, remainingPct: null, resetsAt: resetsAt || '' }
      : m
        ? (() => {
            const rem = Math.max(0, Math.min(100, Math.round(Number(m[1]))));
            return { remainingPct: rem, usedPct: 100 - rem, resetsAt: resetsAt || '' };
          })()
        : null;
    if (!entry) continue;
    if (/five\s*hour|5\s*h|hourly/i.test(label)) g.fiveHour = entry;
    else if (/week/i.test(label)) g.weekly = entry;
  }
  return groups;
}

function readAgyUsage(agyBin, { force = false, wait = true } = {}) {
  if (!agyBin) return Promise.resolve(null);
  const fresh = Date.now() - agyAt < 60000;
  if (!force && fresh) return Promise.resolve(agyCache);
  if (!agyBusy) {
    agyBusy = new Promise((resolve) => {
      execFile(agyBin, ['usage'], { timeout: 8000, env: { ...process.env, HOME: os.homedir() } }, (err, out) => {
        if (!err && out) agyCache = parseAgyUsage(out);
        agyAt = Date.now();   // negative-cache failures too so broken/offline CLI never stalls the UI
        agyBusy = null;
        resolve(agyCache);
      });
    });
  }
  return wait ? agyBusy : Promise.resolve(agyCache);
}

function readSnapshot(snapshotPath) {
  if (!snapshotPath) return null;
  const p = snapshotPath.startsWith('~/') ? path.join(os.homedir(), snapshotPath.slice(2)) : snapshotPath;
  if (!existsSync(p)) return null;
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'));
    return Array.isArray(j?.limits) ? j : null;
  } catch { return null; }
}

function snapshotWindow(snapshot, provider, windowName, nowMs) {
  if (!snapshot) return null;
  const row = snapshot.limits.find((r) => r.provider === provider && r.window === windowName);
  if (!row || typeof row.usedPercent !== 'number') return null;
  const resetMs = row.resetsAt ? Date.parse(row.resetsAt) : NaN;
  const expired = Number.isFinite(resetMs) && resetMs <= nowMs;
  const usedPct = expired ? 0 : Math.max(0, Math.min(100, Math.round(row.usedPercent)));
  return {
    usedPct,
    remainingPct: 100 - usedPct,
    resetsAt: expired ? '' : (row.resetsAt || ''),
    state: expired ? 'reset' : (row.state || 'reported'),
  };
}

function localCounts(chats, agent, nowMs) {
  const list = Array.isArray(chats?.chats) ? chats.chats : [];
  let hour = 0, fiveHour = 0, week = 0;
  for (const c of list) {
    for (const m of c.messages || []) {
      if (m.role !== 'agent' || m.agent !== agent || m.error) continue;
      const t = Date.parse(m.at || '');
      if (!Number.isFinite(t)) continue;
      const age = nowMs - t;
      if (age <= 3600e3) hour++;
      if (age <= 5 * 3600e3) fiveHour++;
      if (age <= 7 * 86400e3) week++;
    }
  }
  return { hour, fiveHour, week };
}

function formatSummary(entry) {
  const parts = [];
  if (entry.fiveHour && typeof entry.fiveHour.usedPct === 'number') parts.push(`5h ${entry.fiveHour.usedPct}%`);
  if (entry.weekly && typeof entry.weekly.usedPct === 'number') parts.push(`week ${entry.weekly.usedPct}%`);
  if (parts.length) parts[parts.length - 1] += ' used';
  if (entry.daily && entry.daily.cap) parts.push(`${entry.daily.used} of ${entry.daily.cap} today`);
  if (!parts.length && entry.local) {
    if (entry.local.fiveHour) parts.push(`${entry.local.fiveHour} asked in 5h`);
    else if (entry.local.week) parts.push(`${entry.local.week} asked this week`);
    else parts.push('Ready');
  }
  return parts.join(' · ');
}

export async function getAgentsUsage({
  snapshotPath = process.env.GRIND_USAGE_SNAPSHOT || '',
  agyBin = '',
  agyModel = '',
  chats = null,
  grok = null,
  runsStatus = null,
  force = false,
  wait = true,
  nowMs = Date.now(),
} = {}) {
  const snapshot = readSnapshot(snapshotPath);
  const agy = await readAgyUsage(agyBin, { force, wait });

  const claude5h = snapshotWindow(snapshot, 'claude-code', 'fiveHour', nowMs);
  const claudeWk = snapshotWindow(snapshot, 'claude-code', 'weekly', nowMs);
  const claudeRunLimit = runsStatus?.limit?.until && Date.parse(runsStatus.limit.until) > nowMs
    ? { usedPct: 100, remainingPct: 0, resetsAt: runsStatus.limit.until, state: 'limited' }
    : null;
  const claudeFive = claudeRunLimit || claude5h;

  const codex5h = snapshotWindow(snapshot, 'codex', 'fiveHour', nowMs);
  const codexWk = snapshotWindow(snapshot, 'codex', 'weekly', nowMs);

  const agyGroups = Object.fromEntries(['gemini', 'claudeGpt'].map((g) => { const on = (w) => !w || w.disabled ? null : Date.parse(w.resetsAt) <= nowMs ? { usedPct: 0, remainingPct: 100, resetsAt: '', state: 'reset' } : w, fiveHour = on(agy?.[g]?.fiveHour), weekly = on(agy?.[g]?.weekly); return [g, { fiveHour, weekly, limited: [fiveHour, weekly].some((w) => w && w.usedPct >= 100) }]; }));
  // The allowance of the model they picked, or the other one when that is used up, since that is what answers next.
  const [mine, other] = /^claude/.test(agyModel) ? [agyGroups.claudeGpt, agyGroups.gemini] : [agyGroups.gemini, agyGroups.claudeGpt], agyShown = mine.limited && !other.limited ? other : mine;

  const out = {
    claude: {
      fiveHour: claudeFive,
      weekly: claudeWk,
      local: localCounts(chats, 'claude', nowMs),
      source: claudeRunLimit ? 'runs' : snapshot ? 'snapshot' : 'local',
    },
    codex: {
      fiveHour: codex5h,
      weekly: codexWk,
      local: localCounts(chats, 'codex', nowMs),
      source: codex5h || codexWk ? 'snapshot' : 'local',
    },
    agy: {
      fiveHour: agyShown.fiveHour,
      weekly: agyShown.weekly,
      groups: agyGroups,
      local: localCounts(chats, 'agy', nowMs),
      source: agy ? 'agy' : 'local',
    },
    grok: {
      fiveHour: null,
      weekly: null,
      daily: grok?.on ? { used: Number(grok.usedToday || 0), cap: Number(grok.cap || 30) } : null,
      local: localCounts(chats, 'grok', nowMs),
      source: grok?.on ? 'cap' : 'local',
    },
  };

  for (const entry of Object.values(out)) {
    const fiveFull = entry.fiveHour && typeof entry.fiveHour.usedPct === 'number' && entry.fiveHour.usedPct >= 100;
    const weekFull = entry.weekly && typeof entry.weekly.usedPct === 'number' && entry.weekly.usedPct >= 100;
    const dayFull = entry.daily && entry.daily.cap > 0 && entry.daily.used >= entry.daily.cap;
    entry.limited = entry.groups ? Object.values(entry.groups).every((g) => g.limited) : Boolean(fiveFull || weekFull || dayFull);
    entry.summary = formatSummary(entry);
  }
  return out;
}
