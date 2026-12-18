// What Inbox Watch read, put on the right application: node scripts/mail-verdicts.test.mjs
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import test from 'node:test'; import assert from 'node:assert/strict';
import { aboutWhich, fits, placed, stands } from './mail-verdicts.mjs';

const NOW = Date.parse('2026-12-14T03:00:00Z'), app = (id, company, role, sent = '2026-12-12', state = 'waiting') => ({ id, company, role, sent, state });
const v = (o) => ({ company: 'Orbit', kind: 'assessment', how: 'full', at: '2026-12-14T02:00:00Z', seen: '2026-12-14T02:01:00Z', messageId: '<1>', quote: 'q', ...o });
const put = (verdicts, applications, inbox = '') => placed({ verdicts: [].concat(verdicts), applications, inbox, now: NOW }).map((x) => [x.app || '', x.says || '']);

test('one email never lands on another company, or on another job there', () => {
  const old = app('orbit-founding', 'Orbit', 'Founding Designer', '2026-10-05'), ai = app('orbit-ai', 'ORBIT AI', 'Senior Product Designer');
  const mail = v({ role: 'Senior Product Designer (Six Months)' });
  assert.deepEqual(put(mail, [old, ai]), [['', '']]);
  assert.deepEqual(put({ ...mail, company: 'ORBIT AI' }, [old, ai]), [['orbit-ai', 'step']]);
  assert.deepEqual(put(v({}), [old, ai]), [['orbit-founding', 'step']]);
  const two = [app('a', 'Orbit', 'Product Designer'), app('b', 'Orbit', 'Senior Product Designer')];
  assert.deepEqual(put(v({}), two), [['', '']]);   // it does not say which: neither
  assert.deepEqual(put(v({ role: 'Senior Product Designer' }), two), [['b', 'step']]);
  assert.deepEqual(put(v({ subject: 'Senior Product Designer at Orbit: next steps' }), two), [['b', 'step']]);
  assert.deepEqual(put(v({ role: 'Product Designer' }), [two[1]]), [['b', 'step']]);   // the level left out
  assert.deepEqual(put(v({ role: 'Lead Product Designer' }), [two[1]]), [['', '']]);
  assert.deepEqual(put(v({ role: 'Product Designer' }), [two[1], app('c', 'Orbit', 'Product Designer, Growth')]), [['', '']]);
  assert.equal(aboutWhich(v({ at: '2026-12-01T00:00:00Z' }), [two[0]]), null);
});

test('only an answer changes an application', () => {
  const one = [app('a', 'Orbit', 'Designer')], says = (o) => put(v(o), one)[0][1];
  assert.deepEqual([says({}), says({ how: 'both' }), says({ how: 'rules' }), says({ how: 'disagree' })], ['step', 'step', 'mail', 'mail']);
  assert.deepEqual([says({ kind: 'unclear', how: 'disagree' }), says({ kind: 'unclear', how: 'full' })], ['mail', 'mail']);
  assert.deepEqual(['both', 'model', 'full', 'rules'].map((how) => says({ kind: 'rejection', how })), ['no', 'no', 'no', 'mail']);
  assert.deepEqual(put(v({ seen: '2026-12-13T20:00:00Z' }), one), [['', '']]);   // six hours
  assert.deepEqual(placed({ verdicts: { not: 'a list' }, applications: [], now: NOW }), []);
  assert.deepEqual(put([null, v({})], one), [['a', 'step']]);
});

test('an unclear email never hides an answer', () => {
  const one = [app('a', 'Orbit', 'Designer')], at = (h) => `2026-12-14T0${h}:00:00Z`, unclear = { kind: 'unclear', how: 'disagree' }, no = { kind: 'rejection', how: 'both' };
  assert.deepEqual(put([v({ ...unclear, at: at(2) }), v({ at: at(1) })], one), [['', ''], ['a', 'step']]);
  assert.deepEqual(put([v({ ...unclear, at: at(2) }), v({ ...no, at: at(1) })], one), [['', ''], ['a', 'no']]);
  for (const rows of [[v({ ...no, at: at(2) }), v({ at: at(1) })], [v({ at: at(1) }), v({ ...no, at: at(2) })]]) assert.deepEqual(put(rows, one).filter((x) => x[0]), [['a', 'no']]);   // the newest answer, in any order
  assert.deepEqual(put([v({ ...unclear, at: at(2) }), v({ ...unclear, at: at(1) })], one), [['a', 'mail'], ['', '']]);
});

test('an application that ended takes no new step, and no repeated no', () => {
  const ended = app('old', 'Orbit', 'Product Designer', '2026-11-01', 'rejected'), open = app('new', 'Orbit', 'Product Designer');
  assert.deepEqual(put(v({}), [ended, open]), [['new', 'step']]); assert.deepEqual(put(v({ role: 'Product Designer' }), [ended, open]), [['new', 'step']]);
  assert.deepEqual(put(v({ kind: 'rejection', how: 'both' }), [ended, open]), [['', '']]);
  assert.deepEqual(put(v({}), [null, open]), [['new', 'step']]);
});

test('once a run has read the email, its reading wins', () => {
  assert.ok(stands(v({}), undefined) && ['next step (screening chat): "x"', 'invitation: "x"', 'follow-up questions: "x"', 'reminder: "x"', 'action needed: "x"'].every((r) => stands(v({}), r)) && stands(v({ kind: 'rejection' }), 'rejection: "x"'));
  assert.ok(!stands(v({}), 'received: "We have received it"') && !stands(v({ kind: 'rejection' }), 'other: "x"') && !stands(v({ kind: 'unclear' }), 'received: "x"'));
  const inbox = mkdtempSync(path.join(os.tmpdir(), 'mv-')), one = [app('a', 'Orbit', 'Designer')];
  const log = (read) => writeFileSync(path.join(inbox, '2026-12-14.md'), `\n## UNCLEAR: Thanks\n\n- From: Orbit <a@b.example>\n- Message-ID: <1>\n- Read by Claude: ${read}\n- Status: new\n\n> text\n`);
  try {
    log('not yet (read the full text and quote the sentence before acting)'); assert.deepEqual(put(v({}), one, inbox), [['a', 'step']]);
    log('received: "We have received your application" (a receipt, no step asked)'); assert.deepEqual(put(v({}), one, inbox), [['', '']]);
    log('assessment: "Please complete the test by Friday."'); assert.deepEqual(put(v({}), one, inbox), [['a', 'step']]);
    // The email's own words name the job when the readers could not.
    const two = [app('a', 'Orbit', 'Product Designer'), app('b', 'Orbit', 'Brand Designer')]; mkdirSync(path.join(inbox, 'mail', '2026-12-14'), { recursive: true });
    writeFileSync(path.join(inbox, 'mail/2026-12-14/inbox-7.txt'), 'From: x\nSubject: y\n\nThank you for applying to Brand Designer.\n');
    assert.deepEqual(put(v({ full: 'mail/2026-12-14/inbox-7.txt' }), two, inbox), [['b', 'step']]);
    assert.deepEqual(put(v({ full: 'mail/../../../etc/hosts' }), two, inbox), [['', '']]);
  } finally { rmSync(inbox, { recursive: true, force: true }); }
});

test('titles', () => {
  assert.ok(fits('Sr. Product Designer', 'Senior Product Designer (Contract)') && fits('UX Designer', 'UX Designer, Payments') && fits('UX/UI Designer', 'UI/UX Designer') && fits('Designer, Product', 'Product Designer') && !fits('Founding Designer', 'Senior Product Designer') && !fits('', 'Designer') && !fits('Staff Product Designer', 'Senior Product Designer'));
});
