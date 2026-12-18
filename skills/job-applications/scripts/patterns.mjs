// Pattern recognition over the outcome log, for review.mjs.
//
// It reads profile/outcomes.csv rows (columns: references/learning.md) and the post-mortems in
// applications/<id>/rejection-analysis.md, and returns Markdown sections. It never changes a rule:
// a pattern is a question with its evidence, and a lesson goes to the person for approval.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTime, hoursBetween } from './outcomes-csv.mjs';
import { setting } from './profile-config.mjs';

export const MIN_EVIDENCE = 3; // never claim a pattern from fewer settled outcomes than this
export const SETTLE_DAYS = 21;
export const FAST_HOURS = 48;
export const FINAL = ['rejected', 'interview', 'assessment', 'offer', 'hired', 'withdrawn', 'closed'];
export const progressed = (r) => ['interview', 'assessment', 'offer', 'hired'].includes(r.outcome);
// Settled without progress: rejected, closed, or no answer after the settle window. Withdrawn is neither.
const stalled = (r) => ['rejected', 'closed', 'no reply', 'received'].includes(r.outcome);
const days = (from, to) => Math.floor((to - from) / 86400000);

export function isSettled(r, today) {
  if (!r.date_sent) return false;
  if (FINAL.includes(r.outcome)) return true;
  const sent = parseTime(r.date_sent);
  return ['no reply', 'received'].includes(r.outcome) && sent && days(sent, today) >= SETTLE_DAYS;
}

// "~value" means rebuilt from the rules in force at the time, not a saved record.
const clean = (v) => (v || '').replace(/^~/, '').trim();
// The CV headline's shared ending (profile/config.json identity.headline_suffix; this fallback is the value before it).
const SUFFIX = setting('.', 'identity.headline_suffix', null);
const HEADLINE_SUFFIX = typeof SUFFIX === 'string' && SUFFIX ? new RegExp(`${SUFFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) : / · Co-founder, Halcyon Games$/;
const inferred = (v) => (v || '').startsWith('~');
const label = (r) => `${r.company} (${r.role})`;

export function hoursToReply(r) {
  if (r.hours_to_reply !== '' && r.hours_to_reply != null && !Number.isNaN(Number(r.hours_to_reply))) return Number(r.hours_to_reply);
  const a = parseTime(r.applied_at), b = parseTime(r.replied_at);
  return a && b ? hoursBetween(a, b) : null;
}
const fastRejected = (r) => r.outcome === 'rejected' && (hoursToReply(r) ?? Infinity) < FAST_HOURS;

// ---- Derived dimensions ----------------------------------------------------------------------

const ALIASES = { us: 'united states', usa: 'united states', 'united states of america': 'united states', uk: 'united kingdom',
  'great britain': 'united kingdom', uae: 'united arab emirates', 'the netherlands': 'netherlands', holland: 'netherlands' };
const EUROPE = ['germany', 'united kingdom', 'france', 'switzerland', 'poland', 'portugal', 'netherlands', 'belgium', 'ireland',
  'spain', 'italy', 'sweden', 'denmark', 'norway', 'finland', 'austria', 'czech republic', 'estonia', 'greece', 'romania'];
const country = (s) => { const k = s.trim().toLowerCase(); return ALIASES[k] || k; };
const list = (s) => clean(s).split(';').map(country).filter(Boolean);

// How the countries ticked compare with the posting's own.
export function countriesScope(r) {
  const answered = list(r.countries_answered), posting = list(r.posting_countries);
  if (!answered.length || !posting.length) return '';
  const inside = (c) => posting.includes(c) || (posting.includes('europe') && EUROPE.includes(c));
  const extra = answered.filter((c) => !inside(c)).length;
  if (extra === 0) return "posting's countries only";
  if (extra <= 2) return "posting's + up to 2 others";
  return `wider (${answered.length} ticked, ${extra} outside the posting)`;
}

// Country lock and visa together: a common screen.
export function visaFit(r) {
  if (r.country_locked === 'no') return 'not locked';
  if (r.country_locked !== 'yes') return '';
  if (r.posting_sponsorship === 'yes' || r.posting_relocation === 'yes') return 'locked, sponsorship or relocation stated';
  if (r.posting_sponsorship === 'no') return 'locked, posting refuses sponsorship';
  if (r.visa_needed === 'yes') return 'locked, needs a visa, posting silent';
  if (r.visa_needed === 'no') return 'locked, no visa needed';
  return '';
}

// Does the work mode answered fit the posting's (location_type)? Office answers fit hybrid and on-site.
export function workModeMatch(r) {
  const a = clean(r.work_mode_answer).toLowerCase(), p = (r.location_type || '').toLowerCase();
  if (!a || !p) return '';
  const office = (x) => /office|onsite|on-site|on site|hybrid|in person/.test(x);
  if (/remote/.test(a)) return p === 'remote' ? 'match' : 'mismatch';
  if (office(a)) return p === 'remote' ? 'mismatch' : 'match';
  return '';
}

// Is the job title given the same job as the role? Seniority words are ignored.
const SENIORITY = /\b(senior|sr\.?|staff|lead|principal|founding|junior|mid|head of)\b/g;
const core = (s) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[,\-–].*$/, '').replace(SENIORITY, '').replace(/\s+/g, ' ').trim();
export function titleMatch(r) {
  const t = core(clean(r.title_used)), role = core(r.role || '');
  if (!t || !role) return '';
  return role.includes(t) || t.includes(role) ? 'same job as the role' : 'different job from the role';
}

export function yearsBucket(r) {
  const y = (r.years_asked || '').trim().toLowerCase();
  if (!y) return '';
  if (y === 'none' || y === '0') return 'none stated';
  const n = Number(y.replace(/\+$/, ''));
  if (Number.isNaN(n)) return '';
  return n <= 3 ? '1-3' : n <= 5 ? '4-5' : '6+';
}

// The dimensions the new fields give: [name, how to read it, which values are a known risk].
// Risk values come from the post-mortem checklist (templates/rejection-analysis.md). Only they can
// become a rejection hypothesis below the threshold; any value can become a progress hypothesis.
export const DIMENSIONS = [
  ['visa fit', visaFit, (v) => /posting silent|refuses/.test(v)],
  ['countries ticked', countriesScope, (v) => v.startsWith('wider')],
  ['title vs role', titleMatch, (v) => v.startsWith('different')],
  ['title used', (r) => clean(r.title_used)],
  ['employer answered', (r) => clean(r.employer_answer), (v) => v === '(left blank)'],
  ['cover letter', (r) => r.cover_letter || '', (v) => v === 'no'],
  ['work mode vs posting', workModeMatch, (v) => v === 'mismatch'],
  ['sponsorship answered', (r) => clean(r.sponsorship_answer)],
  ['posting on sponsorship', (r) => r.posting_sponsorship || ''],
  ['country locked', (r) => r.country_locked || ''],
  ['years asked', yearsBucket],
  // The suffix every headline shares is left out so headlines compare (profile/config.json identity.headline_suffix).
  ['CV headline', (r) => clean(r.cv_headline).replace(HEADLINE_SUFFIX, '')],
];
const RAW_FOR = { 'title used': 'title_used', 'employer answered': 'employer_answer', 'sponsorship answered': 'sponsorship_answer', 'title vs role': 'title_used' };

// ---- Groups and patterns ---------------------------------------------------------------------

export function buildGroups(rows, today) {
  const settled = rows.filter((r) => isSettled(r, today));
  const open = rows.filter((r) => r.date_sent && !isSettled(r, today));
  const overall = {
    n: settled.length,
    progress: settled.length ? settled.filter(progressed).length / settled.length : 0,
    fast: settled.length ? settled.filter(fastRejected).length / settled.length : 0,
  };
  const groups = [];
  for (const [dim, read, risk] of DIMENSIONS) {
    const by = {};
    for (const r of rows) {
      if (!r.date_sent) continue;
      const v = read(r); if (!v) continue; // blank = not known; unknowns are not evidence
      const g = (by[v] ||= { dim, value: v, risk: risk ? risk(v) : false, settled: [], open: [], inferred: false });
      (isSettled(r, today) ? g.settled : g.open).push(r);
      if (RAW_FOR[dim] && inferred(r[RAW_FOR[dim]])) g.inferred = true;
    }
    for (const g of Object.values(by)) {
      const n = g.settled.length;
      g.n = n;
      g.progressed = g.settled.filter(progressed).length;
      g.rejected = g.settled.filter((r) => r.outcome === 'rejected').length;
      g.stalled = g.settled.filter(stalled).length;
      g.fastRejected = g.settled.filter(fastRejected).length;
      g.progressRate = n ? g.progressed / n : 0;
      g.fastRate = n ? g.fastRejected / n : 0;
      // Settled applications with a different known value on this dimension: the contrast group.
      g.contrast = settled.filter((r) => { const v = read(r); return v && v !== g.value; }).length;
      groups.push(g);
    }
  }
  return { settled, open, overall, groups };
}

const pct = (x) => `${Math.round(x * 100)}%`;
const ids = (rs) => rs.map(label).join('; ') || 'none';

export function classify({ groups, overall }, min = MIN_EVIDENCE) {
  const patterns = [], hypotheses = [];
  for (const g of groups) {
    if (g.n >= min) {
      const differs = Math.abs(g.progressRate - overall.progress) >= 0.2 || Math.abs(g.fastRate - overall.fast) >= 0.2
        || (g.progressed === 0 && g.n >= 5);
      if (differs && g.contrast > 0) patterns.push({ ...g, kind: 'differs' });
      else if (g.contrast === 0 && (g.progressed === 0 || g.progressed === g.n)) patterns.push({ ...g, kind: 'no contrast' });
    } else if (g.n > 0 && ((g.stalled === g.n && g.risk) || g.progressed === g.n)) {
      hypotheses.push(g);
    }
  }
  return { patterns, hypotheses };
}

// Same applications seen through several dimensions are one finding, not several.
function merge(items, key) {
  const m = {};
  for (const it of items) (m[key(it)] ||= []).push(it);
  return Object.values(m);
}

// ---- Post-mortems ----------------------------------------------------------------------------

export function postMortemPath(r, root) {
  const listed = r.post_mortem && join(root, r.post_mortem);
  if (listed && existsSync(listed)) return r.post_mortem;
  const def = join('applications', r.id, 'rejection-analysis.md');
  return existsSync(join(root, def)) ? def : '';
}

export function doDifferently(text) {
  const section = (re) => { const m = text.split(/^## /m).find((s) => re.test(s.split('\n')[0])); return m ? m.split('\n').slice(1).join('\n').trim() : ''; };
  const own = section(/differently/i);
  if (own) {
    const lines = own.split('\n').map((l) => l.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').trim()).filter((l) => l && !l.startsWith('<!--') && !l.startsWith('['));
    if (lines.length) return lines.join(' ');
  }
  const fix = section(/what to change|fixed now|proposed/i);
  const leads = [...fix.matchAll(/^\s*(?:[-*]|\d+\.)\s*\*\*(.+?)\*\*/gm)].map((m) => m[1].replace(/[.:]$/, ''));
  return leads.length ? leads.join('; ') + '.' : '';
}

// ---- Report ----------------------------------------------------------------------------------

const SPEED = [
  [FAST_HOURS, 'under 48 h', 'Usually a screen on structured fields (location, work authorisation, sponsorship, knock-out questions, countries), often automatic or a quick recruiter pass. Check those answers first; the CV and portfolio were probably not the reason.'],
  [24 * 7, '2 to 7 days', 'Usually a recruiter read the CV against the must-haves (title, years, recent relevant work).'],
  [24 * 21, '1 to 3 weeks', 'Usually a hiring-manager review or a shortlist that closed.'],
  [Infinity, '3 weeks or more', 'Often the role was filled or the pipeline cleared in bulk; says little about the application.'],
];
const speedOf = (h) => SPEED.find(([max]) => h < max);

export function patternSections(rows, { today, root = '.', min = MIN_EVIDENCE } = {}) {
  const L = [];
  const data = buildGroups(rows, today);
  const { patterns, hypotheses } = classify(data, min);
  const rejected = rows.filter((r) => r.outcome === 'rejected');

  // (a) Post-mortems due
  L.push('## Post-mortems due', '');
  const due = rejected.filter((r) => !postMortemPath(r, root));
  if (!due.length) L.push(rejected.length ? 'None: every rejection has one.' : 'None (no rejections yet).', '');
  for (const r of due) L.push(`- **${label(r)}**, rejected ${r.outcome_date || '(date not logged)'}: write \`applications/${r.id}/rejection-analysis.md\` from \`templates/rejection-analysis.md\` (or run \`intake.mjs ${r.id} --rejected <time>\`).`);
  if (due.length) L.push('');

  // (b) Time to reply
  L.push('## How fast the answers came', '');
  const timed = rows.filter((r) => r.date_sent && FINAL.includes(r.outcome) && hoursToReply(r) != null);
  const untimed = rejected.filter((r) => hoursToReply(r) == null);
  if (!timed.length) L.push('No timed answers yet.', '');
  for (const [, name, meaning] of SPEED) {
    const inB = timed.filter((r) => speedOf(hoursToReply(r))[1] === name);
    if (!inB.length) continue;
    const parts = inB.map((r) => `${label(r)}: ${r.outcome} after ${hoursToReply(r)} h${r.reply_kind ? `, ${r.reply_kind}` : ''}${r.reply_route ? `, reply route ${r.reply_route}` : ''}`);
    L.push(`- **${name}** (${inB.length}): ${parts.join('; ')}. ${meaning}`);
  }
  if (timed.length) L.push('');
  if (untimed.length) L.push(`Not timed (fill \`applied_at\` and \`replied_at\`): ${ids(untimed)}.`, '');

  // (c) Patterns on the new dimensions
  L.push(`## Patterns in what was sent (${min}+ settled outcomes)`, '');
  L.push(`Overall: ${data.overall.n} settled, ${pct(data.overall.progress)} progressed, ${pct(data.overall.fast)} rejected within 48 h. Each pattern is a question, not a rule; a lesson goes into \`profile/lessons.md\` only when the person approves it.`, '');
  if (!patterns.length) L.push(`None yet. A pattern needs ${min} or more settled applications sharing a value, and either a clear difference from the others (20 points or more) or, when nothing differs yet, every one ending the same way.`, '');
  for (const grp of merge(patterns, (p) => p.settled.map((r) => r.id).sort().join('|'))) {
    const p = grp[0];
    const what = grp.map((g) => `${g.dim} = ${g.value}`).join(', ');
    const rate = `${p.progressed} of ${p.n} progressed (${pct(p.progressRate)}, overall ${pct(data.overall.progress)}); ${p.fastRejected} rejected within 48 h (${pct(p.fastRate)}, overall ${pct(data.overall.fast)})`;
    const note = p.kind === 'no contrast'
      ? ' Every settled application with a known value shares this, so the cause cannot be separated yet: watch for one that differs.'
      : grp.length > 1 ? ' These describe the same applications, so the cause could be any of them, or something else they share.' : '';
    L.push(`- ${what}: ${rate}. Evidence: ${ids(p.settled)}.${note}${grp.some((g) => g.inferred) ? ' Some values are rebuilt from rules (~), not saved answers.' : ''}`);
  }
  if (patterns.length) L.push('');

  // (d) Hypotheses below the threshold
  L.push(`## Suspected, not yet patterns (fewer than ${min} outcomes)`, '');
  L.push('Hypotheses only. Do not change a rule on these; they say what to watch.', '');
  if (!hypotheses.length) L.push('None.', '');
  const merged = merge(hypotheses, (h) => `${h.settled.map((r) => r.id).sort().join('|')}#${h.open.map((r) => r.id).sort().join('|')}`);
  for (const grp of merged) {
    const h = grp[0];
    const what = grp.map((g) => `${g.dim} = ${g.value}`).join(', ');
    const bad = h.stalled === h.n;
    const result = !bad ? 'progress' : h.fastRejected === h.n ? 'get rejected within 48 h'
      : h.rejected === h.n ? 'get rejected' : 'go nowhere (rejected, or no answer in 21 days)';
    const need = min - h.n;
    const testers = h.open.length ? `Open applications that will test it: ${ids(h.open)}.` : 'No open application shares it yet.';
    const refute = bad ? 'Refuted if one of them reaches an interview or assessment' : 'Refuted if they are rejected';
    L.push(`- **Hypothesis:** applications with ${what} ${result}. Evidence so far: ${h.n} (${ids(h.settled)}). Confirmed by ${need} more settled outcome${need > 1 ? 's' : ''} like it, while applications without it do better. ${refute}. ${testers}${grp.some((g) => g.inferred) ? ' (Some values rebuilt from rules, marked ~.)' : ''}`);
  }
  if (hypotheses.length) L.push('');

  L.push('## What we would do differently, from the post-mortems', '');
  const pms = rejected.map((r) => ({ r, path: postMortemPath(r, root) })).filter((x) => x.path);
  if (!pms.length) L.push('No post-mortems yet.', '');
  for (const { r, path } of pms) {
    const line = doDifferently(readFileSync(join(root, path), 'utf8'));
    L.push(`- **${label(r)}**: ${line || '(no "What we\'d do differently" line yet: add one)'} (\`${path}\`)`);
  }
  if (pms.length) L.push('');

  // Gaps that keep the patterns blind
  const sent = rows.filter((r) => r.date_sent && r.kind !== 'investor' && r.kind !== 'client');
  const gaps = ['title_used', 'employer_answer', 'countries_answered', 'cover_letter', 'applied_at']
    .map((c) => [c, sent.filter((r) => !r[c]).length]).filter(([, n]) => n);
  if (gaps.length) {
    L.push('## Gaps in the log', '');
    L.push(`Blank means not known, so these applications cannot count on that dimension: ${gaps.map(([c, n]) => `\`${c}\` ${n} of ${sent.length}`).join(', ')}. From now on, copy them from \`form-answers-submitted.md\` when logging.`, '');
  }

  // Every group, with ids
  L.push('## Every group on the new fields, for reference', '', '| Dimension | Value | Settled | Progressed | Rejected <48 h | Open | Settled ids |', '|---|---|---|---|---|---|---|');
  for (const g of data.groups) L.push(`| ${g.dim} | ${g.value}${g.inferred ? ' (~)' : ''} | ${g.n} | ${g.progressed} | ${g.fastRejected} | ${g.open.length} | ${g.settled.map((r) => r.id).join(', ')} |`);
  L.push('');
  return { lines: L, summary: { patterns: patterns.length, hypotheses: merged.length, postMortemsDue: due.length } };
}
