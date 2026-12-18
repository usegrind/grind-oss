// node scripts/once.test.mjs : nothing is approved, queued or sent twice. Unit checks, then the real server on a scratch folder.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { approves, decide, isSendCard, normText, overlap, sameMessage, sentNote, targets, verdict } from './once.mjs';
import { enqueue, readQueue, setStatus, waitingItems } from './act.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
let n = 0; const ok = (c, what) => { assert.ok(c, what); n++; };

const MSG = 'Hi Marek,\n\nThank you for the reply. What would have helped my application?\n\nThanks for your time.';
const OPT = ['Yes, send it word for word', "No, don't send", 'Use my own words'], OPT2 = ['Send it as written', 'Skip this role'];
const harbor = [{ company: 'Harbor Studio', title: 'Designer' }];
const Q = [
  { id: 'fu-harbor', text: 'Ask Marek at Harbor for feedback?', blocker: 'email', draft: MSG, options: OPT, roles: harbor },   // no label, no address: as the real first card was
  { id: 'feedback-harbor', text: 'Harbor: ask Marek for a line?', blocker: 'email', draftLabel: 'Reply to marek@harbor.example', draft: MSG.replace(/\n\n/g, '\n \n').replace('Hi Marek,', 'Hi  Marek,'), options: OPT2, roles: harbor },
  { id: 'email-northwind', text: 'Northwind: send the application email?', blocker: 'email', draftLabel: 'Email to jobs@northwind.example', draft: 'Hello, please find my application attached.', options: OPT2, roles: [{ company: 'Northwind' }] },
  { id: 'email-otherco', text: 'Otherco: send the application email?', blocker: 'email', draftLabel: 'Email to jobs@otherco.example', draft: 'Hello, please find my application attached.', options: OPT2, roles: [{ company: 'Otherco' }] },
  { id: 'li-msg-harbor-ana', text: 'Send this LinkedIn message to Ana?', draft: 'Hi Ana, I applied for the Designer role.', options: OPT2, roles: harbor },
  { id: 'years', text: 'Years of experience?', roles: [] },
  { id: 'why-us', text: 'Why us?', draft: 'A suggested answer for a form.', roles: harbor },
];
const by = (id) => Q.find((x) => x.id === id);
ok(normText(Q[0].draft) === normText(Q[1].draft) && normText('Don’t “wait”') === normText("Don't \"wait\""), 'spacing and curly quotes do not make a new message');
ok(isSendCard(by('fu-harbor')) && isSendCard(by('li-msg-harbor-ana')) && isSendCard(by('email-northwind')) && !isSendCard(by('years')) && !isSendCard(by('why-us')) && !isSendCard({ id: 'feedback-style', draft: 'x' }) && !isSendCard({ id: 'q', draft: 'x', draftLabel: 'Reply to the form question' }), 'mail cards by blocker, id or label, as the page draws them; a form answer with a suggestion is not one');
ok((await import('node:fs')).readFileSync(new URL('../board/index.html', import.meta.url), 'utf8').includes("const isMail = (q) => !!q.draft && (q.blocker === 'email' || /^(email-|li-msg-|li-reply-)/.test(q.id) || /^(draft )?email to /i.test(q.draftLabel || ''));"), 'the page\'s own test for a mail card is the one mirrored here');
ok([...targets(by('email-northwind'))].includes('jobs@northwind.example') && [...targets(by('fu-harbor'))].includes('co:harbor studio'), 'who a message goes to');
ok(verdict(by('fu-harbor'), { value: 'Yes, send it word for word' }) === 'yes' && verdict(by('fu-harbor'), { value: "No, don't send" }) === 'no' && verdict(by('fu-harbor'), { value: 'No, don’t send' }) === 'no' && verdict(by('email-northwind'), { value: 'Skip this role' }) === 'no' && verdict(by('fu-harbor'), { value: 'x', skip: true }) === 'no' && verdict(by('fu-harbor'), null) === 'no', 'the card\'s own options, read as yes or no');
for (const own of ['No changes needed, send it', 'Not yet', 'Do not mention salary but send it', 'I thought you already sent this', 'Hold it', 'No reply yet, send it again']) ok(verdict(by('fu-harbor'), { value: own }) === 'own' && !approves(by('fu-harbor'), { value: own }), `his own words are not read as yes or no: "${own}"`);
ok(sameMessage(Q, by('feedback-harbor')).id === 'fu-harbor', 'the twin card is found, though one names an address and the other only the company');
// a message card a run made with no blocker, id prefix or label: its own options say it sends
{ const bare = { id: 'fu-harbor', text: 'Ask Marek?', draft: MSG, options: OPT, roles: harbor }, labelled = by('feedback-harbor');
  ok(isSendCard(bare) && sameMessage([bare, labelled], labelled).id === 'fu-harbor', 'a bare follow-up card with "send" options is a message card, and its twin is found');
  ok(decide({ questions: [bare, labelled], answers: { 'fu-harbor': { value: 'Yes, send it word for word', status: 'new' } }, input: { id: 'feedback-harbor', value: 'Send it as written' } }).action === 'duplicate', 'and the twin is closed as a copy, in that shape too');
  ok(!isSendCard({ id: 'why', draft: 'x', options: ["No, don't send", 'Skip'] }), 'a card whose only "send" option is a refusal is not one'); }
ok(![...targets({ draftLabel: 'Email to jobs@northwind.example, Bcc me@owner.example', roles: [] })].includes('me@owner.example') && ![...targets({ draftLabel: 'Email to a@x.example, subject "Hello from b@y.example"', roles: [] })].includes('b@y.example'), 'only who it goes to: a Bcc to himself or an address in the subject is not a recipient');
const S = (list) => new Set(list);
ok(overlap(S([]), S(['a@x.example'])) && overlap(S([]), S([])), 'a card that names nobody is taken as the same as its twin');
ok(!overlap(S(['ana@harbor.example', 'co:harbor']), S(['ben@harbor.example', 'co:harbor'])), 'two people at one company, each named: two messages');
ok(overlap(S(['ana@harbor.example', 'co:harbor']), S(['co:harbor'])) && !overlap(S(['co:the trade desk']), S(['co:the trade group'])), 'address against company-only shares the company; near-same company names are not the same');
ok(!sameMessage(Q, by('email-northwind')) && !sameMessage(Q, by('email-otherco')), 'the same words to two different companies are two messages');
// 1. an ordinary first approval
ok(decide({ questions: Q, answers: {}, input: { id: 'fu-harbor', value: 'Yes, send it word for word' } }).action === 'save', 'a first approval is saved');
// 2. the same card approved again after the run acted on it
const used = { 'fu-harbor': { value: 'Yes, send it word for word', skip: false, status: 'used', usedAt: '2026-03-03T10:00:00Z' } };
ok(decide({ questions: Q, answers: used, input: { id: 'fu-harbor', value: 'Yes, send it word for word' } }).action === 'same', 'the same approval again starts nothing');
ok(decide({ questions: Q, answers: { 'fu-harbor': { ...used['fu-harbor'], draftHash: 'an-older-message' } }, input: { id: 'fu-harbor', value: 'Yes, send it word for word' } }).action === 'save', 'a card given a new message after the first was used can be approved');
// 3. the same card approved again while it is queued or being worked on
const fresh = { 'fu-harbor': { value: 'Yes, send it word for word', skip: false, status: 'new' } };
for (const st of ['queued', 'working', 'browser']) ok(decide({ questions: Q, answers: fresh, queue: [{ card: 'fu-harbor', status: st }], input: { id: 'fu-harbor', value: 'Yes, send it word for word' } }).action === 'waiting', `already ${st}: nothing added`);
// 4. the twin card, once the first is approved (new, used or done alike)
for (const st of ['new', 'used', 'done']) { const d = decide({ questions: Q, answers: { 'fu-harbor': { value: 'Yes, send it word for word', status: st, updated: '2026-03-03T10:00:00Z' } }, input: { id: 'feedback-harbor', value: 'Send it as written' } }); ok(d.action === 'duplicate' && d.other === 'fu-harbor', `the twin of a ${st} approval is closed as a copy`); }
ok(decide({ questions: Q, answers: { 'fu-harbor': { value: "No, don't send", status: 'used' } }, input: { id: 'feedback-harbor', value: 'Send it as written' } }).action === 'save', 'a twin he declined does not block the other card');
ok(decide({ questions: Q, answers: { 'fu-harbor': { value: 'Not yet', status: 'new' } }, input: { id: 'feedback-harbor', value: 'Send it as written' } }).action === 'save', 'a twin answered in his own words does not close the other card unsent');
ok(decide({ questions: Q, answers: { 'fu-harbor': { value: 'Yes, send it word for word', status: 'new' } }, input: { id: 'feedback-harbor', value: 'Skip this role' } }).action === 'save', 'declining the copy is an ordinary save');
ok(decide({ questions: Q, answers: { 'email-northwind': { value: 'Send it as written', status: 'used', sentAt: '2026-03-03T10:00:00Z' } }, input: { id: 'email-otherco', value: 'Send it as written' } }).action === 'save', 'the same words to another company still go out');
// 5. a message that already went out
const sent = { 'email-northwind': { value: 'Send it as written', status: 'used', acted: 'Sent at 04:14, 10 Mar; confirmed in Sent.' } };
ok(decide({ questions: Q, answers: sent, input: { id: 'email-northwind', value: 'No reply yet, send it again' } }).action === 'sent', 'already sent: his own words do not send it again');
// a twin of a card whose message went out and was then answered "no" (so it no longer counts as approved)
{ const wentNo = { 'fu-harbor': { value: OPT[1], status: 'new', acted: 'Sent at 10:02; confirmed in Sent.' } };
  ok(verdict(by('fu-harbor'), wentNo['fu-harbor']) === 'no' && decide({ questions: Q, answers: wentNo, input: { id: 'feedback-harbor', value: OPT2[0] } }).action === 'sent', 'a twin of a message that already went out is not sent from the second card');
  ok(decide({ questions: Q, answers: wentNo, input: { id: 'email-northwind', value: OPT[0] } }).action === 'save', 'a different message is unaffected by it'); }
ok(decide({ questions: Q, answers: sent, input: { id: 'email-northwind', value: 'Skip this role' } }).action === 'save', 'already sent: a "no" afterwards is just saved');
ok(decide({ questions: Q, answers: { 'email-northwind': { value: 'Send it as written', status: 'used', sentAt: '2026-03-10T04:14:00Z' } }, input: { id: 'email-northwind', value: 'Use these words instead' } }).action === 'sent', 'a recorded send time counts');
for (const yes of ['Sent at 04:14, 10 Mar; confirmed in Sent.', 'Applied by email at 03:09 CET, 8 Nov, with Bcc as he asked.', 'Emailed at 04:14.', 'Replied in the thread at 10:02.', 'Delivered to jobs@northwind.example.', 'Sent at 04:14, no bounce.', 'Sent at 10:02 on the second attempt.', 'LinkedIn message sent at 10:02.', 'InMail sent 10:02.', '10:02: sent.', 'Sent to jobs@northwind.example at 04:14.']) ok(sentNote('x', { x: { acted: yes } }) !== '', `read as sent: "${yes}"`);
for (const no of ['Could not be sent: mailbox signed out.', 'Has not been sent.', 'Will be sent on the next run.', 'Sent to the board for approval.', 'Reply drafted and put on the board; it was not yet sent.', 'Applied by email is not possible here.', 'Approval recorded. You send it yourself, so nothing was sent from here.', 'Approval saved. The reply goes in the thread when the browser is free.', 'Tried at 04:14; sending failed.', 'Sent back to you for changes.', 'Sent it to you to edit.', 'Replied to your note: holding this.', 'Sent? Unclear, check the Sent folder.']) ok(sentNote('x', { x: { acted: no } }) === '', `not read as sent: "${no}"`);
ok(sentNote('email-northwind', { 'email-northwind': { updated: '2026-03-05T10:00:00Z' } }, [{ card: 'email-northwind', status: 'done', doneAt: '2026-03-03T10:00:00Z', note: 'Sent at 10:00.' }]) === '' && sentNote('email-northwind', { 'email-northwind': { updated: '2026-03-05T10:00:00Z' } }, [{ card: 'email-northwind', status: 'done', doneAt: '2026-03-05T10:02:00Z', note: 'Sent at 10:02.' }]) !== '', 'a queue note from before this approval is about an earlier message; one after it counts');
ok(sentNote('email-northwind', {}, [{ card: 'email-northwind', status: 'done', note: 'Applied by email at 03:09.' }]) !== '' && sentNote('email-northwind', {}, [{ card: 'email-northwind', status: 'failed', note: 'Sent at 03:09.' }]) === '', 'a closed queue item\'s note counts; a failed one\'s does not');
ok(decide({ questions: Q, answers: { 'email-northwind': { value: 'Send it as written', status: 'used', acted: 'Could not be sent: mailbox signed out.' } }, input: { id: 'email-northwind', value: 'Use these words instead' } }).action === 'save', 'a send that failed can be tried again in other words');
// own words on a twin: neither card is closed, and the answer names the other so a run sends once at most
{ const d1 = decide({ questions: Q, answers: { 'fu-harbor': { value: 'Send it but mention Friday', status: 'new' } }, input: { id: 'feedback-harbor', value: 'Send it as written' } }); ok(d1.action === 'save' && d1.twin === 'fu-harbor', 'his own words on one twin, the option on the other: saved, marked as twins');
  const d2 = decide({ questions: Q, answers: { 'feedback-harbor': { value: 'Send it as written', status: 'new' } }, input: { id: 'fu-harbor', value: 'Send it but mention Friday' } }); ok(d2.action === 'save' && d2.twin === 'feedback-harbor', 'and the other way round'); }
// 6. an ordinary question is untouched, except that the same used answer starts nothing
ok(decide({ questions: Q, answers: { years: { value: '7', status: 'used' } }, input: { id: 'years', value: '8' } }).action === 'save', 'a changed answer to a question is saved');
ok(decide({ questions: Q, answers: { years: { value: '7', status: 'used' } }, input: { id: 'years', value: '7' } }).action === 'same', 'the same used answer starts nothing');

// the act queue: one item per card, and "abandoned" is timed from when it was taken
const d = mkdtempSync(path.join(os.tmpdir(), 'once-test-'));
try {
  const t0 = new Date('2026-03-03T10:00:00Z');
  const a = enqueue(d, 'fu-harbor', 'x', t0); setStatus(d, a.id, 'working');
  ok(enqueue(d, 'fu-harbor', 'x', new Date()).id === a.id && readQueue(d).length === 1, 'a card being worked on is not queued a second time');
  const cli = (...args) => spawnSync(process.execPath, [path.join(here, 'act.mjs'), '--dir', d, ...args], { encoding: 'utf8' }).status;
  ok(cli('--take', a.id) === 4, 'a second run cannot take an item the first holds');
  ok(waitingItems(d).length === 0, 'an item queued long ago but taken just now is not "abandoned"');
  const q = readQueue(d); q[0].takenAt = new Date(Date.now() - 31 * 60000).toISOString(); writeFileSync(path.join(d, 'act-queue.json'), JSON.stringify(q));
  ok(waitingItems(d).length === 1, 'an item taken 31 minutes ago and never closed is waiting again');
  ok(enqueue(d, 'fu-harbor', 'changed', new Date()).id === a.id && readQueue(d).length === 1, 'a changed answer reuses the stale item: still one item for the card');
  ok(cli('--take', a.id) === 0 && cli('--done', a.id, '--note', 'ok') === 0 && cli('--take', a.id) === 4, 'a closed item cannot be taken again');
  writeFileSync(path.join(d, 'act-queue.json'), '[]');

  // add-question.mjs refuses a second card with the same message
  const ws = path.join(d, 'ws'), dir = path.join(d, 'board'); mkdirSync(ws); mkdirSync(dir);
  const add = (id, draft, company = 'Harbor') => spawnSync(process.execPath, [path.join(here, 'add-question.mjs'), '--workspace', ws, '--dir', dir, '--id', id, '--text', `Send to ${id}?`, '--type', 'single', '--options', "Send it as written|No, don't send", '--blocker', 'email', '--draft', draft, '--draft-label', `Email to jobs@${company.toLowerCase()}.example`, '--help', 'A made-up card.', '--company', company, '--title', 'Designer', '--url', 'https://example.test/job'], { encoding: 'utf8' });
  ok(add('fu-harbor', MSG).status === 0, 'the first card is added');
  const twin = add('feedback-harbor', MSG.replace('Hi Marek,', 'Hi  Marek,'));
  ok(twin.status === 3 && /fu-harbor/.test(twin.stderr), 'a second card with the same message is refused and names the first');
  ok(add('email-northwind', 'Another message entirely.').status === 0, 'a different message is added');
  ok(add('email-otherco', MSG, 'Otherco').status === 0, 'the same words to another company are added: a different message');
  ok(JSON.parse(readFileSync(path.join(dir, 'questions.json'), 'utf8')).questions.length === 3, 'three cards, not four');
  const file = JSON.parse(readFileSync(path.join(dir, 'questions.json'), 'utf8')); file.questions.push({ id: 'feedback-harbor', text: 'Harbor: ask Marek?', type: 'single', blocker: 'email', draft: MSG, roles: [{ company: 'Harbor' }], options: ['Send it as written', "No, don't send"] }); writeFileSync(path.join(dir, 'questions.json'), JSON.stringify(file));

  // the real server
  const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: free } = s.address(); s.close(() => r(free)); }); });
  const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), '--workspace', ws, '--dir', dir, '--port', String(port)], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/api/build`); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
    // The page proves itself with a token the server writes into it; a request without it is refused.
    const token = (/name="grind-token" content="([^"]+)"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text()) || [])[1];
    ok(Boolean(token), 'server: the page carries its token');
    const post = async (body) => { const r = await fetch(`http://127.0.0.1:${port}/api/answer`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-grind-token': token }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };
    const queue = () => readQueue(dir), answers = () => JSON.parse(readFileSync(path.join(dir, 'answers.json'), 'utf8'));
    let [s, o] = await post({ id: 'fu-harbor', value: 'Send it as written' });
    ok(s === 200 && !o.already && queue().filter((x) => x.card === 'fu-harbor').length === 1, 'server: a first approval is saved and queued once');
    [s, o] = await post({ id: 'fu-harbor', value: 'Send it as written' });
    ok(s === 200 && o.already === 'waiting' && queue().length === 1, 'server: pressing it again adds nothing');
    [s, o] = await post({ id: 'feedback-harbor', value: 'Send it as written' });
    ok(s === 200 && o.already === 'duplicate' && o.duplicateOf === 'fu-harbor' && queue().length === 1 && answers()['feedback-harbor'].skip === true, 'server: the twin card is closed as a copy and nothing is queued for it');
    // the run acts and records that it went out
    const A = answers(); A['fu-harbor'] = { ...A['fu-harbor'], status: 'used', usedAt: new Date().toISOString(), acted: 'Sent at 10:02; confirmed in Sent.' }; writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(A));
    setStatus(dir, queue()[0].id, 'done', 'Sent at 10:02.');
    [s, o] = await post({ id: 'fu-harbor', value: 'Send it as written' });
    ok(s === 200 && o.already === 'same' && queue().length === 1 && answers()['fu-harbor'].status === 'used', 'server: the same approval after it was sent starts nothing and stays "used"');
    [s, o] = await post({ id: 'fu-harbor', value: 'Yes, send it again please' });
    ok(s === 200 && o.already === 'sent' && queue().length === 1 && answers()['fu-harbor'].value === 'Send it as written', 'server: other words after it was sent are refused, as an answer he can read and not an error, and change nothing');
    // the record that it went out is on the answer alone (as intake writes it), with no queue note: clearing the
    // answer must not delete it, or the card could be approved and sent again (the 0.7.0 release review)
    { const B = answers(); B['fu-harbor'] = { ...B['fu-harbor'], acted: 'Sent at 10:02; confirmed in Sent.' }; writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(B));
      const qf = path.join(dir, 'act-queue.json'), q0 = JSON.parse(readFileSync(qf, 'utf8')); writeFileSync(qf, JSON.stringify(Array.isArray(q0) ? q0.map((x) => ({ ...x, note: '' })) : { ...q0, items: (q0.items || []).map((x) => ({ ...x, note: '' })) }));
      [s, o] = await post({ id: 'fu-harbor', value: '' });
      ok(s === 200 && o.already === 'sent' && answers()['fu-harbor']?.acted === 'Sent at 10:02; confirmed in Sent.', 'server: clearing a sent card is refused and its record stays');
      [s, o] = await post({ id: 'fu-harbor', value: 'Send it as written' });
      ok(s === 200 && o.already === 'same' && queue().length === 1, 'server: and so it cannot be approved and queued again'); }
    [s, o] = await post({ id: 'email-northwind', value: 'Send it as written' });
    ok(s === 200 && !o.already && queue().length === 2, 'server: a different message is saved and queued as usual');
    [s, o] = await post({ id: 'email-otherco', value: 'Send it as written' });
    ok(s === 200 && !o.already && queue().length === 3, 'server: the same words to another company are queued too');
    // "no", then "yes", on a card whose only record of sending is the queue's note (second look of the release review)
    { const n0 = queue().length;
      const item = queue().find((x) => x.card === 'email-northwind'); setStatus(dir, item.id, 'done', 'Sent at 11:15.');
      const C = answers(); C['email-northwind'] = { ...C['email-northwind'], status: 'used', usedAt: new Date().toISOString() }; C['email-northwind'].acted = C['email-northwind'].usedAt; writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(C));
      await new Promise((r) => setTimeout(r, 15));
      [s, o] = await post({ id: 'email-northwind', skip: true, value: '' });
      ok(s === 200 && /Sent at 11:15/.test(answers()['email-northwind']?.wentOut || ''), 'server: a "no" on a sent card pins the record that it went out to the answer');
      const n1 = queue().length; [s, o] = await post({ id: 'email-northwind', value: 'Send it as written' });
      ok(s === 200 && o.already === 'sent' && queue().length === n1 && answers()['email-northwind'].skip === true, 'server: and a "yes" after that "no" is refused: nothing is queued and the answer stays as it was');
      void n0; }
    // a card given a new message after its first went out: approving it is new, and the old "sent" record is dropped
    { const f = JSON.parse(readFileSync(path.join(dir, 'questions.json'), 'utf8')); f.questions.find((x) => x.id === 'fu-harbor').draft = 'A second, different note to Marek.'; writeFileSync(path.join(dir, 'questions.json'), JSON.stringify(f));
      const A2 = answers(); A2['fu-harbor'].sentAt = '2026-03-03T10:02:00Z'; writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(A2)); }
    [s, o] = await post({ id: 'fu-harbor', value: 'Send it as written' });
    ok(s === 200 && !o.already && !answers()['fu-harbor'].sentAt && !answers()['fu-harbor'].acted, 'server: a new message on a used card is approved afresh, without the old sent record');
    [s, o] = await post({ id: 'feedback-harbor', value: 'Do send this one too, with my thanks' });
    ok(s === 200 && !o.already && !answers()['feedback-harbor'].twinOf, 'server: once the texts differ the cards are no longer twins');
    // twenty at once on one card: one item
    { const f = JSON.parse(readFileSync(path.join(dir, 'questions.json'), 'utf8')); f.questions.find((x) => x.id === 'fu-harbor').draft = MSG; writeFileSync(path.join(dir, 'questions.json'), JSON.stringify(f)); }   // twins again
    writeFileSync(path.join(dir, 'answers.json'), '{}'); writeFileSync(path.join(dir, 'act-queue.json'), '[]');
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => post({ id: i % 2 ? 'fu-harbor' : 'feedback-harbor', value: 'Send it as written' })));
    ok(all.every(([st]) => st === 200) && queue().length === 1 && all.filter(([, r]) => !r.already).length === 1, 'server: twenty presses at once on two twin cards queue one item');
  } finally { srv.kill('SIGKILL'); }
} finally { rmSync(d, { recursive: true, force: true }); }
// a run that confirms a send in Sent records its time with --sent (act.mjs markSent); after that the card is closed for good
{ const { markSent } = await import('./act.mjs'); const { mkdtempSync, writeFileSync: wf, readFileSync: rf } = await import('node:fs'); const os = await import('node:os');
  const d2 = mkdtempSync(path.join(os.tmpdir(), 'once-sent-'));
  wf(path.join(d2, 'answers.json'), JSON.stringify({ 'email-northwind': { value: 'Send it as written', status: 'used' } }));
  ok(markSent(d2, 'email-northwind', '2026-03-10T10:02:00Z') === '2026-03-10T10:02:00.000Z', 'markSent writes the time');
  ok(markSent(d2, 'card-with-no-answer') === '', 'markSent on a card with no answer writes nothing (act.mjs then warns)');
  const A2 = JSON.parse(rf(path.join(d2, 'answers.json'), 'utf8'));
  ok(decide({ questions: Q, answers: A2, input: { id: 'email-northwind', value: 'No reply yet, send it again' } }).action === 'sent', 'a recorded send refuses other words');
  ok(decide({ questions: Q, answers: A2, input: { id: 'email-northwind', value: '' } }).action === 'sent', 'and refuses clearing the answer');
  ok(markSent(d2, 'no-such-card') === '', 'no answer for the card: nothing written'); }
console.log(`${n} checks pass`);
