import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cardOver, closesOn, dayOf, plusDays, soonestDay } from './closing.mjs';
import { entriesFor, jobKey, roleKey } from './job-address.mjs';

test('a number of days is counted from the day it was saved', () => {
  assert.equal(closesOn({ daysLeft: 1 }, '2026-11-07T10:00:00Z'), '2026-11-08');
  assert.equal(closesOn({ daysLeft: 0 }, '2026-12-03T10:00:00Z'), '2026-12-03');
  assert.equal(closesOn({ daysLeft: 30 }, '2026-12-15T10:00:00Z'), '2027-01-14');
  assert.equal(closesOn({ daysLeft: 5, closes: '2026-12-20' }, '2026-11-07T10:00:00Z'), '2026-12-20');   // a saved date wins
  for (const [r, c] of [[{}, '2026-11-07T10:00:00Z'], [{ daysLeft: 5 }, undefined], [{ daysLeft: 5 }, 'soon'], [{ daysLeft: null }, '2026-11-07T10:00:00Z'], [{ closes: 'in May' }, '2026-11-07T10:00:00Z'], [undefined, '2026-11-07T10:00:00Z']]) assert.equal(closesOn(r, c), '');
  for (const at of [new Date(2026, 2, 28, 23, 30), new Date(2026, 9, 24, 0, 10)]) assert.equal((Date.parse(plusDays(at, 2)) - Date.parse(dayOf(at))) / 864e5, 2);   // over a change of the clocks
});

test('a card is sorted by what is still ahead', () => {
  const at = '2026-12-01T10:00:00Z', q = (...d) => ({ created: at, roles: d.map((daysLeft) => ({ daysLeft })) });
  assert.equal(soonestDay(q(3, 20, 14), '2026-12-13'), '2026-12-15');
  assert.equal(soonestDay(q(12), '2026-12-13'), '2026-12-13');   // today still counts
  assert.equal(soonestDay(q(3), '2026-12-13'), '9999');
  assert.equal(soonestDay({}, '2026-12-13'), '9999');
});

test('a new card saves the date with the number, and a later number moves it', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'closing-')), file = path.join(dir, 'questions.json');
  writeFileSync(file, JSON.stringify({ questions: [{ id: 'old', text: 'Old?', type: 'text', created: '2026-11-07T10:00:00Z', roles: [{ company: 'Acme', title: 'Designer', url: 'https://acme.example/1', daysLeft: 1 }] }] }));
  const add = (...a) => execFileSync(process.execPath, [new URL('./add-question.mjs', import.meta.url).pathname, '--dir', dir, ...a], { encoding: 'utf8', stdio: 'pipe' });
  const role = (id) => JSON.parse(readFileSync(file, 'utf8')).questions.find((q) => q.id === id).roles[0];
  const of = ['--help', 'A test.', '--advice', 'Say yes.', '--company', 'Acme', '--title', 'Designer', '--url', 'https://acme.example/1'];
  add('--id', 'new', '--text', 'New?', ...of, '--days-left', '7');
  assert.deepEqual([role('new').daysLeft, role('new').closes], [7, plusDays(new Date(), 7)]);
  add('--id', 'old', '--text', 'Old?', ...of, '--days-left', '4');
  assert.equal(role('old').closes, plusDays(new Date(), 4));
  add('--id', 'none', '--text', 'None?', ...of);
  add('--id', 'odd', '--text', 'Odd?', ...of, '--days-left', 'soon');
  add('--id', 'far', '--text', 'Far?', ...of, '--days-left', '1000000000');
  for (const id of ['none', 'odd', 'far']) assert.ok(!('daysLeft' in role(id)) && !('closes' in role(id)));
});

test('the board counts down by itself, from the later of the card and the day the role was found', () => {
  const page = readFileSync(new URL('../board/index.html', import.meta.url), 'utf8');
  const from = page.indexOf('const midnight = '), to = page.indexOf("const quick = (q) =>", from);
  assert.ok(from > 0 && to > from);
  const seen = {}, checked = {}, rule = (now) => new Function('roleStatus', 'okDay', 'rolesOf', 'Date', `${page.slice(from, to)}; return { daysLeft, soonest, UNDATED, PAST };`)(
    (r) => ({ seen: seen[r.url] || '', checked: checked[r.url] }), (d) => /^\d{4}-\d{2}-\d{2}/.test(d), (q) => q.roles || [], class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } });
  const at = new Date(2026, 11, 13, 0, 5).getTime(), P = rule(at), made = new Date(2026, 11, 3, 23, 50).toISOString(), card = (...roles) => ({ created: made, roles });
  for (const [r, want] of [[{ daysLeft: 0 }, -10], [{ daysLeft: 10 }, 0], [{ daysLeft: 12 }, 2], [{ daysLeft: 1, closes: '2026-12-20' }, 7], [{ closes: '2026-12-12' }, -1], [{}, null]]) assert.equal(P.daysLeft(r, card(r)), want, JSON.stringify(r));
  seen.late = '2026-12-11T09:00'; seen.early = '2026-11-20T09:00'; seen.odd = 'last week';
  assert.equal(P.daysLeft({ daysLeft: 5, url: 'late' }, card()), 3);
  assert.equal(P.daysLeft({ daysLeft: 12, url: 'early' }, card()), 2);
  assert.equal(P.daysLeft({ daysLeft: 12, url: 'odd' }, card()), 2);
  assert.deepEqual([P.daysLeft({ daysLeft: 5 }, { created: 'soon' }), P.daysLeft({ closes: '2026-13-45' }, card()), P.daysLeft({ closes: '2026-13-45', daysLeft: 12 }, card())], [5, null, 2], 'an unreadable date is no date');
  assert.equal(P.daysLeft({ daysLeft: 5 }, {}), 5);   // a card with no date (the demo) keeps its number
  assert.equal(P.soonest(card({ daysLeft: 1 }, { daysLeft: 30 }, { daysLeft: 14 })), 4);   // a role that is past hides none that is not
  assert.equal(P.soonest(card({ daysLeft: 1 }, { daysLeft: 2 })), P.PAST);
  for (const c of [card({ daysLeft: 1 }, {}), card({}), card()]) assert.equal(P.soonest(c), P.UNDATED);
  // A run looked at the posting and it is open: the day on the card was only a guess. Good for 7 days, and only then.
  checked.up = { state: 'open', at: new Date(2026, 11, 12).toISOString() }; checked.old = { state: 'open', at: new Date(2026, 11, 1).toISOString() };
  assert.equal(P.daysLeft({ daysLeft: 1, url: 'up' }, card()), null); assert.equal(P.daysLeft({ daysLeft: 1, url: 'old' }, card()), -9); assert.equal(P.daysLeft({ daysLeft: 12, url: 'up' }, card()), 2, 'a day still ahead stays');
  assert.equal(P.soonest(card({ daysLeft: 1, url: 'up' })), P.UNDATED);
});

test('the closing date printed is the saved one at any hour, and an open page is drawn again on a new day', () => {
  const page = readFileSync(new URL('../board/index.html', import.meta.url), 'utf8'), line = (s) => page.split('\n').find((l) => l.includes(s));
  const print = new Function('d', 'now', `const Date = class extends globalThis.Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }, dateS = (x) => x;
    ${line('const addDays = ')}\n${line('const localDay = ')}\n${line('const closeOn = ')}\nreturn closeOn;`);
  for (const [h, m] of [[0, 1], [0, 59], [12, 0], [17, 30], [23, 59]]) assert.equal(print(6, new Date(2026, 11, 13, h, m).getTime()), '2026-12-19', `${h}:${m}`);
  const at = page.indexOf('const newDay = '), rule = (drawnOn, now, rec) => new Function('drawnOn', 'midnight', 'Date', 'ivRec', 'vRec', `${page.slice(at, page.indexOf('\n', at))} return newDay();`)(drawnOn, (d) => new Date(d).setHours(0, 0, 0, 0), { now: () => now }, rec, null);
  const eve = new Date(2026, 11, 13).getTime(), next = new Date(2026, 11, 14, 0, 2).getTime();
  assert.deepEqual([rule(0, next), rule(eve, eve + 8e7), rule(eve, next), rule(eve, next, {})], [false, false, true, false]);
  assert.equal(page.slice(page.indexOf('async function load('), page.indexOf('async function load(') + 3000).split('newDay()').length - 1, 2, 'with and without new data');
});

test('a card whose jobs have all closed asks nothing, and nothing else is hidden', () => {
  const page = readFileSync(new URL('../board/index.html', import.meta.url), 'utf8'), from = page.indexOf('function hasAnswer(q)'), to = page.indexOf('// Days until a role closes', from);
  assert.ok(from > 0 && to > from);
  const kinds = { a: 'expired', b: 'expired', c: 'held', old: 'expired' }, ticked = new Set(), drafts = new Map(), state = { answers: {} };
  const P = new Function('ownStatus', 'tickOf', 'isDecision', 'rolesOf', 'hasValue', 'drafts', 'state', `${page.slice(from, to)}; return { answered, allOver, hasAnswer };`)(
    (r) => kinds[r.url] && { kind: kinds[r.url], gone: r.url !== 'old' && kinds[r.url] === 'expired' }, (r) => ticked.has(r.url), (q) => q.kind === 'decision' || !(q.roles || []).length, (q) => q.roles || [], (v) => v !== '' && v != null, drafts, state);
  const card = (...urls) => ({ id: 'x', roles: urls.map((url) => ({ url })) });
  for (const [q, want] of [[card('a'), true], [card('a', 'b'), true], [card('a', 'c'), false], [card('a', 'unknown'), false], [card('old'), false], [card(), false], [{ ...card('a'), kind: 'decision' }, false]]) assert.equal(P.answered(q), want, JSON.stringify(q));
  ticked.add('a'); assert.equal(P.answered(card('a')), false, 'applied to by hand: a run still records it'); ticked.clear();
  drafts.set('x', { value: 'half a sentence' }); assert.equal(P.answered(card('a')), false, 'never taken away while it is being written'); drafts.clear();
  state.answers.x = { value: 'Yes' }; assert.deepEqual([P.answered(card('a')), P.allOver(card('a'))], [true, false], 'an answer stays an answer');
});

test('a card a run closed with a note leaves the open lists, lets its role go, and opens again when asked again', () => {
  const page = readFileSync(new URL('../board/index.html', import.meta.url), 'utf8'), line = (s) => page.split('\n').find((l) => l.startsWith(s));
  const state = { answers: {} }, P = new Function('ownStatus', 'tickOf', 'hasValue', 'drafts', 'state', `${line('const rolesOf =')}\n${line('const isDecision =')}\n${page.slice(page.indexOf('function hasAnswer(q)'), page.indexOf('// Days until a role closes'))}; return { answered, allOver, isDecision, closedWhy };`)(
    () => ({ kind: 'held' }), () => false, (v) => v !== '' && v != null, new Map(), state);
  const noted = { id: 'x', roles: [{ url: 'a' }], closedNote: '2026-12-13: The form no longer asks this' };
  assert.deepEqual([P.answered(noted), P.allOver(noted), P.answered({ ...noted, closedNote: undefined })], [true, true, false]);
  assert.deepEqual([P.isDecision({ id: 'x', roles: [], closedNote: 'Closed' }), P.isDecision({ id: 'x', roles: [] })], [false, true], 'an emptied card is no decision');
  assert.deepEqual(['2026-12-13: The form no longer asks this', 'Closed 2026-11-20T02:49:17 by the chat Apply run: its role already went out (tracker.csv and outcomes.csv).', '2026-11-20T02:49:17: role removed by the chat Apply run: past the 30-day window.', '2026-12-13: The form was changed by the company before the next run could send it.', '2026-12-13: Left out by the 05:34 Apply run.', '2026-12-13: '].map((closedNote) => P.closedWhy({ closedNote })),
    ['The form no longer asks this.', 'Its role already went out.', 'Role removed: past the 30-day window.', 'The form was changed by the company before the next run could send it.', 'Left out.', 'This one is closed.']);
  const ws = mkdtempSync(path.join(os.tmpdir(), 'closed-note-')), dir = path.join(ws, 'board'), at = (n) => path.join(dir, n), role = { company: 'Northwind', title: 'Designer', url: 'https://northwind.example/1' };
  mkdirSync(dir); writeFileSync(at('config.json'), JSON.stringify({ queue: 'queue.json' }));
  writeFileSync(path.join(ws, 'queue.json'), JSON.stringify({ roles: [{ company: 'Northwind', title: 'Designer', status: 'held: two questions', posting_url: role.url }] }));
  writeFileSync(at('questions.json'), JSON.stringify({ questions: ['one', 'two'].map((id) => ({ id, text: `${id}?`, type: 'text', help: 'h', draft: 'd', roles: [role] })) }));
  writeFileSync(at('answers.json'), JSON.stringify({ one: { value: 'Because', cleaned: 'Because' } }));
  const run = (file, ...a) => execFileSync(process.execPath, [new URL(`./${file}`, import.meta.url).pathname, '--workspace', ws, '--dir', dir, ...a], { encoding: 'utf8', stdio: 'pipe' }), two = () => JSON.parse(readFileSync(at('questions.json'), 'utf8')).questions[1];
  assert.match(run('intake.mjs'), /Release 0, skip 0, still waiting 1/);
  assert.throws(() => run('add-question.mjs', '--close', 'two')); assert.throws(() => run('add-question.mjs', '--close', 'three', '--why', 'x'));
  run('add-question.mjs', '--close', 'two', '--why', 'The form no longer asks this');
  assert.match(two().closedNote, /^\d{4}-\d\d-\d\d: The form no longer asks this$/); assert.equal(two().roles.length, 1, 'the card keeps its role');
  assert.match(run('intake.mjs'), /Release 1, skip 0, still waiting 0/);
  run('add-question.mjs', '--id', 'two', '--text', 'two?', '--company', 'Northwind', '--title', 'Designer', '--url', role.url);
  // Every card of a held role closed: nothing waits for it, so it goes back to work, and the queue says why.
  for (const id of ['one', 'two']) run('add-question.mjs', '--close', id, '--why', 'The form no longer asks this'); writeFileSync(at('answers.json'), '{}'); const queued = () => JSON.parse(readFileSync(path.join(ws, 'queue.json'), 'utf8')), was = queued();
  assert.match(run('intake.mjs', '--write'), /Release 1, skip 0, still waiting 0/); assert.deepEqual([queued().roles[0].status, /nothing waits for it any more on the answer board \(one, two\); released/.test(queued().roles[0].note)], ['new', true]); writeFileSync(path.join(ws, 'queue.json'), JSON.stringify(was));
  run('add-question.mjs', '--id', 'two', '--text', 'two?', '--company', 'Northwind', '--title', 'Designer', '--url', role.url);
  assert.equal(two().closedNote, undefined); assert.match(run('intake.mjs'), /Release 0, skip 0, still waiting 1/);
});

test('two jobs on one page are two jobs: the same rule in the page, the server and the runs', () => {
  const page = readFileSync(new URL('../board/index.html', import.meta.url), 'utf8'), line = (s) => page.split('\n').find((l) => l.startsWith(s));
  const shared = readFileSync(new URL('./job-address.mjs', import.meta.url), 'utf8').split('// ---- shared with the page\n')[1], from = page.indexOf('const { jobKey, roleKey } = (() => {');
  assert.ok(shared.length > 500 && page.slice(from).startsWith(`const { jobKey, roleKey } = (() => {\n${shared}return { jobKey, roleKey };\n})();\n`), 'the page carries the same lines');
  const X = 'https://acme.example/careers/job', inPage = jobKey;
  for (const [u, want] of [[`${X}/`, X], [`${X}?jobId=1`, `${X}?jobid=1`], [`${X}?utm_source=a&ashby_jid=2&gh_src=b&ref=c&lang=en`, `${X}?ashby_jid=2`], [`${X}?b=2&A=1#apply`, `${X}?a=1&b=2`], [`${X}#/job/7`, `${X}?#/job/7`], ['https://jobs.lever.co/acme/1?lever-source=LinkedIn', 'https://jobs.lever.co/acme/1'], ['', ''], [undefined, '']]) assert.deepEqual([jobKey(u)], [want], String(u));
  const list = [null, { title: 'One', posting_url: `${X}?jobId=1` }, { title: 'Two', url: `${X}?jobId=2` }], find = (url, title) => entriesFor(list, { url, title }).map((e) => e.title);
  assert.deepEqual([find(`${X}?jobId=2&utm_medium=x`), find(`${X}?jobId=3`), find(X, 'One')], [['Two'], [], []]);
  const q = (...n) => ({ id: 'x', roles: n.map((i) => ({ url: `${X}?jobId=${i}`, company: 'Acme', title: `${i}` })) }), roles = { [roleKey(q(1).roles[0])]: { kind: 'expired', gone: true, job: 'one' }, [roleKey(q(2).roles[0])]: { kind: 'held', job: 'two' } };
  // Two roles at one careers page, which names no job: one has closed, and an older tick there belongs to the one it was given for.
  const C = 'https://small.example/careers', two = ['Product Designer', 'Brand Designer'].map((title) => ({ company: 'Small', title, url: C })), shut = { [roleKey(two[1])]: { kind: 'expired', gone: true }, [roleKey(two[0])]: { kind: 'held' } };
  assert.deepEqual(two.map((r) => cardOver({ id: 'y', roles: [r] }, shut)), [false, true]);
  const ticks = (applied, roles = {}) => new Function('roleKey', 'state', `${['ownStatus', 'jobOf', 'normUrl', 'tickKey', 'tickOf'].map((n) => line(`const ${n} = `)).join('\n')}\nreturn tickOf;`)(roleKey, { applied, status: { roles } }), old = { title: 'Product Designer', url: C, company: 'Small', at: '2026-12-01T10:00:00Z' };
  assert.deepEqual(two.map((r) => !!ticks({ [C]: old })(r)), [true, false]); assert.deepEqual(two.map((r) => !!ticks({ [roleKey(two[1])]: old })(r)), [false, true]);
  // One job under two titles: a tick on one card counts on the other, because the queue says they are the same.
  const both = { [roleKey(two[0])]: { job: 'pd', gone: true }, [roleKey({ ...two[0], title: 'Product Designer (Remote)' })]: { job: 'pd', gone: true } };
  assert.deepEqual([two[0], { ...two[0], title: 'Product Designer (Remote)' }, two[1]].map((r) => [!!ticks({ pd: old }, both)(r), cardOver({ roles: [r] }, both, { pd: old })]), [[true, false], [true, false], [false, false]]);
  assert.deepEqual([cardOver(q(1), roles), cardOver(q(2), roles), cardOver(q(1, 2), roles), cardOver(q(1), roles, { [roleKey(q(1).roles[0])]: {} }), cardOver({ ...q(1), kind: 'decision' }, roles), cardOver(q(), roles), cardOver(q(1), undefined), cardOver({ closedNote: 'x' })], [true, false, false, false, false, false, false, true]);
});
