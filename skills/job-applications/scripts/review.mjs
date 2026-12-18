
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseCsv } from './outcomes-csv.mjs';
import { patternSections, MIN_EVIDENCE, isSettled } from './patterns.mjs';

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : f; };
const today = new Date(`${opt('today', new Date().toISOString().slice(0, 10))}T12:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const OUT = opt('out', `applications/_review/${iso(today)}.md`);

// Working days between two dates (Mon to Fri).
function workingDays(from, to) {
  let n = 0; const d = new Date(from);
  while (d < to) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}
const days = (from, to) => Math.floor((to - from) / 86400000);

if (!existsSync('profile/outcomes.csv')) { console.error('No profile/outcomes.csv in this folder.'); process.exit(1); }
const rows = parseCsv(readFileSync('profile/outcomes.csv', 'utf8'));
const open = (r) => !['rejected', 'offer', 'withdrawn', 'closed', 'hired'].includes(r.outcome);

// The ladder (references/follow-ups.md). Investors and clients are spaced further apart.
function nextStep(r) {
  const kind = r.kind || 'job';
  const gap = kind === 'job' ? 7 : 10;
  const sent = new Date(`${r.date_sent}T12:00:00Z`);
  const last = r.followup_last ? new Date(`${r.followup_last}T12:00:00Z`) : null;
  const n = Number(r.followups || 0);
  // No one to ask: a no-reply rejection with no named contact gets no feedback email (rapport on LinkedIn instead).
  if (r.outcome === 'rejected' && r.reply_route === 'none' && !r.contact) return null;
  if (r.outcome === 'rejected' && r.reply_kind === 'template' && !r.contact) return null;
  if (r.outcome === 'rejected' && /no feedback ask/i.test(r.notes || '')) return null;
  if (r.outcome === 'rejected' && r.reason_given === '' && r.feedback_asks !== '2') {
    const asks = Number(r.feedback_asks || 0);
    const since = r.feedback_last ? days(new Date(`${r.feedback_last}T12:00:00Z`), today) : null;
    if (asks === 0) return { step: 'Ask for feedback (once, short, thank them first)', when: 'now' };
    if (asks === 1 && since >= 10) return { step: 'One gentle reminder about the feedback, then stop', when: 'now' };
    return null;
  }
  if (!open(r) || ['interview', 'assessment', 'unknown'].includes(r.outcome)) return null;
  if (!r.contact) return n === 0 && workingDays(sent, today) >= 7 ? { step: 'No one to email: draft a LinkedIn note to the hiring manager for the person to send', when: 'now' } : null;
  if (n === 0 && workingDays(sent, today) >= (kind === 'job' ? 7 : 10)) return { step: 'First follow-up', when: 'now' };
  if (n === 1 && last && days(last, today) >= gap) return { step: 'Second follow-up: a nudge with a date', when: 'now' };
  if (n === 2 && last && days(last, today) >= gap) return { step: 'Last follow-up: close the loop politely', when: 'now' };
  return null;
}

const due = rows.map((r) => ({ r, s: nextStep(r) })).filter((x) => x.s);

// Outcomes by pattern. A "reply" is anything a person or company sent back beyond a receipt.
const FINAL = ['rejected', 'interview', 'assessment', 'offer', 'hired', 'withdrawn', 'closed'];
const settled = rows.filter((r) => isSettled(r, today));
const unknown = rows.filter((r) => r.outcome === 'unknown');
const replied = (r) => ['interview', 'assessment', 'offer', 'hired', 'rejected'].includes(r.outcome) && r.outcome !== '';
const progressed = (r) => ['interview', 'assessment', 'offer', 'hired'].includes(r.outcome);
const DIMENSIONS = ['cv_format', 'found_via', 'cv_variant', 'sector', 'visa_needed', 'location_type', 'age_bucket', 'channel', 'platform', 'level'];
const table = [];
for (const dim of DIMENSIONS) {
  const groups = {};
  for (const r of settled) { const k = r[dim] || '(blank)'; (groups[k] ||= []).push(r); }
  for (const [k, g] of Object.entries(groups)) {
    table.push({ dim, k, n: g.length, replied: g.filter(replied).length, progressed: g.filter(progressed).length, ids: g.map((r) => `${r.company} (${r.role})`) });
  }
}
const overall = settled.length ? settled.filter(progressed).length / settled.length : 0;
const patterns = table.filter((t) => t.n >= MIN_EVIDENCE).map((t) => ({ ...t, rate: t.progressed / t.n }))
  .filter((t) => Math.abs(t.rate - overall) >= 0.2 || (t.progressed === 0 && t.n >= 5));
const reasons = rows.filter((r) => r.reason_given);

const lines = [];
lines.push(`# Review, ${iso(today)}`, '', `${rows.length} applications and outreach logged. ${settled.length} settled (an answer, or 21+ days with none). Overall, ${Math.round(overall * 100)}% reached an interview, assessment or offer.`, '');
lines.push('## Follow-ups due', '');
if (!due.length) lines.push('None today.', '');
for (const { r, s } of due) lines.push(`- **${r.company}, ${r.role}** (sent ${r.date_sent}, follow-ups so far: ${r.followups || 0}${r.contact ? `, contact: ${r.contact}` : ''}): ${s.step}.`);
if (unknown.length) {
  lines.push('', '## Status not known: ask the person', '');
  for (const r of unknown) lines.push(`- ${r.company}, ${r.role}${r.date_sent ? ` (sent ${r.date_sent})` : ''}`);
}
lines.push('', '## Reasons companies gave', '');
if (!reasons.length) lines.push('None yet.', '');
for (const r of reasons) lines.push(`- ${r.company}, ${r.role} (${r.outcome_date || 'date not logged'}): "${r.reason_given}"`);
lines.push('');
const why = patternSections(rows, { today, root: '.' });
lines.push(...why.lines);
lines.push(`## Patterns by targeting (CV, sector, visa, location, age, channel, platform, level; ${MIN_EVIDENCE}+ outcomes)`, '');
lines.push('Each is a question to look at, not a rule. A lesson goes into `profile/lessons.md` only when the person approves it; ranking-only lessons apply themselves under stricter rules (`auto-lessons.mjs`).', '');
if (!patterns.length) lines.push(`Not enough evidence yet. Patterns appear once a group has ${MIN_EVIDENCE} or more settled outcomes and differs clearly from the overall rate.`, '');
// The same applications seen through several dimensions are one pattern, not several: group them,
// so a single cause (for example every sponsored role was also fintech) is not counted as three lessons.
const merged = {};
for (const p of patterns) (merged[p.ids.slice().sort().join('|')] ||= []).push(p);
for (const group of Object.values(merged)) {
  const p = group[0];
  const what = group.map((g) => `${g.dim} = ${g.k}`).join(', ');
  const note = group.length > 1 ? ' These describe the same applications, so the cause could be any of them (or something else they share).' : '';
  lines.push(`- ${what}: ${p.progressed} of ${p.n} progressed (${Math.round(p.rate * 100)}%, overall ${Math.round(overall * 100)}%). Evidence: ${p.ids.join('; ')}.${note}`);
}
lines.push('', '## Every group, for reference', '', '| Dimension | Value | Settled | Any answer | Progressed |', '|---|---|---|---|---|');
for (const t of table) lines.push(`| ${t.dim} | ${t.k} | ${t.n} | ${t.replied} | ${t.progressed} |`);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`${due.length} follow-up(s) due, ${why.summary.postMortemsDue} post-mortem(s) due, ${reasons.length} reason(s) given, ${patterns.length + why.summary.patterns} pattern(s) with enough evidence, ${why.summary.hypotheses} hypothesis(es) to watch. -> ${OUT}`);
for (const { r, s } of due) console.log(`DUE  ${r.company} | ${r.role} | ${s.step}`);
