// node scripts/phone.test.mjs : what goes to the phone, and when.
import { addressOk, phoneDue } from './phone.mjs';
let n = 0; const ok = (c, w) => { if (!c) throw new Error(`FAIL: ${w}`); n++; };
ok(addressOk('someone@icloud.com') && addressOk('+1 555 010 0199') && !addressOk('a"b@x.com') && !addressOk('x') && !addressOk('12'), 'Apple ID emails and phone numbers only');
const t0 = Date.parse('2026-11-19T10:00:00Z');
const src = { activity: [{ kind: 'needs', at: 'a1', text: 'Old thing' }], codes: [{ company: 'Old', received: 'r0', status: 'new', code: '999' }], verdicts: [], runLines: [] };
let r = phoneDue({ ...src, sent: {}, now: t0 }); ok(r.messages.length === 0 && r.sent.started, 'switching on sends nothing old');
src.codes.push({ company: 'Acme', received: 'r1', status: 'new', code: '123456' });
src.verdicts.push({ company: 'Harbor', kind: 'interview', messageId: 'm1' }, { company: 'Quillfern', kind: 'rejection', messageId: 'm2' });
src.activity.push({ kind: 'needs', at: 'a2', text: 'New question: why us?' }, { kind: 'info', at: 'a3', text: 'run done' });
src.runLines = ['2026-11-19 10:00:00 end kind=--apply pid=11 log=x exit=1', '2026-11-19 10:01:00 end kind=--apply pid=12 log=x exit=1', '2026-11-19 10:02:00 end kind=--seek pid=13 log=x exit=3'];
r = phoneDue({ ...src, sent: r.sent, now: t0 + 60e3 }); const all = r.messages.join('\n');
ok(/code from Acme/.test(all) && !/123456/.test(all), 'a new code is announced, never shown');
ok(/Harbor replied.*interview/.test(all) && !/Quillfern/.test(all), 'an interview invite goes, a rejection does not');
ok((all.match(/Apply run failed/g) || []).length === 1 && !/seek/.test(all), 'one message for a failing kind; a deferred run is not a failure');
ok(/one thing needs you: New question: why us\?/.test(all) && !/Old thing|run done/.test(all), 'needs are batched; old and info lines are not sent');
const more = [...src.activity, { kind: 'needs', at: 'a4', text: 'Another' }];
const r2 = phoneDue({ ...src, activity: more, sent: r.sent, now: t0 + 120e3 }); ok(r2.messages.length === 0, 'a new need within 15 minutes waits');
const r3 = phoneDue({ ...src, activity: more, sent: r2.sent, now: t0 + 20 * 60e3 }); ok(r3.messages.length === 1 && /Another/.test(r3.messages[0]), 'after 15 minutes it goes');
const r5 = phoneDue({ ...src, activity: more, runLines: [...src.runLines, '2026-11-19 10:30:00 end kind=--apply pid=14 log=x exit=1'], sent: r3.sent, now: t0 + 40 * 60e3 }); ok(r5.messages.length === 0, 'the same kind failing again within two hours sends nothing');
const s = r5.sent; s.count = 30; const r4 = phoneDue({ ...src, codes: [...src.codes, { company: 'Z', received: 'r9', status: 'new' }], sent: s, now: t0 + 50 * 60e3 }); ok(r4.messages.length === 0, '30 a day at most');
ok(!addressOk('-ebeep--@x.com') && !addressOk('-1 555 010 0199'), 'an address never starts with a dash (osascript would read it as an option)');

const day = 86400e3, old = { activity: [{ kind: 'needs', at: 'n1', text: 'Answer Acme' }], codes: [], verdicts: [{ company: 'Harbor', kind: 'interview', messageId: 'h1' }], runLines: ['2026-11-19 11:00:00 end kind=--apply pid=21 log=x exit=1'] };
let q = phoneDue({ activity: [], codes: [], verdicts: [], runLines: [], sent: {}, now: t0 });
q = phoneDue({ ...old, sent: q.sent, now: t0 + 60e3 }); ok(q.messages.length === 3, 'the first check after switch-on sends the new interview, the failed run and the need');
for (const d of [31, 45, 90]) { q = phoneDue({ ...old, sent: q.sent, now: t0 + d * day }); ok(q.messages.length === 0, `day ${d}: items still in their files are not sent again`); }
q = phoneDue({ activity: [], codes: [], verdicts: [], runLines: [], sent: q.sent, now: t0 + 91 * day }); ok(Object.keys(q.sent.ids).length >= 3, 'an empty read (a file being rewritten) forgets nothing');
q = phoneDue({ ...old, sent: q.sent, now: t0 + 92 * day }); ok(q.messages.length === 0, 'so the items are still not sent again after it');
q = phoneDue({ activity: [{ kind: 'needs', at: 'n9', text: 'Other' }], codes: [], verdicts: [{ company: 'B', kind: 'rejection', messageId: 'b9' }], runLines: ['x'], sent: q.sent, now: t0 + 93 * day });
ok(!q.sent.ids['mail|h1'] && !q.sent.ids['needs|n1|Answer Acme'], 'an item that has left its file is forgotten after 30 days');

// Codes never show, even inside a company name, and go as one message.
let c = phoneDue({ sent: {}, now: t0 });
c = phoneDue({ codes: [{ company: 'Keyly: code 482913', received: 'r1', status: 'new', code: '482913' }, { company: 'Acme', received: 'r2', status: 'new', code: 'ZX81QQ' }, { company: 'Acme', received: 'r3', status: 'new', code: '11' }], sent: c.sent, now: t0 + 60e3 });
ok(c.messages.length === 1 && /3 emailed codes are waiting \(a company, Acme\)/.test(c.messages[0]) && !/482913|ZX81QQ/.test(c.messages[0]), 'codes go as one message and the code itself never appears');
for (const [company, code] of [['Acme 482 913', '482913'], ['zx81qq Labs', 'ZX81QQ'], [`${'A'.repeat(57)} 482913`, '482913'], ['Beta 4829-1377', '99']]) {
  let k = phoneDue({ sent: {}, now: t0 }); k = phoneDue({ codes: [{ company, received: 'r', status: 'new', code }], sent: k.sent, now: t0 + 60e3 });
  ok(k.messages.length === 1 && !/482|913|zx81|4829|1377/i.test(k.messages[0]), `no part of the code in "${company.slice(0, 20)}"`);
}

// Offers and interviews go first, and 40 codes cannot use up the day.
let f = phoneDue({ sent: {}, now: t0 });
const many = Array.from({ length: 40 }, (_, i) => ({ company: `Co${i}`, received: `r${i}`, status: 'new', code: `${100000 + i}` }));
f = phoneDue({ codes: many, verdicts: [{ company: 'Offerly', kind: 'offer', messageId: 'o1' }, { company: 'Intv', kind: 'interview', messageId: 'i1' }], runLines: ['2026-11-19 11:00:00 end kind=--seek pid=31 log=x exit=2'], sent: f.sent, now: t0 + 3 * 60e3 });
ok(f.messages.length === 4 && /Offerly.*an offer/.test(f.messages[0]) && /Intv.*interview/.test(f.messages[1]) && /40 emailed codes/.test(f.messages[2]) && /Country Scout run failed/.test(f.messages[3]), 'an offer, then an interview, then the codes in one message, then a failed run');

// A broken record never stops sending, and a run stopped on purpose is not a failure.
for (const bad of [{ ids: null }, { ids: [], runAt: 'x', count: 'many' }, null, []]) { const b = phoneDue({ verdicts: [{ company: 'Z', kind: 'offer', messageId: 'z1' }], sent: { ...bad, started: 1 }, now: t0 }); ok(b.messages.length === 1, `a broken sent record (${JSON.stringify(bad)}) still sends`); }
const st = phoneDue({ runLines: ['2026-11-19 11:00:00 end kind=--apply pid=41 log=x exit=143'], sent: { started: 1 }, now: t0 }); ok(st.messages.length === 0, 'exit 143 (stopped on purpose) sends nothing');
// The feed line the inbox watcher writes for a code never carries it either (round 3 of the review).
let fl = phoneDue({ sent: {}, now: t0 });
fl = phoneDue({ codes: [{ company: 'Keyly: code 482913', received: 'r1', status: 'new', code: '482913' }], activity: [{ kind: 'needs', at: 'f1', text: 'Keyly: code 482913 emailed a verification code. Paste it on the form.' }, { kind: 'needs', at: 'f2', text: 'Acme emailed a verification code ４８２９ １３' }, { kind: 'needs', at: 'f3', text: 'Answer 2 questions for the 2026-11-26 interview' }], sent: fl.sent, now: t0 + 60e3 });
const flAll = fl.messages.join('\n'); ok(!/482|913|４８２/.test(flAll) && /2026-11-26/.test(flAll), 'a code never reaches the phone through a feed line, full-width digits too; other numbers stay');
// Things waiting never use the last ten of the day: an interview at the end of a busy day still goes.
let busy = phoneDue({ sent: {}, now: t0 }); const acts = [];
for (let i = 0; i < 40; i++) { acts.push({ kind: 'needs', at: `w${i}`, text: `Wait ${i}` }); busy = phoneDue({ activity: acts, sent: busy.sent, now: t0 + (i + 1) * 16 * 60e3 }); }
ok(busy.sent.count === 20, `things waiting stop at 20 a day (${busy.sent.count})`);
busy = phoneDue({ activity: acts, verdicts: [{ company: 'Late', kind: 'interview', messageId: 'late1' }], sent: busy.sent, now: t0 + 41 * 16 * 60e3 }); ok(busy.messages.length === 1 && /Late/.test(busy.messages[0]), 'so a late interview invite still goes');
console.log(`${n} checks pass`);
