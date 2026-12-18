// Fixture tests for auto-lessons.mjs. The real outcomes.csv is never read.
//   node --test scripts/auto-lessons.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidates, step, rank, render, writeSection, weigh, track, AUTO, RANKABLE } from './auto-lessons.mjs';

const TODAY = new Date('2026-11-30T12:00:00Z');
let n = 0;
// Locked to a country, needs a visa, posting silent, rejected within a day.
const locked = (extra = {}) => ({ id: `locked-${++n}`, kind: 'job', company: `L${n}`, role: 'Product Designer', date_sent: '2026-11-01',
  location_type: 'hybrid', platform: 'greenhouse', sector: 'fintech', visa_needed: 'yes', country_locked: 'yes', posting_sponsorship: 'unstated',
  outcome: 'rejected', applied_at: '2026-11-01T10:00Z', replied_at: '2026-11-02T08:00Z', hours_to_reply: '22', ...extra });
const open = (extra = {}) => ({ id: `open-${++n}`, kind: 'job', company: `O${n}`, role: 'Senior Product Designer', date_sent: '2026-11-01',
  location_type: 'remote', platform: 'ashby', sector: 'ai', visa_needed: 'no', country_locked: 'no', outcome: 'interview', ...extra });
const times = (k, f) => Array.from({ length: k }, () => f());

test('below the bar nothing is adopted', () => {
  const rows = [...times(4, locked), ...times(3, open)];
  assert.equal(candidates(rows, TODAY).length, 0);
  assert.deepEqual(step({ lessons: [] }, rows, TODAY).changes, []);
});

test('needs others to compare against: a value every application shares is not a lesson', () => {
  assert.equal(candidates(times(8, locked), TODAY).length, 0);
});

test('adopts one lesson, ranks lower, and only one a week', () => {
  const rows = [...times(5, locked), ...times(3, open)];
  const c = candidates(rows, TODAY);
  assert.ok(c.length > 1, 'several readings describe the same applications');
  assert.ok(c.every((x) => RANKABLE.some(([d]) => d === x.dim)));
  const first = step({ lessons: [] }, rows, TODAY);
  const active = first.state.lessons.filter((l) => l.state === 'active');
  assert.equal(active.length, 1);
  assert.ok(active[0].delta < 0 && active[0].delta >= -AUTO.maxDelta, `ranks lower, within the cap: ${active[0].delta}`);
  assert.equal(step(first.state, rows, new Date('2026-12-03T12:00:00Z')).changes.length, 0, 'cool-down');
  // A week later the twins (same applications under another reading) are still not adopted.
  const later = step(first.state, rows, new Date('2026-12-08T12:00:00Z'));
  assert.equal(later.state.lessons.filter((l) => l.state === 'active').length, 1);
});

test('patterns in what was answered never become automatic lessons', () => {
  // Same postings; only the answers differ. Nothing rankable separates them.
  const rows = [...times(5, () => locked({ sponsorship_answer: 'yes', title_used: 'Design Engineer' })),
    ...times(3, () => locked({ outcome: 'interview', sponsorship_answer: 'no', title_used: 'Senior Product Designer' }))];
  for (const c of candidates(rows, TODAY)) assert.ok(!/answer|title|employer|countries|cover/.test(c.dim), c.dim);
});

test('rank: matching postings move at most maxDelta; 1 in 5 are controls; others untouched', () => {
  const rows = [...times(5, locked), ...times(3, open)];
  const { state } = step({ lessons: [] }, rows, TODAY);
  const lesson = state.lessons[0];
  // Three active lessons that all match still move the score at most maxDelta.
  const many = { lessons: [lesson, { ...lesson, id: 'b' }, { ...lesson, id: 'c' }] };
  let controls = 0;
  for (let i = 0; i < 500; i++) {
    const p = { ...locked(), url: `https://jobs.example/${i}` };
    const one = rank(state, p);
    assert.ok(one.delta === lesson.delta || one.control.length === 1);
    if (one.control.length) controls++;
    assert.ok(Math.abs(rank(many, p).delta) <= AUTO.maxDelta);
  }
  assert.ok(controls > 60 && controls < 140, `about 1 in ${AUTO.control}: ${controls}/500`);
  assert.deepEqual(rank(state, { ...open(), url: 'x' }), { delta: 0, applied: [], control: [] });
  // Same posting, same answer every time.
  const p = { ...locked(), url: 'https://jobs.example/stable' };
  assert.deepEqual(rank(state, p), rank(state, p));
});

test('the weight follows the data: small on thin evidence, larger with more, and it turns around', () => {
  const thin = weigh([...times(5, locked), ...times(3, open)], TODAY, 'platform', 'greenhouse').delta;
  const more = weigh([...times(20, locked), ...times(20, open)], TODAY, 'platform', 'greenhouse').delta;
  assert.ok(thin < 0 && more < 0, `both lower: ${thin}, ${more}`);
  assert.ok(Math.abs(more) > Math.abs(thin), `more evidence weighs more: ${thin} -> ${more}`);
  assert.ok(Math.abs(more) <= AUTO.maxDelta);
  // Adopted on the thin evidence, then Greenhouse postings start reaching interviews: the weight falls, then flips.
  const rows = [...times(5, locked), ...times(3, open)];
  const { state } = step({ lessons: [] }, rows, TODAY);
  const id = state.lessons[0].id;
  const greenhouseWins = (k) => times(k, () => open({ platform: 'greenhouse', country_locked: 'yes', location_type: 'hybrid', sector: 'fintech', visa_needed: 'yes', posting_sponsorship: 'unstated' }));
  const later = step(state, [...rows, ...greenhouseWins(12)], new Date('2026-12-30T12:00:00Z'));
  const l = later.state.lessons.find((x) => x.id === id);
  assert.equal(l.state, 'active', 'never retired for doing well: it is weighed again');
  assert.ok(l.delta > state.lessons[0].delta, `rose: ${state.lessons[0].delta} -> ${l.delta}`);
  assert.ok(later.changes.some((c) => c.startsWith(id)), 'the change is reported');
  assert.equal(l.history.length, 2);
});

test('a lesson the person approves is tracked with the same moving weight, outside the caps', () => {
  const rows = [...times(3, locked), ...times(3, open)];
  const s1 = track({ lessons: [] }, rows, TODAY, 'country lock', 'yes', 'the person: dynamic');
  const l = s1.lessons[0];
  assert.equal(l.id, 'country-lock--yes');
  assert.ok(l.approved && l.delta < 0 && l.delta > -AUTO.maxDelta, `thin evidence, small weight: ${l.delta}`);
  // It does not use up the weekly slot for automatic lessons.
  const s2 = step(s1, [...rows, ...times(2, locked)], TODAY);
  assert.ok(s2.state.lessons.some((x) => !x.approved && x.state === 'active'));
  assert.throws(() => track({ lessons: [] }, rows, TODAY, 'answered title', 'x'), /Unknown reading/);
});

test('a zero weight moves nothing', () => {
  const state = { lessons: [{ id: 'z', dim: 'platform', value: 'greenhouse', delta: 0, state: 'active' }] };
  assert.deepEqual(rank(state, { ...locked(), url: 'u' }), { delta: 0, applied: [], control: [] });
});

test('a vetoed lesson is never adopted again', () => {
  const rows = [...times(5, locked), ...times(3, open)];
  const { state } = step({ lessons: [] }, rows, TODAY);
  const vetoed = { lessons: state.lessons.map((l) => ({ ...l, state: 'vetoed', since: '2026-01-01' })) };
  const again = step(vetoed, [...rows, ...times(10, locked)], new Date('2027-01-30T12:00:00Z'));
  assert.ok(!again.state.lessons.some((l) => l.id === state.lessons[0].id && l.state === 'active'));
});

test('lessons.md section is replaced in place, keeping the person\'s own text', () => {
  const md = '# Lessons\n\n## Approved\n\nMine.\n\n## Retired\n\nNone yet.\n';
  const once = writeSection(md, render({ lessons: [] }));
  const twice = writeSection(once, render({ lessons: [] }));
  assert.equal(once, twice);
  assert.ok(once.includes('Mine.') && once.indexOf('Applied automatically') < once.indexOf('## Retired'));
  assert.match(once, /Never changed this way: facts/);
});
