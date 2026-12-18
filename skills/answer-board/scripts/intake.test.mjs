import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let n = 0; const ok = (c, x) => { if (!c) { console.log('FAIL', x); process.exit(1); } n++; };
const tmp = mkdtempSync(path.join(tmpdir(), 'intake-test-')), ws = path.join(tmp, 'ws'), dir = path.join(tmp, 'board');
for (const d of [dir, path.join(ws, 'profile'), path.join(ws, 'applications', '_search')]) mkdirSync(d, { recursive: true });
const cols = ['id', 'kind', 'company', 'role', 'date_sent', 'applied_at', 'outcome', 'outcome_date', 'replied_at', 'reply_kind', 'stage_reached', 'notes'];
const rows = [
  ['northwind', 'applied', '', '', '', ''],
  ['contoso', 'closed', '2026-12-10', '', '', ''],
  ['fabrikam', 'expired', '2026-12-10', '', '', ''],
  ['relecloud', 'undeliverable', '2026-11-12', '', '', ''],
  ['tailspin', 'closed', '2026-12-10', '2026-11-22T10:00Z', 'personal', 'assessment'],   // it answered with a test, then ran out of time
  ['adatum', 'rejected', '2026-11-20', '2026-11-20T10:00Z', 'template', ''],
  ['litware', 'withdrawn', '2026-11-20', '', '', ''],
  ['proseware', 'assessment', '2026-11-21', '2026-11-21T10:00Z', '', 'assessment'],
];
writeFileSync(path.join(ws, 'profile', 'outcomes.csv'), [cols.join(','), ...rows.map(([id, o, d, r, k, s]) => [id, 'job', id, 'Senior Product Designer', '2026-11-01', '2026-11-01T10:00Z', o, d, r, k, s, ''].join(','))].join('\n') + '\n');
writeFileSync(path.join(ws, 'applications', '_search', 'x-queue.json'), JSON.stringify({ roles: [{ company: 'Northwind', title: 'Designer', status: 'held', posting_url: 'https://northwind.example/1', posted_at: '2026-12-01', seen_at: '2026-12-02T10:00' }] }));
writeFileSync(path.join(dir, 'questions.json'), JSON.stringify({ questions: [{ id: 'q', text: 'Q?', roles: [{ company: 'Northwind', title: 'Designer', url: 'https://northwind.example/1' }] }] }));
mkdirSync(path.join(tmp, 'inbox'));
writeFileSync(path.join(tmp, 'inbox', '2026-11-22.md'), '## Update\n\n- From: Ada Lane <ada@tailspin.example>\n- Date: 2026-11-22 10:00 UTC\n- Read by Claude: assessment: "We would love to invite you to a short design test."\n');
writeFileSync(path.join(tmp, 'inbox', '2026-11-20.md'), '## Update\n\n- From: Adatum <jobs@adatum.example>\n- Date: 2026-11-20 10:00 UTC\n- Read by Claude: held: rejection: "We have decided to move forward with others."; sender unsure\n');
writeFileSync(path.join(tmp, 'inbox', '2026-11-21.md'), '## Update\n\n- From: Proseware <jobs@proseware.example>\n- Date: 2026-11-21 10:00 UTC\n- They ask him to: answer a few questions in a chat\n- Read by Claude: assessment: "Please answer a few questions in this chat."\n');
writeFileSync(path.join(dir, 'answers.json'), '{}');
writeFileSync(path.join(dir, 'postings.json'), JSON.stringify({ 'https://northwind.example/1 designer': { at: '2026-12-13T09:00:00.000Z', state: 'open', why: 'Ashby shows this job' } }));
execFileSync('node', [path.join(path.dirname(fileURLToPath(import.meta.url)), 'intake.mjs'), '--workspace', ws, '--dir', dir, '--sync'], { stdio: 'pipe' });
const by = Object.fromEntries(JSON.parse(readFileSync(path.join(dir, 'status.json'), 'utf8')).applications.map((a) => [a.id, a]));
const held = Object.values(JSON.parse(readFileSync(path.join(dir, 'status.json'), 'utf8')).roles)[0];
ok(held.kind === 'held' && held.posted === '2026-12-01' && held.seen === '2026-12-02T10:00', 'a card gets the day its role was posted and the day it was found');
ok(held.checked?.state === 'open' && held.checked.at === '2026-12-13T09:00:00.000Z', 'and the day a run last saw it open');
const last = (id) => { const e = by[id].events.at(-1); return `${String(e.at).slice(0, 10)} ${e.text}`; };
const states = Object.fromEntries(Object.entries(by).map(([k, a]) => [k, a.state]));
ok(states.northwind === 'waiting' && states.adatum === 'rejected' && states.litware === 'withdrawn' && states.proseware === 'next', 'the other states stay as they were');
ok(['contoso', 'fabrikam', 'relecloud', 'tailspin'].every((id) => states[id] === 'closed'), 'closed, expired and undeliverable are not waiting');
ok(last('contoso') === '2026-12-10 Closed without an answer', 'nobody answered');
ok(last('tailspin') === '2026-12-10 Closed', 'they did answer: dated the day it closed, and never "without an answer"');
const ends = by.tailspin.events.slice(-2);
ok(ends[0].kind === 'next' && ends[0].at.startsWith('2026-11-22') && ends[0].text === 'Next step: assessment' && ends[0].quote.startsWith('We would love') && ends[0].from === 'Ada Lane', 'their answer keeps its own line, day and words');
ok(by.proseware.events.at(-1).text === 'Next step: answer a few questions in a chat', 'a step says what they ask, not only its kind');
ok(ends[1].quote === '' && ends[1].from === '' && by.contoso.events.filter((e) => e.kind === 'next').length === 0, 'and closing it says nothing in their name');
ok(by.adatum.events.at(-1).quote.startsWith('We have decided'), 'a no a run had held is quoted once it is logged');
ok(last('adatum') === '2026-11-20 Rejected' && last('litware') === '2026-11-20 Withdrawn' && last('proseware').startsWith('2026-11-21 Next step'), 'the other endings read as before');

const X = 'https://acme.example/careers/job', role = (n) => ({ company: 'Acme', title: `Job ${n}`, url: `${X}?jobId=${n}` }), put = (f, v) => writeFileSync(f, JSON.stringify(v)), get = (f) => JSON.parse(readFileSync(f, 'utf8'));
const qp = path.join(ws, 'applications', '_search', 'x-queue.json'), entry = (n, status) => ({ company: 'Acme', title: `Job ${n}`, posting_url: `${X}?jobId=${n}`, status });
const run = (...a) => execFileSync('node', [path.join(path.dirname(fileURLToPath(import.meta.url)), 'intake.mjs'), '--workspace', ws, '--dir', dir, ...a], { encoding: 'utf8' }), status = () => get(qp).roles.filter(Boolean).map((e) => e.status.split(' ')[0]);
const CLOSED = 'expired: the job is closed, 2026-12-13 (its page is gone (404))', card = (id, ...n) => ({ id, text: `${id}?`, type: 'single', options: ['I applied myself', 'Skip it'], blocker: 'captcha', roles: n.map(role) });
put(qp, { roles: [null, entry(1, CLOSED), entry(2, 'held: a question'), entry(3, 'expired: left the 28-day window'), entry(4, 'expired: posting closed (404; checked 13 Dec 2026)'), entry(5, 'held: a first look'), entry(5, 'applied 2026-12-01')] });
put(path.join(dir, 'questions.json'), { questions: [card('a', 1), card('b', 2), card('c', 3), card('d', 4), card('e', 5), card('f', 6)] }); put(path.join(dir, 'answers.json'), {});
put(path.join(dir, 'postings.json'), { [`${X}?jobid=6 job 6`]: { at: '2026-12-13T09:00:00.000Z', state: 'closed', why: 'gone' } });
run('--sync'); const R = get(path.join(dir, 'status.json')).roles, at = (n) => R[`${X}?jobid=${n} job ${n}`];
ok([1, 2, 3, 4, 5, 6].map((n) => `${at(n).kind}${at(n).gone ? '!' : ''}`).join() === 'expired!,held,expired,expired!,applied,expired!', 'each job has its own state; too old to apply to is not closed; applied once is applied');
const did = (value) => ({ value, updated: '2026-12-13T10:00:00.000Z', status: 'new' });
put(path.join(dir, 'questions.json'), { questions: [card('a', 1), card('b', 2), card('b2', 2), card('d', 4)] }); put(path.join(dir, 'answers.json'), { a: did('I applied myself'), b: did('I applied myself'), d: did('Skip it') });
run('--write'); ok(status().join() === 'applied:,applied:,expired:,expired:,held:,applied', 'he applied: recorded although the job has closed, and although another card of it is open');
ok(get(path.join(dir, 'answers.json')).a.status === 'used' && get(path.join(dir, 'answers.json')).d.status === 'new' && get(qp).roles[4].status === entry(4, 'expired: posting closed (404; checked 13 Dec 2026)').status, 'any other answer leaves a closed job closed');
put(path.join(dir, 'applied.json'), { [`${X}?jobid=4`]: { company: 'Acme', title: 'Job 4', url: `${X}?jobId=4`, at: '2026-12-13T10:00:00.000Z' }, [X]: { company: 'Acme', title: 'Job 3', url: `${X}?jobId=3`, at: '2026-12-13T10:00:00.000Z' } });
run('--write'); ok(status().join() === 'applied:,applied:,applied:,applied:,held:,applied', 'a tick finds its own job, under an older key too');
const FEED = 'https://uni.example/rss/click.aspx', C = 'https://small.example/careers', e2 = (title, posting_url, status) => ({ company: 'Small', title, posting_url, status }), r2 = (title, url) => ({ company: 'Small', title, url }), ask = (id, ...roles) => ({ ...card(id), roles });
const start = (roles, questions, answers = {}, ticks = {}) => { for (const [f, v] of [['questions.json', { questions }], ['answers.json', answers], ['applied.json', ticks]]) put(path.join(dir, f), v); put(qp, { roles }); return run('--write'); };
start([e2('Reader', `${FEED}?ref=SCI2`, 'held'), e2('Chair', `${FEED}?ref=MED1`, 'held')], [ask('a', r2('Chair', `${FEED}?ref=MED1`)), ask('b', r2('Reader', `${FEED}?ref=SCI2`))], {}, { [`${FEED}?ref=med1`]: { ...r2('Chair', `${FEED}?ref=MED1`), at: '2026-12-13T10:00:00.000Z' } });
ok(status().join() === 'held,applied:', 'a tick goes to the job numbered with ref');
const PD = r2('Product Designer', C), BD = r2('Brand Designer', C);
ok(/Release 1/.test(start([e2('Brand Designer', C, 'applied 2026-12-01'), e2('Product Designer', C, 'held')], [ask('a', PD), ask('b', BD)], { a: did('Skip it') })) && status().join() === 'applied,new', 'two titles at one address: the answer reaches its own role');
ok(Object.values(get(path.join(dir, 'status.json')).roles).map((r) => r.kind).sort().join() === 'applied,queued', 'and each has its own state');
start([e2('Brand Designer', C, 'held'), e2('Product Designer', C, 'held')], [ask('a', PD), ask('b', BD)], { a: did('I applied myself') }); ok(status().join() === 'held,applied:', 'applied to one of two at one address');
ok(/not in the queue: Small, Product Designer/.test(start([e2('Brand Designer', C, 'held'), e2('Studio Lead', C, 'held')], [ask('a', PD)], { a: did('Skip it') })) && status().join() === 'held,held', 'none has its title: none is touched, and it is said');
const four = (...s) => s.map((x, i) => entry(i + 1, x)), many = [card('a', 1, 2, 3, 4)], mine = 'skipped: the person on the answer board, 2026-12-01: too junior';
start(four(mine, 'held: a code', CLOSED, 'skipped: out of scope'), many, { a: did('I applied myself') }); ok(status().join() === 'skipped:,applied:,expired:,skipped:', 'several roles: only the held one is recorded');
start(four(CLOSED, CLOSED, CLOSED, CLOSED), many, { a: did('I applied myself') }); ok(status().every((x) => x === 'applied:'), 'all of them closed: all recorded');
start(four(mine), [card('a', 1)], { a: did('I applied myself') }); ok(status().join() === 'applied:', 'a card about one role means that role');
// One job written in two ways, on two cards: nothing is released while one of them is open (third review of #303).
const AD = 'https://ads.example/acme/jobs/product-designer', J77 = 'https://acme.example/jobs/77', roles = () => Object.values(get(path.join(dir, 'status.json')).roles), twoCards = (a, b) => [ask('a', a), ask('b', b)];
for (const [what, a, b, url] of [['two titles', r2('Product Designer (Remote)', AD), r2('Product Designer', AD), AD], ['a visit code in one address', r2('Product Designer', `${J77}?refId=a1b2`), r2('Product Designer', J77), J77], ['both', r2('Product Designer (Remote)', `${AD}?refId=a1b2`), r2('Product Designer', AD), AD]]) {
  const held = () => [e2('Product Designer', url, 'held: a question')];
  ok(/Release 0, skip 0, still waiting 1/.test(start(held(), twoCards(a, b), { a: did('Skip it') })) && status().join() === 'held:', `${what}: it waits for the second card`);
  ok(new Set(roles().map((r) => r.job)).size === 1 && roles().every((r) => r.kind === 'held'), `${what}: the board counts one role`);
  ok(/Release 1/.test(start(held(), twoCards(a, b), { a: did('Skip it'), b: did('Skip it') })) && status().join() === 'new', `${what}: both answered, released once`);
  ok(/Release 1/.test(start(held(), [ask('a', a)], { a: did('Skip it') })) && status().join() === 'new', `${what}: the other way of writing it reaches its role`);
  start([e2('Product Designer', url, 'applied 2026-12-01')], twoCards(a, b)); ok(roles().every((r) => r.kind === 'applied'), `${what}: applied to on both cards`);
}
// Two jobs at one address, although it has a number: each keeps its own state and its own answer.
const NEWS = 'https://news.example/item?id=44434576', pdn = r2('Product Designer', NEWS), bdn = r2('Brand Designer', NEWS);
start([e2('Product Designer', NEWS, 'held: a question'), e2('Brand Designer', NEWS, CLOSED)], twoCards(pdn, bdn)); ok(roles().map((r) => `${r.kind}${r.gone ? '!' : ''}`).sort().join() === 'expired!,held' && new Set(roles().map((r) => r.job)).size === 2, 'one closed, one still asked');
ok(/Release 2/.test(start([e2('Product Designer', NEWS, 'held: a question'), e2('Brand Designer', NEWS, 'held: a question')], twoCards(pdn, bdn), { a: did('Skip it'), b: did('Skip it') })) && status().join() === 'new,new', 'both answered, both released');
start([e2('Product Designer', NEWS, 'held: a code'), e2('Brand Designer', NEWS, 'held: a code')], twoCards(pdn, bdn), { b: did('I applied myself') }); ok(status().join() === 'held:,applied:', 'applied to one of the two');
const GR = r2('Product Designer, Growth', NEWS), both = (a = 'held: a code', b = 'held: a code') => [e2('Product Designer', NEWS, a), e2('Product Designer, Growth', NEWS, b)];
for (const list of [both(), both().reverse()]) {
  const of = () => Object.fromEntries(get(qp).roles.map((e) => [e.title, e.status.split(' ')[0]]));
  start(list.map((e) => ({ ...e })), twoCards(pdn, GR), { b: did('I applied myself') }); ok(of()['Product Designer, Growth'] === 'applied:' && of()['Product Designer'] === 'held:', 'I applied myself: the one he named');
  start(list.map((e) => ({ ...e })), twoCards(pdn, GR), {}, { x: { ...GR, at: '2026-12-13T10:00:00.000Z' } }); ok(of()['Product Designer, Growth'] === 'applied:' && of()['Product Designer'] === 'held:', 'a tick: the one he named');
}
ok(/not released: Small, Product Designer: an entry at the same address/.test(start(both('held: a question', 'applied 2026-12-01'), [ask('a', pdn)], { a: did('Skip it') })) && status().join() === 'held:,applied', 'the same job posted again and already sent: never released');
const R1 = 'https://ats.example/48213/job?ref=1001', R2 = 'https://ats.example/48213/job?ref=1002';
start([e2('Designer', R1, 'held'), e2('Designer', R2, 'held')], twoCards(r2('Designer', R1), r2('Designer', R2)), { b: did('I applied myself') }); ok(status().join() === 'held,applied:', 'one title, two numbers after ref: his word reaches its own');
// An open card whose title fits no entry holds back what stands at its address; the board counts them as one role.
for (const [what, url, list] of [['no number in the address', C, [e2('Product Designer', C, 'held: a question')]], ['a number, and two entries', NEWS, [e2('Product Designer', NEWS, 'held: a question'), e2('Brand Designer', NEWS, 'held: a question')]]]) {
  const cards = twoCards(r2('Product Designer', url), r2('Senior Service Designer', url)), copy = () => list.map((e) => ({ ...e }));
  ok(/Release 0/.test(start(copy(), cards, { a: did('Skip it') })) && get(qp).roles[0].status === 'held: a question', `${what}: it waits for the open card`);
  ok(new Set(roles().map((r) => r.with || r.job)).size === 1, `${what}: counted as one role`);
  ok(/Release 1/.test(start(copy(), cards, { a: did('Skip it'), b: did('Skip it') })) && get(qp).roles[0].status === 'new', `${what}: released when both are answered`);
}
const N77 = 'https://acme.example/jobs/77/product-designer';
for (const [what, queue, own, other] of [['no number', [e2('Product Designer', C, 'held: a question')], r2('Product Designer', C), r2('Senior Service Designer', C)],
  ['a visit code after a number that is not last', [e2('Product Designer', `${N77}?refId=a1`, 'held: a question')], r2('Product Designer', `${N77}?refId=a1`), r2('Product Designer', `${N77}?refId=c3`)],
  ['the plain page', [e2('Product Designer', 'https://acme.example/jobs?gh_jid=1', 'held: a question'), e2('Brand Designer', 'https://acme.example/jobs?gh_jid=2', 'held: a question')], r2('Product Designer', 'https://acme.example/jobs?gh_jid=1'), r2('Service Designer', 'https://acme.example/jobs')]]) {
  for (const [said, answer] of [['nothing', undefined], ['I applied myself', did('I applied myself')], ['I will', did('I will do it myself')], ['skipped', { skip: true, status: 'new', updated: '2026-12-13T10:00:00Z' }]]) {
    const out = start(queue.map((e) => ({ ...e })), twoCards(own, other), { a: did('Skip it'), ...(answer ? { b: answer } : {}) });
    ok(get(qp).roles[0].status !== 'new', `${what}, ${said}: not released (${out.split('\n')[0]})`);
  }
  start(queue.map((e) => ({ ...e })), twoCards(own, other), { a: did('Skip it'), b: did('Skip it') }); ok(get(qp).roles[0].status === 'new', `${what}: a plain answer frees it`);
  start(queue.map((e) => ({ ...e })), twoCards(own, other), { a: did('Skip it'), b: { ...did('I applied myself'), status: 'used' } }); ok(get(qp).roles[0].status === 'new', `${what}: dealt with by a run`);
}
start([e2('Product Designer', 'https://acme.example/jobs?gh_jid=1', 'held: a question')], twoCards(r2('Product Designer', 'https://acme.example/jobs?gh_jid=1'), r2('Service Designer', 'https://acme.example/jobs?gh_jid=9')), { a: did('Skip it') });
ok(get(qp).roles[0].status === 'new', 'another job number on the same page is another job');
// A card that names one job twice is a card about one role.
start([e2('Product Designer', AD, mine)], [ask('a', r2('Product Designer', AD), r2('Product Designer (Remote)', AD))], { a: did('I applied myself') }); ok(status().join() === 'applied:', 'one job named twice on a card');
rmSync(tmp, { recursive: true, force: true });
console.log(`intake: ${n} checks passed`);
