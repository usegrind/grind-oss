import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseCsv, parseTime } from './outcomes-csv.mjs';
import { isSettled, progressed, hoursToReply, visaFit, FAST_HOURS } from './patterns.mjs';

export const AUTO = {
  min: 5,          // settled applications with the value
  contrast: 3,     // settled applications with another known value, to compare against
  gap: 0.2,        // difference in progress rate or fast-rejection rate
  maxActive: 3,
  coolDays: 7,     // at most one new lesson a week: one change at a time, then measure
  maxDelta: 10,    // one lesson, and all lessons together, never move a posting further than this
  scale: 40,       // points for a full gap (effect 1.0) on unlimited evidence, before the cap
  shrink: 10,      // evidence weight n / (n + shrink): 5 applications count a third, 10 half, 30 three quarters
  control: 5,      // 1 in 5 matching postings ignore the lesson, so a wrong lesson can still be caught
};

const low = (v) => (v || '').trim().toLowerCase();
function sponsorship(r) {
  const v = low(r.posting_sponsorship);
  if (!v) return '';
  if (v.startsWith('refus') || v === 'no') return 'refuses';
  if (v === 'yes' || v.startsWith('offer')) return 'offers';
  if (v.startsWith('case')) return 'case by case';
  return v === 'unstated' ? 'unstated' : '';
}
function postingAge(r) {
  const v = low(r.age_bucket);
  if (/^(0-2d|3-7d|0-7d)$/.test(v)) return '0-7 days';
  if (/^(7|8)-14d$/.test(v)) return '8-14 days';
  if (/^(15d\+|15-28d)$/.test(v)) return '15+ days';
  return '';
}
function years(r) {
  const m = low(r.years_asked).match(/\d+/);
  if (!m) return /none|not stated/.test(low(r.years_asked)) ? 'none stated' : '';
  const n = Number(m[0]);
  return n <= 3 ? '1-3' : n <= 5 ? '4-5' : '6+';
}
const mode = (r) => ({ office: 'onsite', 'on-site': 'onsite' })[low(r.location_type)] || (['remote', 'hybrid', 'onsite'].includes(low(r.location_type)) ? low(r.location_type) : '');

// Readings known from the posting before applying. Nothing the person answered is here.
export const RANKABLE = [
  ['visa fit', visaFit],
  ['posting on sponsorship', sponsorship],
  ['work mode of posting', mode],
  ['years asked', years],
  ['posting age', postingAge],
  ['sector', (r) => low(r.sector).replace(/-/g, ' ')],
  ['level', (r) => low(r.level)],
  ['platform', (r) => low(r.platform)],
  ['channel', (r) => low(r.channel)],
  ['country lock', (r) => (['yes', 'no'].includes(low(r.country_locked)) ? low(r.country_locked) : '')],
];
// Never changed by a lesson, whatever the evidence. Listed in lessons.md so the boundary is visible.
export const LOCKED = 'facts, titles, dates and numbers; every answer to a form question (sponsorship, work rights, countries, title, employer, work mode, salary); the wording of any answer, letter or message; pay floors; the role list and the skip list; anything sent';

const fast = (r) => r.outcome === 'rejected' && (hoursToReply(r) ?? Infinity) < FAST_HOURS;
const rates = (rs) => ({ n: rs.length, progress: rs.length ? rs.filter(progressed).length / rs.length : 0, fast: rs.length ? rs.filter(fast).length / rs.length : 0 });
const r2 = (x) => Math.round(x * 100) / 100;
const dayMs = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Lessons the evidence supports today, strongest first. Pure: rows and a date in, candidates out.
export function candidates(rows, today) {
  const settled = rows.filter((r) => r.kind !== 'investor' && r.kind !== 'client' && isSettled(r, today) && r.outcome !== 'withdrawn');
  const out = [];
  for (const [dim, read] of RANKABLE) {
    const by = {};
    for (const r of settled) { const v = read(r); if (v) (by[v] ||= []).push(r); }
    for (const [value, group] of Object.entries(by)) {
      const others = settled.filter((r) => { const v = read(r); return v && v !== value; });
      if (group.length < AUTO.min || others.length < AUTO.contrast) continue;
      const g = rates(group), o = rates(others);
      const worse = o.progress - g.progress >= AUTO.gap || g.fast - o.fast >= AUTO.gap;
      const better = g.progress - o.progress >= AUTO.gap || o.fast - g.fast >= AUTO.gap;
      if (worse === better) continue; // no clear difference, or the two measures disagree
      out.push({
        id: `${slug(dim)}--${slug(value)}`, dim, value, delta: weigh(rows, today, dim, value).delta,
        strength: Math.max(Math.abs(g.progress - o.progress), Math.abs(g.fast - o.fast)),
        evidence: { n: g.n, progress: r2(g.progress), fast: r2(g.fast), others: o.n, othersProgress: r2(o.progress), othersFast: r2(o.fast), ids: group.map((r) => r.id) },
      });
    }
  }
  return out.sort((a, b) => b.strength - a.strength || b.evidence.n - a.evidence.n);
}

// The weight a reading earns today. effect: half the progress gap plus half the fast-rejection gap, from -1 to 1
// (negative: the matching postings do worse). It is shrunk by the smaller side's count, so a lesson leaning on
// 5 applications, or compared against 3, counts for little until more arrive.
export function weigh(rows, today, dim, value) {
  const read = RANKABLE.find(([d]) => d === dim)?.[1];
  const settled = rows.filter((r) => r.kind !== 'investor' && r.kind !== 'client' && isSettled(r, today) && r.outcome !== 'withdrawn');
  const group = read ? settled.filter((r) => read(r) === value) : [];
  const others = read ? settled.filter((r) => { const v = read(r); return v && v !== value; }) : [];
  const g = rates(group), o = rates(others);
  const effect = g.n && o.n ? ((g.progress - o.progress) + (o.fast - g.fast)) / 2 : 0;
  const m = Math.min(g.n, o.n);
  const delta = Math.round(Math.max(-AUTO.maxDelta, Math.min(AUTO.maxDelta, AUTO.scale * effect * (m / (m + AUTO.shrink))))) || 0;
  return { delta, evidence: { n: g.n, progress: r2(g.progress), fast: r2(g.fast), others: o.n, othersProgress: r2(o.progress), othersFast: r2(o.fast), ids: group.map((r) => r.id) } };
}

const overlap = (a, b) => { const s = new Set(b); return a.filter((x) => s.has(x)).length / Math.max(1, Math.min(a.length, b.length)); };

// One step of the loop: judge active lessons, then adopt at most one. Pure: returns the new state and what changed.
export function step(state, rows, today) {
  const lessons = (state.lessons || []).map((l) => ({ ...l }));
  const changes = [];
  const settled = rows.filter((r) => isSettled(r, today) && r.outcome !== 'withdrawn');
  // Every tracked lesson is weighed again on all the evidence so far: it grows, shrinks or turns around.
  for (const l of lessons.filter((x) => x.state === 'active')) {
    const w = weigh(rows, today, l.dim, l.value);
    if (w.delta !== l.delta) {
      changes.push(`${l.id} ${fmt(l.delta)} -> ${fmt(w.delta)} (${w.evidence.n} settled against ${w.evidence.others})`);
      (l.history ||= []).push({ date: iso(today), delta: w.delta, n: w.evidence.n, others: w.evidence.others });
    }
    Object.assign(l, { delta: w.delta, evidence: w.evidence, weighed: iso(today) });
  }
  const active = lessons.filter((l) => l.state === 'active' && !l.approved);
  const lastAdopted = Math.max(0, ...lessons.filter((l) => !l.approved).map((l) => parseTime(l.since)?.getTime() || 0));
  if (active.length < AUTO.maxActive && today.getTime() - lastAdopted >= AUTO.coolDays * dayMs) {
    const all = rates(settled);
    const pick = candidates(rows, today).find((c) => {
      const past = lessons.find((l) => l.id === c.id);
      if (past && (past.state === 'active' || past.state === 'vetoed')) return false;
      if (past && past.state === 'retired' && c.evidence.n < 2 * past.evidence.n) return false; // back only on twice the evidence
      return !active.some((l) => overlap(c.evidence.ids, l.evidence.ids) >= 0.8); // the same applications under another name
    });
    if (pick) {
      const { strength, ...l } = pick;
      lessons.push({ ...l, state: 'active', since: iso(today), weighed: iso(today), history: [{ date: iso(today), delta: l.delta, n: l.evidence.n, others: l.evidence.others }], baseline: { n: all.n, progress: r2(all.progress), fast: r2(all.fast) } });
      changes.push(`adopted ${l.id}: ${describe(l)}`);
    }
  }
  return { state: { ...state, lessons }, changes };
}

const fmt = (d) => (d > 0 ? `+${d}` : `${d}`);

// A lesson the person approved, tracked from now on with the same moving weight (not counted in the caps).
export function track(state, rows, today, dim, value, why) {
  if (!RANKABLE.some(([d]) => d === dim)) throw new Error(`Unknown reading "${dim}". Known: ${RANKABLE.map(([d]) => d).join(', ')}`);
  const id = `${slug(dim)}--${slug(value)}`;
  const lessons = (state.lessons || []).filter((l) => l.id !== id);
  const w = weigh(rows, today, dim, value);
  lessons.push({ id, dim, value, ...w, state: 'active', approved: true, why: why || 'approved by the person', since: iso(today), weighed: iso(today), history: [{ date: iso(today), delta: w.delta, n: w.evidence.n, others: w.evidence.others }] });
  return { ...state, lessons };
}

export function describe(l) {
  const e = l.evidence;
  const dir = l.delta < 0 ? `rank ${-l.delta} points lower` : l.delta > 0 ? `rank ${l.delta} points higher` : 'no change yet (the evidence is even or too thin)';
  return `${l.dim} = ${l.value}: ${dir}. Evidence: ${e.n} settled, ${Math.round(e.progress * 100)}% progressed and ${Math.round(e.fast * 100)}% rejected within 48 hours, against ${Math.round(e.othersProgress * 100)}% and ${Math.round(e.othersFast * 100)}% for the other ${e.others}`;
}

// The adjustment for one posting. A stable 1 in AUTO.control of matching postings are controls.
export function rank(state, posting) {
  const key = posting.url || posting.id || JSON.stringify(posting);
  const control = (id) => parseInt(createHash('sha256').update(`${id}|${key}`).digest('hex').slice(0, 8), 16) % AUTO.control === 0;
  const applied = [], controls = [];
  let delta = 0;
  for (const l of (state.lessons || []).filter((x) => x.state === 'active')) {
    const read = RANKABLE.find(([d]) => d === l.dim)?.[1];
    if (!read || !l.delta || read(posting) !== l.value) continue;
    if (control(l.id)) { controls.push(l.id); continue; }
    applied.push(l.id); delta += l.delta;
  }
  delta = Math.max(-AUTO.maxDelta, Math.min(AUTO.maxDelta, delta));
  return { delta, applied, control: controls };
}

const START = '<!-- auto-lessons:start -->', END = '<!-- auto-lessons:end -->';
export function render(state) {
  const ls = state.lessons || [];
  const trail = (l) => (l.history || []).length > 1 ? ` Weight so far: ${l.history.map((h) => `${h.date} ${fmt(h.delta)}`).join(', ')}.` : '';
  const line = (l) => `- \`${l.id}\` (since ${l.since}${l.approved ? ', approved by the person' : ''}${l.ended ? `, ${l.state} ${l.ended}: ${l.why}` : ''}): ${describe(l)}.${trail(l)}`;
  const active = ls.filter((l) => l.state === 'active'), ended = ls.filter((l) => l.state !== 'active');
  return [START, '## Applied automatically (method only)', '',
    `Written by \`auto-lessons.mjs\`; do not edit by hand. A lesson here only moves a posting's ranking score, at most ${AUTO.maxDelta} points in all, and 1 in ${AUTO.control} matching postings ignore it as a control. Its weight is not fixed: every run weighs it again on all settled applications, so a lesson on a few outcomes moves a posting a few points, more evidence moves it further, and if the matching postings start doing better it falls to zero and turns positive. A new one needs ${AUTO.min}+ settled applications against ${AUTO.contrast}+ others and a ${AUTO.gap * 100}-point gap; at most one new lesson a week and ${AUTO.maxActive} at a time, plus any he approved (\`--track\`). Undo any with \`npm run lessons -- --undo <id>\`.`, '',
    `Never changed this way: ${LOCKED}.`, '',
    ...(active.length ? active.map(line) : ['None active.']), '',
    ...(ended.length ? ['Retired or undone:', '', ...ended.map(line), ''] : []), END].join('\n');
}
export function writeSection(md, section) {
  if (md.includes(START) && md.includes(END)) return md.slice(0, md.indexOf(START)) + section + md.slice(md.indexOf(END) + END.length);
  const at = md.indexOf('## Retired');
  return at >= 0 ? `${md.slice(0, at)}${section}\n\n${md.slice(at)}` : `${md.trimEnd()}\n\n${section}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
  const STATE = 'profile/lessons.json', MD = 'profile/lessons.md';
  const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { lessons: [] };
  const save = (s) => {
    writeFileSync(STATE, JSON.stringify(s, null, 1) + '\n');
    if (existsSync(MD)) writeFileSync(MD, writeSection(readFileSync(MD, 'utf8'), render(s)));
  };
  if (args.includes('--rank')) {
    console.log(JSON.stringify(rank(state, JSON.parse(opt('rank')))));
  } else if (args.includes('--undo')) {
    const l = state.lessons.find((x) => x.id === opt('undo'));
    if (!l) { console.error(`No lesson ${opt('undo')}. Active: ${state.lessons.filter((x) => x.state === 'active').map((x) => x.id).join(', ') || 'none'}`); process.exit(1); }
    Object.assign(l, { state: 'vetoed', ended: iso(new Date()), why: opt('why') || 'undone by the person' });
    save(state);
    console.log(`Undone: ${l.id}. It will not be adopted again.`);
  } else if (args.includes('--track')) {
    const [dim, value] = (opt('track') || '').split('=').map((x) => x.trim().toLowerCase());
    if (!dim || !value) { console.error('Use --track "<reading>=<value>", for example --track "country lock=yes"'); process.exit(1); }
    const today = new Date(`${opt('today') || iso(new Date())}T12:00:00Z`);
    const rows = parseCsv(readFileSync('profile/outcomes.csv', 'utf8'));
    const next = track(state, rows, today, dim, value, opt('why'));
    save(next);
    const l = next.lessons.find((x) => x.id === `${slug(dim)}--${slug(value)}`);
    console.log(`Tracking ${l.id}: ${describe(l)}`);
  } else if (args.includes('--list')) {
    for (const l of state.lessons) console.log(`${l.state.padEnd(8)} ${l.id}: ${describe(l)}`);
    if (!state.lessons.length) console.log('No lessons yet.');
  } else {
    if (!existsSync('profile/outcomes.csv')) { console.error('No profile/outcomes.csv in this folder.'); process.exit(1); }
    const today = new Date(`${opt('today') || iso(new Date())}T12:00:00Z`);
    const rows = parseCsv(readFileSync('profile/outcomes.csv', 'utf8'));
    const { state: next, changes } = step(state, rows, today);
    if (!args.includes('--dry-run')) save(next);
    const active = next.lessons.filter((l) => l.state === 'active');
    const settled = rows.filter((r) => isSettled(r, today)).length;
    console.log(`Lessons: ${changes.length ? changes.join('; ') : 'no change'}. ${active.length} active (${active.map((l) => l.id).join(', ') || 'none'}). ${settled} settled applications.${args.includes('--dry-run') ? ' (dry run, nothing written)' : ''}`);
  }
}
