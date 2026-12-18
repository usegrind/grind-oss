import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { isSendCard, sameMessage } from './once.mjs';
import { plusDays } from './closing.mjs';
import { getsPick, isAction } from './pickable.mjs';

const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 ? argv[i + 1] : d; };
const WS = path.resolve(arg('workspace', '.'));
const DIR = path.resolve(arg('dir', path.join(WS, 'answer-board'))); // --dir: board data outside the workspace (a login item can't read an external drive)
const file = path.join(DIR, 'questions.json');
mkdirSync(DIR, { recursive: true });
let data; try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { data = { title: 'Answer board', questions: [] }; }

if (argv.includes('--close')) {
  const q = data.questions.find((x) => x.id === arg('close')), why = String(arg('why') || '').trim();
  if (!q || !why || why.startsWith('--')) { console.error(q ? 'Need --why: one plain sentence the person reads on the card.' : `No card "${arg('close')}".`); process.exit(1); }
  q.closedNote = `${new Date().toLocaleDateString('sv')}: ${why}`;
  const t = `${file}.tmp-${process.pid}`; writeFileSync(t, JSON.stringify(data, null, 2) + '\n'); renameSync(t, file);
  console.log(`${q.id}: closed (${why})`); process.exit(0);
}
const text = arg('text'); const id = arg('id');
if (!text || !id || !arg('company')) { console.error('Need --id, --text and --company.'); process.exit(1); }
// Every card carries its own explainer (whoever answers needs the context on the card, now and for
// every future question): what the form asks and any term in it, why the company asks, where a figure or claim comes
// from, the true answer when facts.md settles it, and what each answer makes the runs do.
const existing = (() => { try { return JSON.parse(readFileSync(path.join(DIR, 'questions.json'), 'utf8')).questions.find((x) => x.id === id); } catch { return null; } })();
if (!arg('help') && !existing?.help) { console.error(`Need --help for ${id}: a plain explainer (what it asks and any term in it, why they ask, where figures come from, the true answer if facts.md settles it, what each answer does).`); process.exit(1); }
const key = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
let q = data.questions.find((x) => x.id === id) || data.questions.find((x) => key(x.text) === key(text));
if (!q && arg('draft')) {
  const fresh = { id, text, draft: arg('draft'), draftLabel: arg('draft-label'), blocker: arg('blocker'), roles: [{ company: arg('company') }] };
  const twin = isSendCard(fresh) ? sameMessage(data.questions, fresh) : null;
  if (twin) { console.error(`Not added: the card "${twin.id}" already carries this exact message to the same people. Use that card; do not make a second one.`); process.exit(3); }
}
// Nobody starts from an empty box ("basically for every question, there should be a suggestion from you
// of some sort"). A choice about them gets Claude's pick by itself, and a card for an action (a code, a sign-in) asks nothing;
// every other card brings one, "apply yourself, or skip it?" too: which of the two, and why.
const said = (n) => String(arg(n) || '').trim();
const advice = (() => {   // plain words, or JSON with figures and sources; nothing in it is no advice
  const t = said('advice'); if (!t) return null; if (!t.startsWith('{')) return { text: t };
  try { const a = JSON.parse(t); return String(a.text || '').trim() || (Array.isArray(a.figures) && a.figures.length) ? a : null; }
  catch { console.error('--advice must be plain words or JSON: {"text", "figures": [{"label", "value", "why"}], "sources": [{"label", "url"}], "checked"}'); process.exit(1); }
})();
const options = (arg('options') || '').split('|').map((s) => s.trim()).filter(Boolean);
const asked = { id, type: arg('type', 'text'), group: arg('group'), blocker: arg('blocker'), options, roles: [{}] };
if (!q && !isAction(asked) && !getsPick(asked) && !said('draft') && !advice) {
  console.error(options.length ? `Need a suggestion for ${id}: --advice "<which option to pick, and why>" from what is on file: the score, the pay against their floor, the closing date, whether the form can be answered truthfully. This card gets no pick by itself.`
    : `Need a suggestion for ${id}: --draft "<an answer they could save as it is>" --draft-kind bank|voice, or --advice "<what to say and why>". When only they know the answer, or the form wants no help from AI, use --advice: two or three ways in from what is on file, and the one thing they have to add. Never an invented fact.`); process.exit(1);
}
const blank = said('draft').match(/\[[A-Za-z][^\]\n]*\](?!\()/);   // "[name of the album]": saved by mistake, it would be sent
if (blank) { console.error(`The draft for ${id} has a blank in it: ${blank[0]}. Finish the sentence, or give it as --advice.`); process.exit(1); }
if (!q) {
  q = { id, text, type: arg('type', 'text'), roles: [], created: new Date().toISOString() };
  data.questions.push(q);
}
for (const [k, n] of [['group', 'group'], ['help', 'help'], ['draft', 'draft'], ['draftLabel', 'draft-label'], ['draftKind', 'draft-kind']]) if (arg(n)) q[k] = arg(n);
if (arg('blocker')) q.blocker = arg('blocker');   // captcha | code | bot | location | site | signin | account | easyapply | email | chat (a company's screening chat, answered by the person): what needs them
if (/^https:\/\//i.test(arg('open') || '')) q.open = arg('open');   // the page Open the tab brings up instead of the posting (a screening chat, a portal)
if (advice) q.advice = advice;   // an empty one never wipes what the card already says
if (arg('options')) q.options = options;
if (arg('max')) q.maxChars = Number(arg('max'));
const role = { company: arg('company'), title: arg('title', ''), url: arg('url', '') };
const left = arg('days-left') ? Number(arg('days-left')) : NaN;
if (Math.abs(left) <= 3650) { role.daysLeft = left; role.closes = plusDays(new Date(), left); }   // the number is only true today; the date stays true
if (arg('also')) role.also = arg('also');
delete q.closedNote;
const same = (r) => (role.url && r.url === role.url) || (!role.url && r.company === role.company && r.title === role.title);
const i = q.roles.findIndex(same);
if (i > -1) q.roles[i] = { ...q.roles[i], ...role }; else q.roles.push(role);
const t = `${file}.tmp-${process.pid}`; writeFileSync(t, JSON.stringify(data, null, 2) + '\n'); renameSync(t, file);
if (!existing) (await import('./notify.mjs')).addActivity(DIR, { kind: q.blocker ? 'needs' : 'info', text: `New question: ${q.text.slice(0, 140)}`, card: q.id });
console.log(`${q.id}: ${q.roles.length} role${q.roles.length === 1 ? '' : 's'} (${i > -1 ? 'updated' : 'added'} ${role.company})`);
