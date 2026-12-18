// Fixture tests for the outcome log, the patterns engine, review.mjs and intake.mjs.
//   node --test scripts/patterns.test.mjs
// Every test works on fake rows in a temp folder; the real outcomes.csv is never read or written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseCsv, updateRow, csvField } from './outcomes-csv.mjs';
import { buildGroups, classify, patternSections, doDifferently, countriesScope, titleMatch, visaFit, MIN_EVIDENCE } from './patterns.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TODAY = new Date('2026-11-20T12:00:00Z');
const COLS = ['id', 'kind', 'company', 'role', 'date_sent', 'channel', 'platform', 'contact', 'location_type', 'visa_needed', 'outcome',
  'outcome_date', 'reason_given', 'followups', 'notes', 'applied_at', 'replied_at', 'hours_to_reply', 'reply_kind', 'reply_route',
  'title_used', 'employer_answer', 'cover_letter', 'countries_answered', 'posting_countries', 'country_locked',
  'sponsorship_answer', 'posting_sponsorship', 'posting_relocation', 'work_mode_answer', 'years_asked', 'post_mortem'];

// A locked role that needs a visa, posting silent, rejected fast.
const locked = (i, extra = {}) => ({ id: `locked-${i}`, kind: 'job', company: `Locked${i}`, role: 'Product Designer', date_sent: '2026-11-01',
  channel: 'form', platform: 'greenhouse', location_type: 'hybrid', visa_needed: 'yes', outcome: 'rejected', outcome_date: '2026-11-02',
  applied_at: '2026-11-01T10:00Z', replied_at: '2026-11-02T10:00Z', hours_to_reply: '24', reply_kind: 'template', reply_route: 'none',
  title_used: 'Senior Product Designer', cover_letter: 'yes', posting_countries: 'United States', country_locked: 'yes',
  posting_sponsorship: 'unstated', posting_relocation: 'unstated', ...extra });
const open = (i, extra = {}) => ({ id: `remote-${i}`, kind: 'job', company: `Remote${i}`, role: 'Senior Product Designer', date_sent: '2026-11-01',
  channel: 'form', platform: 'ashby', location_type: 'remote', visa_needed: 'no', outcome: 'interview', outcome_date: '2026-11-08',
  applied_at: '2026-11-01T10:00Z', replied_at: '2026-11-08T10:00Z', reply_kind: 'personal', reply_route: 'email',
  title_used: 'Senior Product Designer', cover_letter: 'yes', country_locked: 'no', ...extra });

const csv = (rows) => [COLS.join(','), ...rows.map((r) => COLS.map((c) => csvField(r[c] ?? '')).join(','))].join('\r\n') + '\r\n';
function workspace(rows, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'outcomes-test-'));
  mkdirSync(join(dir, 'profile'));
  writeFileSync(join(dir, 'profile/outcomes.csv'), csv(rows));
  for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); }
  return dir;
}

test('a pattern needs MIN_EVIDENCE settled outcomes; below it is only a hypothesis', () => {
  assert.equal(MIN_EVIDENCE, 3);
  const two = classify(buildGroups([locked(1), locked(2), open(1), open(2), open(3)], TODAY));
  assert.ok(!two.patterns.some((p) => p.dim === 'visa fit' && p.value === 'locked, needs a visa, posting silent'), 'two outcomes must not make a pattern');
  assert.ok(two.patterns.some((p) => p.dim === 'visa fit' && p.value === 'not locked' && p.n === 3), 'the three on the other side do');
  const h = two.hypotheses.find((x) => x.dim === 'visa fit');
  assert.ok(h && h.n === 2 && h.value === 'locked, needs a visa, posting silent');

  const three = classify(buildGroups([locked(1), locked(2), locked(3), open(1), open(2), open(3)], TODAY));
  const p = three.patterns.find((x) => x.dim === 'visa fit' && x.value === 'locked, needs a visa, posting silent');
  assert.ok(p, 'three outcomes that differ from the rest make a pattern');
  assert.equal(p.kind, 'differs');
  assert.equal(p.fastRejected, 3);
  assert.ok(!three.hypotheses.some((x) => x.dim === 'visa fit' && x.value === p.value), 'not also a hypothesis');
});

test('no pattern claimed when the group matches the overall rate; no contrast is said plainly', () => {
  // Every settled row is locked and rejected: nothing to compare with.
  const { patterns } = classify(buildGroups([locked(1), locked(2), locked(3)], TODAY));
  const p = patterns.find((x) => x.dim === 'visa fit');
  assert.equal(p.kind, 'no contrast');
  const { lines } = patternSections([locked(1), locked(2), locked(3)], { today: TODAY, root: tmpdir() });
  assert.match(lines.join('\n'), /cause cannot be separated yet/);
});

test('harmless traits of a rejection are not hypotheses; risk signals are', () => {
  const r = locked(1, { title_used: '~Design Engineer', cover_letter: 'no', work_mode_answer: 'office',
    countries_answered: 'Australia; United States; Germany; Japan; Canada', posting_countries: 'US; Canada' });
  const { hypotheses } = classify(buildGroups([r, open(1)], TODAY));
  const dims = hypotheses.map((h) => h.dim);
  for (const d of ['visa fit', 'countries ticked', 'title vs role', 'cover letter']) assert.ok(dims.includes(d), d);
  assert.ok(!dims.includes('work mode vs posting'), 'a matching work mode is not a suspect');
  assert.ok(hypotheses.find((h) => h.dim === 'title vs role').inferred, '~ values are flagged as rebuilt');
});

test('hypotheses are labelled, say what confirms them, and name the open applications that test them', () => {
  const pending = locked(9, { outcome: 'received', outcome_date: '', date_sent: '2026-11-15', replied_at: '', hours_to_reply: '' });
  const { lines } = patternSections([locked(1), open(1), pending], { today: TODAY, root: tmpdir() });
  const md = lines.join('\n');
  assert.match(md, /## Suspected, not yet patterns \(fewer than 3 outcomes\)/);
  assert.match(md, /\*\*Hypothesis:\*\* applications with visa fit = locked, needs a visa, posting silent get rejected within 48 h/);
  assert.match(md, /Confirmed by 2 more settled outcomes/);
  assert.match(md, /Open applications that will test it: Locked9 \(Product Designer\)/);
  assert.doesNotMatch(md.split('## Suspected')[0], /Hypothesis/, 'no hypothesis appears in the patterns section');
});

test('derived dimensions', () => {
  assert.equal(countriesScope({ countries_answered: 'United States; Canada', posting_countries: 'US; Canada' }), "posting's countries only");
  assert.equal(countriesScope({ countries_answered: 'US; Australia', posting_countries: 'US' }), "posting's + up to 2 others");
  assert.equal(countriesScope({ countries_answered: 'Germany; UK', posting_countries: 'Europe' }), "posting's countries only");
  assert.equal(titleMatch({ title_used: 'Senior Product Designer', role: 'Product Designer, Garden' }), 'same job as the role');
  assert.equal(titleMatch({ title_used: '~Design Engineer', role: 'Product Designer, Garden' }), 'different job from the role');
  assert.equal(visaFit({ country_locked: 'yes', posting_relocation: 'yes', visa_needed: 'yes' }), 'locked, sponsorship or relocation stated');
  assert.equal(visaFit({ country_locked: '', visa_needed: 'yes' }), '', 'unknown stays unknown');
});

test('post-mortems: due when missing, and the "differently" line is quoted', () => {
  const pm = '# X\n\n## What happened\n\nstuff\n\n## What we\'d do differently\n\nTick only the role\'s countries and attach a letter.\n';
  assert.equal(doDifferently(pm), "Tick only the role's countries and attach a letter.");
  assert.equal(doDifferently('## What to change\n\n1. **Countries first.** blah\n2. **Title field:** x\n'), 'Countries first; Title field.');
  const dir = workspace([], { 'applications/locked-1/rejection-analysis.md': pm });
  const { lines, summary } = patternSections([locked(1), locked(2)], { today: TODAY, root: dir });
  const md = lines.join('\n');
  assert.equal(summary.postMortemsDue, 1);
  assert.match(md, /\*\*Locked2 \(Product Designer\)\*\*, rejected 2026-11-02: write `applications\/locked-2\/rejection-analysis.md`/);
  assert.match(md, /\*\*Locked1 \(Product Designer\)\*\*: Tick only the role's countries/);
  assert.match(md, /- \*\*under 48 h\*\* \(2\).*screen on structured fields/);
});

test('review.mjs renders the new sections end to end on a fixture workspace', () => {
  const dir = workspace([locked(1), locked(2), locked(3), open(1), open(2), open(3)]);
  const out = execFileSync('node', [join(HERE, 'review.mjs'), '--today', '2026-11-20', '--out', 'review.md'], { cwd: dir, encoding: 'utf8' });
  assert.match(out, /3 post-mortem\(s\) due/);
  const md = readFileSync(join(dir, 'review.md'), 'utf8');
  for (const h of ['## Post-mortems due', '## How fast the answers came', '## Patterns in what was sent (3+ settled outcomes)',
    '## Suspected, not yet patterns', '## What we would do differently', '## Every group on the new fields'])
    assert.ok(md.includes(h), h);
  assert.match(md, /visa fit = locked, needs a visa, posting silent.*0 of 3 progressed.*3 rejected within 48 h/);
});

test('updateRow touches one record only, keeps CRLF, refuses unknown columns', () => {
  const text = csv([locked(1, { notes: 'has, a comma and "quotes"' }), locked(2)]);
  const next = updateRow(text, 'locked-2', { outcome: 'interview', notes: 'a, b' });
  const [a, b] = [text.split('\r\n'), next.split('\r\n')];
  assert.equal(a.length, b.length);
  assert.equal(b[1], a[1], 'other rows byte-identical');
  assert.equal(parseCsv(next)[1].notes, 'a, b');
  assert.equal(parseCsv(next)[0].notes, 'has, a comma and "quotes"');
  assert.throws(() => updateRow(text, 'locked-2', { outcom: 'x' }), /No such column/);
  assert.throws(() => updateRow(text, 'nope', { outcome: 'x' }), /No row/);
});

test('intake.mjs logs a rejection on a temp copy: hours, kind, route, post-mortem', () => {
  const pending = locked(1, { outcome: 'received', outcome_date: '2026-11-01', replied_at: '', hours_to_reply: '', reply_kind: '', reply_route: '', notes: 'Applied.' });
  const tpl = '# [Company], [Role]: why\n\nWritten [date].\n\n| When | What |\n|---|---|\n| | Applied (channel) |\n| | Rejection: sender, template or personal, hours since applying |\n';
  const dir = workspace([pending, open(1)], { 'templates/rejection-analysis.md': tpl });
  const before = readFileSync(join(dir, 'profile/outcomes.csv'), 'utf8');
  execFileSync('node', [join(HERE, 'intake.mjs'), 'locked-1', '--rejected', '2026-11-02T15:30Z', '--from', 'no-reply@talent.example.com', '--template'], { cwd: dir, encoding: 'utf8' });
  const after = readFileSync(join(dir, 'profile/outcomes.csv'), 'utf8');
  assert.equal((after.match(/\r\n/g) || []).length, (before.match(/\r\n/g) || []).length, 'CRLF kept');
  assert.equal(after.split('\r\n')[2], before.split('\r\n')[2], 'the other row is untouched');
  const r = parseCsv(after).find((x) => x.id === 'locked-1');
  assert.equal(r.outcome, 'rejected');
  assert.equal(r.outcome_date, '2026-11-02');
  assert.equal(r.hours_to_reply, '29.5');
  assert.equal(r.reply_kind, 'template');
  assert.equal(r.reply_route, 'none');
  assert.equal(r.post_mortem, 'applications/locked-1/rejection-analysis.md');
  assert.match(r.notes, /^Applied\. 2026-11-02: rejected/);
  const pm = readFileSync(join(dir, r.post_mortem), 'utf8');
  assert.match(pm, /# Locked1, Product Designer: why/);
  assert.match(pm, /\| 2026-11-02T15:30Z \| Rejection from no-reply@talent\.example\.com, template, 29\.5 h since applying \|/);
  // Bad input writes nothing.
  assert.throws(() => execFileSync('node', [join(HERE, 'intake.mjs'), 'locked-1', '--rejected', '2026-11-02'], { cwd: dir, stdio: 'pipe' }));
  assert.equal(readFileSync(join(dir, 'profile/outcomes.csv'), 'utf8'), after);
  assert.ok(existsSync(join(dir, r.post_mortem)));
});
