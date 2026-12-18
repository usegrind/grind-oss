// Suggests a day's timetable of scheduled runs, sized to a Claude plan and to the hours the Mac is on.
//
//   suggest({ plan, kinds, from, to, counts }) -> { times: { <kind id>: ["08:00", ...] }, notes: [...] }
//
// The day is cut into equal blocks, one per application run. Each block opens with an application run; the other
// runs sit at fixed points inside the blocks (X bookmarks at 15%, job sites at three tenths, search at half, LinkedIn at seven tenths, feeds at 85%), so two runs
// that use Claude never start within 15 minutes of each other (and a run that still meets another waits for it). The
// end-of-day run is last, 15 minutes before the window closes. A block is never shorter than two hours: when the window is too short for the plan's count, fewer
// application runs are suggested and a note says so. Times are rounded to five minutes.
//
// Pure: no files, no clock. The installer (runs.mjs) and the tests call it.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const catalogue = () => JSON.parse(readFileSync(path.join(HERE, 'catalogue.json'), 'utf8'));

export const MIN_BLOCK = 120;   // minutes
const SLOT = { bookmarks: 0.15, sites: 0.3, search: 0.5, linkedin: 0.7, feeds: 0.85 };

export const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim()); if (!m || +m[1] > 24 || +m[2] > 59 || (+m[1] === 24 && +m[2] > 0)) throw new Error(`not a time: ${hhmm} (use 08:00)`); return +m[1] * 60 + +m[2]; };
export const toClock = (min) => { const m = ((Math.round(min / 5) * 5) % 1440 + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

export function suggest({ plan = 'pro', kinds, from = '08:00', to = '22:00', counts = {} } = {}) {
  const cat = catalogue();
  if (!cat.plans[plan]) throw new Error(`unknown plan: ${plan} (${Object.keys(cat.plans).join(', ')})`);
  const want = new Set(kinds || cat.kinds.map((k) => k.id));
  for (const k of want) if (!cat.kinds.some((c) => c.id === k)) throw new Error(`unknown kind of run: ${k}`);
  const start = toMin(from); let end = toMin(to);
  if (end <= start) end += 1440;   // a window through midnight, or the whole day (00:00 to 00:00)
  const span = end - start, notes = [];
  if (span < MIN_BLOCK) throw new Error('the Mac has to be on for at least two hours a day for scheduled runs');
  const n = (id) => { const c = cat.kinds.find((k) => k.id === id); const v = counts[id] ?? c.per_day[plan]; if (!Number.isInteger(v) || v < 0 || v > 24) throw new Error(`${id}: a count from 0 to 24`); return want.has(id) ? v : 0; };

  // Blocks: one per application run. With no application runs, the other runs still need blocks to sit in.
  const fit = Math.max(1, Math.floor(span / MIN_BLOCK));
  let apply = n('apply');
  if (apply > fit) { notes.push(`Apply runs: ${fit} a day, not ${apply}. The Mac is on for ${Math.round(span / 60)} hours and each run gets at least two.`); apply = fit; }
  const others = ['bookmarks', 'sites', 'search', 'linkedin', 'feeds'].map((id) => [id, n(id)]);
  const blocks = Math.min(fit, Math.max(apply, ...others.map(([, c]) => c), 1));
  const block = span / blocks;
  const times = {};
  // Application runs open evenly spread blocks.
  const pick = (count) => Array.from({ length: Math.min(count, blocks) }, (_, j) => Math.floor((j + 0.5) * blocks / Math.min(count, blocks)));
  if (apply) times.apply = pick(apply).map((b) => toClock(start + b * block));
  for (const [id, count] of others) {
    if (!count) continue;
    if (count > blocks) notes.push(`${cat.kinds.find((k) => k.id === id).name}: ${blocks} a day, not ${count}, to keep runs apart.`);
    times[id] = pick(count).map((b) => toClock(start + b * block + SLOT[id] * block));
  }
  if (n('wrapup')) times.wrapup = [toClock(end - 15)];
  for (const id of Object.keys(times)) times[id] = [...new Set(times[id])].sort();
  return { plan, from: toClock(start), to: toClock(end), times, notes };
}

// The smallest gap, in minutes, between two starts of runs that use Claude (feeds are a script and do not count).
export function smallestGap(times) {
  const cat = catalogue();
  const all = Object.entries(times).filter(([id]) => cat.kinds.find((k) => k.id === id)?.claude).flatMap(([, t]) => t.map(toMin)).sort((a, b) => a - b);
  if (all.length < 2) return Infinity;
  let gap = all[0] + 1440 - all.at(-1);
  for (let i = 1; i < all.length; i++) gap = Math.min(gap, all[i] - all[i - 1]);
  return gap;
}
