#!/usr/bin/env node
// Writes a demo board: the data files the board reads, filled for the kit's made-up person (Ines Valcarce, a product
// designer in Porto; the same person the sealed persona test uses). Every company, person, address and number here is
// invented. Dates are counted back from today, so the demo never looks old.
//
//   node kit/demo/board-demo.mjs --dir <board data folder>   writes into <dir> (made if missing); refuses a folder that
//                                                              already has questions.json unless --force is given
//
// The person sees this board before they have any data of their own. Their first real run replaces it.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const DIR = opt('--dir');
if (!DIR) { console.error('Need --dir <board data folder>.'); process.exit(2); }
if (existsSync(path.join(DIR, 'questions.json')) && !args.includes('--force')) { console.error(`${DIR} already has a board in it; nothing was changed (use --force to replace it).`); process.exit(1); }
mkdirSync(DIR, { recursive: true });

const NOW = Date.now(), DAY = 86400e3;
const iso = (daysAgo, h = 10) => new Date(NOW - daysAgo * DAY + (h - 12) * 3600e3).toISOString();
const day = (daysAgo) => iso(daysAgo).slice(0, 10);
const ms = (daysAgo) => NOW - daysAgo * DAY;
const write = (name, data) => writeFileSync(path.join(DIR, name), JSON.stringify(data, null, 2) + '\n');
const src = (key, label, domain) => ({ key, label, domain });
const SRC = { boards: src('boards', 'Company site', ''), linkedin: src('linkedin', 'LinkedIn', 'linkedin.com'), wellfound: src('wellfound', 'Wellfound', 'wellfound.com') };

// Ten invented companies. kind: applied | pending (held on a question) | rejected | replied.
const ROLES = [
  ['northpeak', 'Northpeak Health', 'Senior Product Designer', 'health', 'applied', 2, 82, 'Remote · Portugal', 'remote', '€72K to €86K', 'boards'],
  ['tidewater', 'Tidewater Labs', 'Product Designer, Growth', 'software', 'applied', 4, 74, 'Lisbon, Portugal', 'hybrid, 2 days', '', 'linkedin'],
  ['quillstone', 'Quillstone', 'Senior Product Designer', 'education', 'replied', 6, 79, 'Remote · Europe', 'remote', '€66K to €82K', 'boards'],
  ['kestrelpay', 'Kestrel Pay', 'Product Designer, Onboarding', 'fintech', 'rejected', 9, 68, 'Madrid, Spain', 'hybrid, 3 days', '', 'linkedin'],
  ['brightloom', 'Brightloom', 'Lead Product Designer', 'ai', 'pending', 1, 77, 'Remote · Europe', 'remote', '€84K to €98K', 'wellfound'],
  ['fennel', 'Fennel AI', 'Product Designer', 'ai', 'pending', 1, 71, 'Berlin, Germany', 'on site', '€62K to €76K', 'boards'],
  ['orchard', 'Orchard Works', 'Senior UX Designer', 'software', 'pending', 3, 66, 'Remote · Portugal', 'remote', '', 'linkedin'],
  ['mapleroute', 'Mapleroute', 'Product Designer, Mobile', 'mobility', 'pending', 2, 73, 'Porto, Portugal', 'hybrid, 2 days', '€56K to €69K', 'boards'],
  ['solvane', 'Solvane', 'Staff Product Designer', 'climate', 'applied', 7, 70, 'Remote · Europe', 'remote', '', 'wellfound'],
  ['harborpine', 'Harbor and Pine', 'Product Designer', 'consumer', 'rejected', 12, 61, 'Amsterdam, Netherlands', 'hybrid, 3 days', '', 'linkedin'],
].map(([id, company, title, industry, kind, ago, score, location, mode, pay, source]) => ({ id, company, title, industry, kind, ago, score, location, mode, pay, source, domain: `${id}.example`, url: `https://jobs.${id}.example/roles/${title.toLowerCase().replace(/[^a-z]+/g, '-')}` }));
const role = (id, daysLeft) => { const r = ROLES.find((x) => x.id === id); return { company: r.company, title: r.title, url: r.url, ...(daysLeft ? { daysLeft } : {}) }; };

write('config.json', {
  port: 8795, queue: 'applications/_search/x-queue.json', queueList: 'roles', bank: 'profile/answer-bank.md', dailyGoal: 10, demo: true,
  person: { name: 'Ines Valcarce', headline: 'Product Designer', pronouns: ['she', 'her', 'her'], work: ['Lumen Ledger', 'the Porto transit app'], spell: 'Lumen Ledger, Figma, design system, Porto.', own_domains: [] },
});

write('questions.json', { title: 'Questions for Ines', questions: [
  { id: 'demo-notice', text: 'When could you start a new role?', type: 'single', group: 'Screening', roles: [role('brightloom', 5), role('fennel')], options: ['Right away', 'In 2 weeks', 'In 1 month', 'In 2 to 3 months'], allowOther: true,
    help: 'Two forms ask for your notice period. Your profile says "one month" in one place and "immediately" in another, so the run stopped to ask. Your answer is saved and reused on every form that asks.' },
  { id: 'demo-relocate', text: 'Would you move to Berlin for this role?', type: 'yesno', group: 'Screening', roles: [role('fennel')],
    help: 'The posting is on site in Berlin and you live in Porto. The form asks this as a yes or no, and a no usually ends the application. Nothing is sent until you answer.' },
  { id: 'demo-why-brightloom', text: 'Why do you want to work at Brightloom?', type: 'text', group: 'Why us', roles: [role('brightloom', 5)],
    help: 'A free-text question your saved answers do not cover. Write it in your own words; the run only tidies grammar. A suggested start is below, built from answers you have already approved.',
    suggest: { text: 'Your work on onboarding for small teams caught my eye. I redesigned onboarding at Lumen Ledger and saw how much the first ten minutes decide, and I would like a go at that problem with your product.', from: 'bank' } },
  { id: 'demo-years-systems', text: 'How many years have you worked on design systems?', type: 'number', group: 'Experience', roles: [role('orchard'), role('mapleroute')],
    help: 'Two forms ask for a number. Your CV shows design system work at Lumen Ledger from 2021; say what you count, so every form gets the same figure.' },
  { id: 'demo-salary', text: 'What yearly salary should the runs give when a form has no posted range?', type: 'single', group: 'Salary', roles: [role('orchard'), role('mapleroute'), role('fennel')], options: ['€60,000', '€68,000', '€75,000', 'Ask me each time'], allowOther: true,
    help: 'Three forms have a required salary box and no range in the posting. Your floor on file is €60,000 for remote roles. Pick what the runs should type.' },
  { id: 'demo-code-orchard', text: 'Orchard Works sent a sign-in code to your email. Paste it here when you are at your desk.', type: 'text', group: 'At your desk', roles: [role('orchard')],
    help: 'Their application site signs you in with a code sent by email. The runs never enter codes for you. The form is filled and waiting; it needs only this.' },
] });

write('answers.json', { 'demo-notice-old': { value: 'In 1 month', note: '', skip: false, skipReason: '', updated: iso(5), status: 'used', usedAt: iso(4) } });

const status = (r) => ({ applied: `applied ${day(r.ago)}`, pending: 'waiting on your answer', rejected: `rejected ${day(Math.max(0, r.ago - 5))}`, replied: `they replied ${day(Math.max(0, r.ago - 3))}` })[r.kind];
const facets = (r) => ({ industry: r.industry, pay: 'Not posted', visa: /Portugal|Europe|Spain|Germany|Netherlands/.test(r.location) ? 'No visa needed' : 'Needs a visa', sponsor: 'Not stated', mode: /remote/.test(r.mode) ? 'Remote' : /hybrid/.test(r.mode) ? 'Hybrid' : 'On site', type: 'Product design', level: /Senior|Lead|Staff/.test(r.title) ? 'Senior' : 'Mid', years: 'Not stated' });
write('status.json', {
  updated: iso(0), summary: { applied: 3, pending: 4, rejected: 2, replied: 1, withdrawn: 0, limit: 10 },
  roles: Object.fromEntries(ROLES.map((r) => [r.url, { kind: r.kind, date: day(r.ago), status: status(r), source: SRC[r.source], score: r.score, domain: r.domain, link: r.url, linkedin: '', location: r.location, mode: r.mode, pay: r.pay, posted: day(r.ago + 6), why: 'Matches your role list and your pay floor.', sponsor: 'not stated' }])),
  applications: ROLES.filter((r) => r.kind !== 'pending').map((r) => ({
    id: `${r.id}-${r.title.toLowerCase().replace(/[^a-z]+/g, '-')}`, company: r.company, role: r.title, state: r.kind === 'applied' ? 'waiting' : r.kind, sent: day(r.ago), at: iso(r.ago), platform: 'Company form', source: SRC[r.source], score: r.score, domain: r.domain, link: r.url, linkedin: '', place: `${/remote/.test(r.mode) ? 'remote' : r.mode} · ${r.location.replace(/^remote · /i, '')}`, pay: r.pay, posted: day(r.ago + 6), title: r.title, letter: true, sponsorship: 'not asked',
    events: [{ kind: 'sent', at: iso(r.ago), text: 'Applied on the company form' }, ...(r.kind === 'rejected' ? [{ kind: 'rejected', at: iso(Math.max(0, r.ago - 5)), text: 'They wrote that they are moving forward with other candidates.' }] : r.kind === 'replied' ? [{ kind: 'reply', at: iso(Math.max(0, r.ago - 3)), text: 'A recruiter replied and asked for a time to talk.' }] : [])],
    why: null, facets: facets(r), contacts: r.id === 'quillstone' ? [{ name: 'Marta Reis', title: 'Talent Partner at Quillstone', why: 'The recruiter who replied to your application.', linkedin: '', x: '' }] : [],
  })),
  industries: Object.fromEntries(ROLES.map((r) => [r.company, r.industry])),
});

const lead = (id, org, group, stage, people, msgs, extra = {}) => ({
  id, org, domain: `${id}.example`, group, stage, stageBy: extra.set ? 'person' : 'auto', note: extra.note || '', people, sources: ['mail'], sensitive: false, about: extra.about || '', scam: false, unsure: false, injection: false,
  first: msgs[0].at, last: msgs.at(-1).at, lastIn: msgs.filter((m) => m.dir === 'in').at(-1)?.at || 0, lastOut: msgs.filter((m) => m.dir === 'out').at(-1)?.at || 0, needsReply: msgs.at(-1).dir === 'in' && stage !== 'passed' && stage !== 'won', messages: msgs,
});
const mail = (dir, ago, name, email, subject, kind, track, excerpt) => ({ dir, at: ms(ago), name, email, subject, kind, track, why: `reads as ${kind}`, trust: 'real sender, checked', file: '', folder: 'INBOX', excerpt, scam: [], injection: [], source: 'mail' });
write('leads.json', {
  updated: iso(0),
  groups: [['clients', 'Clients'], ['collaborations', 'Collaborations'], ['speaking', 'Speaking and events'], ['press', 'Press and features'], ['mentoring', 'Mentoring asks'], ['community', 'Community notes'], ['meetings', 'Meeting invites'], ['other', 'Other']],
  stages: ['new', 'replied', 'talks', 'won', 'passed'],
  leads: [
    lead('pontestudio', 'Ponte Studio', 'clients', 'new', [{ name: 'Rui Teixeira', email: 'rui@pontestudio.example' }], [mail('in', 1, 'Rui Teixeira', 'rui@pontestudio.example', 'A booking flow for our studio', 'client lead', 'clients', 'Hi Ines, we run a small pilates studio in Porto and our booking page loses people. Would you take on a redesign, and what would a quote look like?')]),
    lead('designmeetporto', 'Design Meet Porto', 'speaking', 'replied', [{ name: 'Sofia Marques', email: 'sofia@designmeetporto.example' }], [mail('in', 6, 'Sofia Marques', 'sofia@designmeetporto.example', 'Would you speak at our March meetup?', 'speaking or event invite', 'speaking', 'Hello Ines, we would love a 20 minute talk on onboarding. Could you send a short bio and a title?'), mail('out', 5, 'Ines Valcarce', 'ines@valcarce.example', 'Re: Would you speak at our March meetup?', 'reply', 'speaking', 'Hi Sofia, yes, I would like to. A title and bio are below.')]),
    lead('lanternkit', 'Lanternkit', 'collaborations', 'talks', [{ name: 'Tom Okafor', email: 'tom@lanternkit.example' }], [mail('in', 9, 'Tom Okafor', 'tom@lanternkit.example', 'Using your icon set in our starter kit', 'collaboration or partnership', 'collaboration', 'Hi Ines, we found your open icon set and would like to ship it in our starter kit, with credit. Open to a call?'), mail('out', 8, 'Ines Valcarce', 'ines@valcarce.example', 'Re: Using your icon set', 'reply', 'collaboration', 'Hi Tom, happy to talk. Thursday afternoon works.'), mail('in', 2, 'Tom Okafor', 'tom@lanternkit.example', 'Re: Using your icon set', 'collaboration or partnership', 'collaboration', 'Great talking yesterday. I am sending the licence wording we discussed.')]),
    lead('uxweekly', 'UX Weekly', 'press', 'won', [{ name: 'Hana Kim', email: 'hana@uxweekly.example' }], [mail('in', 20, 'Hana Kim', 'hana@uxweekly.example', 'Feature: onboarding that works', 'press or feature request', 'press', 'We would like to feature your Lumen Ledger onboarding case study in next month\'s issue.')], { set: true, note: 'Published. Link saved in profile/links.md.' }),
    lead('gradcircle', 'Grad Circle', 'mentoring', 'passed', [{ name: 'Leo Braga', email: 'leo@gradcircle.example' }], [mail('in', 14, 'Leo Braga', 'leo@gradcircle.example', 'Mentor for our spring cohort?', 'mentoring ask', 'mentoring', 'Hi Ines, would you mentor two junior designers for eight weeks this spring?')], { set: true, note: 'No time this spring. Said so kindly.' }),
  ],
});

write('interviews.json', { built: iso(0), interviews: [{
  id: 'quillstone-senior-product-designer', folder: 'quillstone-senior-product-designer', company: 'Quillstone', domain: 'quillstone.example', role: 'Senior Product Designer', stage: 'First call with the recruiter', kind: 'live', closes: '', at: day(-3), applied: iso(6), received: iso(3), from: 'Marta Reis, Talent Partner', email: '', location: 'Online (video call)', fit: 79, cv: 'product-designer (version B)', where: 'home',
  format: ['A 30 minute video call with the recruiter', 'They will ask about your background, your notice period and pay'],
  setup: { home: ['The quietest room, door closed', 'Laptop on charge, camera at eye level'], cowork: ['Book a closed meeting room for 45 minutes'], other: ['Somewhere quiet you can close the door'] },
  brief: ['Quillstone makes course-building software for small training companies.', 'The role owns the course editor, the part teachers use every day.'],
  risks: ['They ask for experience with editors; yours is mostly onboarding and dashboards. Say so, then show what carries over.'],
  outcome: '',
  steps: [{ id: 'read', text: 'Read the prep notes and Quillstone\'s product page', due: day(-1) }, { id: 'practice', text: 'Practise the three questions out loud once', due: day(-2) }, { id: 'setup', text: 'Check camera, sound and light the day before', due: day(-2) }],
  questions: [
    { id: 'q1', topic: 'About you', ask: 'Tell me about yourself and why you are looking.', listen: 'A clear two minute story: who you are, what you did last, what you want next.', material: ['Lumen Ledger, 2021 to now: product designer, onboarding and the design system.', 'Onboarding redesign: activation went from 31% to 44%.'], gaps: ['Why you are leaving: decide the one sentence you will say.'] },
    { id: 'q2', topic: 'A project and its result', ask: 'Walk me through a project you are proud of.', listen: 'The problem, what you did yourself, and a result with a number.', material: ['Onboarding redesign at Lumen Ledger: activation 31% to 44%.'], gaps: ['Who else worked on it, and what was yours alone.'] },
    { id: 'q3', topic: 'Pay and notice', ask: 'What are your salary expectations, and when could you start?', listen: 'A range you can stand behind, and a date.', material: ['Your floor on file: €60,000 for remote roles.'], gaps: ['Your notice period: the board is still waiting on your answer.'] },
  ],
}] });

const sends = [['northpeak', 'B', 'applied'], ['tidewater', 'A', 'applied'], ['quillstone', 'B', 'replied'], ['kestrelpay', 'A', 'rejected'], ['solvane', 'B', 'applied'], ['harborpine', 'A', 'rejected']].map(([id, version, outcome]) => { const r = ROLES.find((x) => x.id === id); return { id: `${id}-${r.title.toLowerCase().replace(/[^a-z]+/g, '-')}`, company: r.company, role: r.title, date: day(r.ago), variant: version === 'A' ? 'product-designer-1p' : 'product-designer', family: 'product-designer', version, outcome, outcomeDate: outcome === 'applied' ? '' : day(Math.max(0, r.ago - 4)), parse: version === 'A' ? 99.6 : 100, fidelity: 100 }; });
const ver = (id, version, name, pages) => { const mine = sends.filter((s) => s.version === version); return { id, version, name, label: `Product Designer, ${name.toLowerCase()}`, headline: 'Product Designer', tagline: 'Onboarding and design systems', pages, sent: mine.length, replies: mine.filter((s) => s.outcome !== 'applied').length, next: mine.filter((s) => s.outcome === 'replied').length, rejected: mine.filter((s) => s.outcome === 'rejected').length, rate: mine.length ? Math.round(1000 * mine.filter((s) => s.outcome === 'replied').length / mine.length) / 10 : 0, parse: version === 'A' ? 99.6 : 100, last: mine.map((s) => s.date).sort().at(-1) || '', preview: null }; };
write('resume.json', {
  built: iso(0), versions: { A: 'One page', B: 'Standard' },
  families: [{ id: 'product-designer', label: 'Product Designer', group: 1, versions: [ver('product-designer-1p', 'A', 'One page', 1), ver('product-designer', 'B', 'Standard', 2)], sent: sends.length, replies: 3, next: 1, rejected: 2, rate: 16.7, parse: 99.8, last: sends.map((s) => s.date).sort().at(-1) }],
  deck: { mix: ['A', 'B'], remaining: ['B', 'A', 'B'], dealt: [{ role: sends[0].id, version: 'B', variant: 'product-designer', at: iso(2) }] },
  ats: { n: sends.length, avg: 99.8, parse100: 3, parse95: 6, fid98: 6, minFid: 100 }, sends, total: { sent: sends.length, replies: 3, next: 1, rejected: 2, rate: 16.7, parse: 99.8, last: sends.map((s) => s.date).sort().at(-1) },
});

write('voice.json', {
  built: iso(0),
  rules: [{ title: 'Keep', items: ['Plain, short sentences. One thought each.', 'Open with who you are and what you want, in two lines.', 'One real number when you have one, never two in a row.'] }, { title: 'Never', items: ['"Passionate", "leverage", "synergy".', 'A sentence that starts with "As a".', 'Thanking them three times.'] }],
  learned: 2,
  channels: [{ id: 'applications', label: 'applications', what: 'CVs, cover letters, form answers' }, { id: 'outreach', label: 'outreach', what: 'cold emails and first notes' }, { id: 'messages', label: 'messages', what: 'replies and short notes' }],
  principles: ['Say the thing first, then the reason.', 'A line you have approved is not rewritten again.'],
  rounds: 1, approved: 6,
  files: [{ name: 'voice.md', label: 'How you write', size: 2140, updated: iso(4) }, { name: 'answer-bank.md', label: 'Your approved answers', size: 3880, updated: iso(2) }],
  chars: 6020,
  training: [
    { n: '1.1', round: `Round 1 · ${day(4)}`, about: '', date: day(4), channel: 'applications', guess: 'I am a product designer with a passion for crafting intuitive onboarding experiences.', his: 'I am a product designer. I work mostly on onboarding.', verdict: '"too dressed up"', stock: false },
    { n: '1.2', round: `Round 1 · ${day(4)}`, about: '', date: day(4), channel: 'applications', guess: 'At Lumen Ledger I redesigned onboarding and activation went from 31% to 44%.', his: 'At Lumen Ledger I redesigned onboarding. Activation went from 31% to 44%.', verdict: '"very close"', stock: false },
  ],
  learnedList: [{ date: day(4), rule: 'Two short sentences beat one joined with "and"', from: 'Round 1', more: 'Split a result from what caused it.' }, { date: day(4), rule: 'No "passion" words', from: 'Round 1', more: 'Say what you work on, plainly.' }],
  used: [{ id: sends[0].id, company: 'Northpeak Health', role: 'Senior Product Designer', date: iso(2).slice(0, 16), letter: true, answers: 2, sample: 'At Lumen Ledger I redesigned onboarding. Activation went from 31% to 44%.', bank: true }],
});

write('activity.json', [
  { at: iso(0, 9), kind: 'needs', text: 'New question: Brightloom, Lead Product Designer: why do you want to work at Brightloom?', card: 'demo-why-brightloom' },
  { at: iso(0, 8), kind: 'needs', text: 'Orchard Works sent a sign-in code to your email. The form is filled and waiting for it.', card: 'demo-code-orchard' },
  { at: iso(1), kind: 'applied', text: 'Applied: Northpeak Health, Senior Product Designer. Score 82, remote in Portugal, inside your pay floor.' },
  { at: iso(3), kind: 'info', text: 'Quillstone replied: a recruiter asked for a time to talk. Prep is on the Interviews page.' },
  { at: iso(4), kind: 'done', text: 'Voice training, round 1: two lines corrected, two rules learned.' },
  { at: iso(5), kind: 'info', text: 'This is a demo board for a made-up person, Ines Valcarce. Your first run replaces it with your own.' },
]);
write('profile.json', { avatar: null, updated: iso(5) });
write('picks.json', {});
write('leads-state.json', {});

console.log(`Demo board written to ${DIR}: ${ROLES.length} companies, 6 questions, 5 leads, 1 interview, 1 CV family with ${sends.length} sends.`);
