
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ws = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ws, 'profile', 'coverage.json');
const SOON_DAYS = 14;
const nDays = (n) => `${n} day${n === 1 ? '' : 's'}`;

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const asJson = args.includes('--json');
const weighted = args.includes('--weighted');
const touchId = opt('--touch');
const today = opt('--today') || new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD on the Mac's clock
const fail = (msg) => { console.error(msg); process.exit(2); };
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) fail(`--today wants YYYY-MM-DD, got "${today}".`);
if (args.includes('--touch') && !touchId) fail('--touch wants an area id, for example: npm run coverage -- --touch D7');

if (!existsSync(FILE)) fail('profile/coverage.json is missing.');
let doc;
try { doc = JSON.parse(readFileSync(FILE, 'utf8')); } catch (e) { fail(`profile/coverage.json could not be read (${e.message}).`); }
const areas = doc.areas || {};

// ---------- --touch: the only write ----------
if (touchId) {
  const a = areas[touchId];
  if (!a) fail(`No area "${touchId}" in profile/coverage.json (ids look like A1 to J7).`);
  const before = a.last_confirmed;
  a.last_confirmed = today;
  a.last_confirmed_from = 'touched';
  const tmp = `${FILE}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n');
  renameSync(tmp, FILE);
  console.log(`${touchId} (${a.title}): last_confirmed ${before ?? 'none'} -> ${today}. Nothing else changed.`);
  process.exit(0);
}

// ---------- dates ----------
const day = (s) => Date.parse(`${s}T00:00:00Z`);
const addDays = (s, n) => new Date(day(s) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((day(b) - day(a)) / 86400000);
function staleOn(a) {
  const dates = [];
  if (a.last_confirmed && Number.isFinite(a.stale_after_days)) dates.push(addDays(a.last_confirmed, a.stale_after_days));
  if (a.review_by) dates.push(a.review_by);
  return dates.sort()[0] || null;
}

// ---------- map drift: every file and section the map points to ----------
const abs = (p) => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : path.join(ws, p));
function sectionText(text, section) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').startsWith(section));
  if (i < 0) return null;
  const level = lines[i].match(/^#+/)[0].length;
  let j = i + 1;
  while (j < lines.length && !new RegExp(`^#{1,${level}}\\s`).test(lines[j])) j++;
  return lines.slice(i, j).join('\n');
}
const drift = [];
for (const [id, a] of Object.entries(areas)) {
  for (const ref of a.files || []) {
    const p = abs(ref.path);
    if (!existsSync(p)) { drift.push(`${id}: ${ref.path} does not exist`); continue; }
    if (!/\.md$/.test(ref.path) || (!ref.section && !ref.match)) continue;
    let text = readFileSync(p, 'utf8');
    if (ref.section) {
      text = sectionText(text, ref.section);
      if (text === null) { drift.push(`${id}: ${ref.path} has no section "${ref.section}"`); continue; }
    }
    for (const m of ref.match || []) if (!text.includes(m)) drift.push(`${id}: ${ref.path}${ref.section ? ` "${ref.section}"` : ''} no longer mentions "${m}"`);
  }
}

// ---------- shape checks ----------
const STATUSES = ['complete', 'partial', 'unknown', 'not_applicable'];
const problems = [];
for (const [id, a] of Object.entries(areas)) {
  if (!STATUSES.includes(a.status)) problems.push(`${id}: status "${a.status}" is not one of ${STATUSES.join(', ')}`);
  if (![1, 2, 3].includes(a.tier)) problems.push(`${id}: tier must be 1, 2 or 3`);
  if ((a.status === 'partial' || a.status === 'unknown') && !a.question) problems.push(`${id}: ${a.status} with no question`);
}
if (Object.keys(areas).length !== 63) problems.push(`${Object.keys(areas).length} areas; the coverage map has 63`);

// ---------- summary ----------
const list = Object.entries(areas).map(([id, a]) => {
  const on = a.status === 'not_applicable' ? null : staleOn(a);
  return { id, ...a, stale_on: on, days_left: on ? daysBetween(today, on) : null };
});
const applicable = list.filter((a) => a.status !== 'not_applicable');
const count = (xs, s) => xs.filter((a) => a.status === s).length;
const counts = Object.fromEntries(STATUSES.map((s) => [s, count(list, s)]));
const byTier = Object.fromEntries([1, 2, 3].map((t) => {
  const xs = list.filter((a) => a.tier === t);
  return [t, { areas: xs.length, ...Object.fromEntries(STATUSES.map((s) => [s, count(xs, s)])) }];
}));
const gap = (a) => a.status === 'partial' || a.status === 'unknown';
const gaps = list.filter(gap).sort((x, y) => x.tier - y.tier || Number(x.gate_met !== false) - Number(y.gate_met !== false) || x.id.localeCompare(y.id, 'en', { numeric: true }));
const gate = (t) => {
  const xs = list.filter((a) => a.tier === t && a.status !== 'not_applicable');
  const failing = xs.filter((a) => a.status === 'unknown' || (a.status === 'partial' && a.gate_met !== true));
  return { met: failing.length === 0, failing: failing.map((a) => a.id) };
};
const pct = (n) => Math.round((100 * n) / (applicable.length || 1));
const answered = { complete_pct: pct(counts.complete), at_least_partial_pct: pct(counts.complete + counts.partial), auto_submit_bar_pct: 50 };
if (weighted) answered.weighted_pct = pct(counts.complete + counts.partial / 2);
const stale = list.filter((a) => a.stale_on && a.days_left < 0).sort((x, y) => x.days_left - y.days_left);
const soon = list.filter((a) => a.stale_on && a.days_left >= 0 && a.days_left <= SOON_DAYS).sort((x, y) => x.days_left - y.days_left);

const pick = (a) => ({ id: a.id, title: a.title, tier: a.tier, status: a.status, ...(a.tier <= 2 ? { gate_met: a.gate_met } : {}), blocks: a.blocks, question: a.question, follow_ups: a.follow_ups, files: (a.files || []).map((f) => f.path + (f.section ? `#${f.section}` : '')), last_confirmed: a.last_confirmed, stale_on: a.stale_on, days_left: a.days_left });

if (asJson) {
  console.log(JSON.stringify({ today, file: 'profile/coverage.json', built: doc.built, counts, by_tier: byTier, answered, gates: { 1: gate(1), 2: gate(2) }, gaps: gaps.map(pick), stale: stale.map(pick), stale_within_14_days: soon.map(pick), map_drift: drift, problems }, null, 2));
} else {
  const out = [];
  const p = (s = '') => out.push(s);
  p(`Coverage of what the system knows, ${today} (profile/coverage.json, built ${doc.built}).`);
  p(`${list.length} areas: ${counts.complete} complete, ${counts.partial} partial, ${counts.unknown} unknown, ${counts.not_applicable} not applicable.`);
  p(`Answered: ${answered.complete_pct}% complete, ${answered.at_least_partial_pct}% at least partly (the auto-submit bar is ${answered.auto_submit_bar_pct}%).`);
  if (weighted) p(`Weighted: ${answered.weighted_pct}% (complete counts 1, partial 0.5, unknown 0).`);
  for (const t of [1, 2, 3]) p(`  Tier ${t}: ${byTier[t].areas} areas, ${byTier[t].complete} complete, ${byTier[t].partial} partial, ${byTier[t].unknown} unknown${byTier[t].not_applicable ? `, ${byTier[t].not_applicable} not applicable` : ''}.`);
  for (const t of [1, 2]) {
    const g = gate(t);
    p(`Gate ${t} (${t === 1 ? 'nothing runs' : 'nothing is submitted or sent'} without it): ${g.met ? 'met' : `NOT met, because of ${g.failing.join(', ')}`}.`);
  }
  const show = (a) => {
    const flag = a.tier <= 2 ? (a.gate_met ? ' (gate still met)' : ' (BLOCKS the gate)') : a.blocks?.length ? ` (would stop: ${a.blocks.join(', ')}, for that item)` : '';
    p(`  ${a.id.padEnd(3)} ${a.status}${flag}: ${a.title}`);
    p(`      Ask: ${a.question}`);
    for (const f of a.follow_ups || []) p(`      Also: ${f}`);
  };
  for (const t of [1, 2, 3]) {
    const xs = gaps.filter((a) => a.tier === t);
    p();
    p(`Tier ${t} gaps: ${xs.length || 'none'}`);
    xs.forEach(show);
  }
  p();
  p(`Stale now: ${stale.length ? '' : 'none'}`);
  for (const a of stale) p(`  ${a.id.padEnd(3)} since ${a.stale_on} (${nDays(-a.days_left)}): ${a.title}. Last confirmed ${a.last_confirmed}. ${a.review_by === a.stale_on ? a.review_why : a.stale_why}`);
  p(`Going stale within ${SOON_DAYS} days: ${soon.length ? '' : 'none'}`);
  for (const a of soon) p(`  ${a.id.padEnd(3)} on ${a.stale_on} (${a.days_left === 0 ? 'today' : `in ${nDays(a.days_left)}`}): ${a.title}. Last confirmed ${a.last_confirmed}. ${a.review_by === a.stale_on ? a.review_why : a.stale_why}`);
  const later = list.filter((a) => a.review_by && a.stale_on && a.days_left > SOON_DAYS);
  for (const a of later) p(`  (later) ${a.id} by ${a.stale_on}: ${a.review_why}`);
  p();
  p(drift.length ? `Map drift (a file or section the map points to has moved; fix profile/coverage.json):\n${drift.map((d) => `  ${d}`).join('\n')}` : 'Map drift: none (every file and section the map points to exists).');
  if (problems.length) p(`Shape problems:\n${problems.map((d) => `  ${d}`).join('\n')}`);
  console.log(out.join('\n'));
}
