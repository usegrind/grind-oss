// Nothing is approved, queued or sent twice (
// that day two cards carried the same email to one person and both were approved within three seconds).
//
// Three ways a second send could start, each closed here:
//   1. the same card saved again after it was acted on (its answer went back to "new" and a run acted again);
//   2. two cards carrying the same message to the same people (a run made a second card for an email that had one);
//   3. a card whose message already went out, approved again with other words.
// The board's server asks decide() before it saves an answer; add-question.mjs asks sameMessage() before it makes a card.
//
// Two harms are weighed, and the rules lean the same way each time something is unclear: a message sent twice, and an
// approval wrongly refused. So: words the owner typed himself are never read as yes or no; a run's note counts as
// "sent" only when it says so plainly; and the same text to different people is two messages, not one.
import { createHash } from 'node:crypto';

const plain = (s) => String(typeof s === 'string' ? s : s == null ? '' : JSON.stringify(s)).replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');
export const normText = (s) => plain(s).toLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim();
export const messageOf = (q) => (q ? q.draft ?? q.draftHeld ?? '' : '');
export const draftHash = (q) => { const t = normText(messageOf(q)); return t ? createHash('sha256').update(t).digest('hex').slice(0, 16) : ''; };
// A card whose approval sends something to a person: the test the page uses to draw a card as an email (isMail in
// board/index.html), or a card whose own options offer to send ("Send it as written", "Yes, send it word for word").
// The second catches a message card a run made with no blocker, id prefix or label. A form answer with a suggested
// text has none of these, so it is never treated as a message.
const offersToSend = (q) => (q.options || []).some((o) => /\bsend\b/i.test(String(o)) && !DECLINE.test(String(o)));
export const isSendCard = (q) => Boolean(q) && normText(messageOf(q)).length > 0 && (q.blocker === 'email' || /^(email-|li-msg-|li-reply-)/.test(String(q.id || '')) || /^(draft )?email to /i.test(String(q.draftLabel || '')) || offersToSend(q));
// Who a card's message goes to: every address named on it, and the companies of its roles (the whole name). Two cards
// with the same text are one message when: both name addresses and share one; or, when either names no address, they
// share a company; or either names nobody at all (the same words with nothing to tell them apart are treated as one,
// because a message sent twice is the worse mistake, and a card closed as a copy says why and can be undone).
export function targets(q) {
  const cut = (t) => String(t || '').split(/\b(?:cc|bcc|from|subject)\b/i)[0];
  const where = `${cut(q?.draftLabel)} ${cut(q?.text)}`;
  const out = new Set((where.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).map((a) => a.toLowerCase()));
  for (const r of q?.roles || []) { const c = normText(r?.company); if (c) out.add(`co:${c}`); }
  return out;
}
const mails = (t) => [...t].filter((x) => !x.startsWith('co:'));
export function overlap(a, b) {
  if (!a.size || !b.size) return true;
  const ma = mails(a), mb = mails(b);
  if (ma.length && mb.length) return ma.some((x) => b.has(x));
  return [...a].some((x) => b.has(x));
}

const hasValue = (v) => !(v === '' || v == null || (Array.isArray(v) && !v.length));
const DECLINE = /^\s*(no\b|don't\b|do not\b|skip\b|not now\b|not yet\b|later\b|hold\b|wait\b)/i;
export function verdict(q, a) {
  if (!a || a.skip || !hasValue(a.value)) return 'no';
  const v = Array.isArray(a.value) ? a.value.join(' ') : plain(a.value), options = (q?.options || []).map(plain);
  if (options.length) { if (!options.includes(v)) return 'own'; return DECLINE.test(v) ? 'no' : 'yes'; }
  return q?.type === 'yesno' ? (/^yes$/i.test(v.trim()) ? 'yes' : /^no$/i.test(v.trim()) ? 'no' : 'own') : 'own';
}
export const approves = (q, a) => verdict(q, a) === 'yes';

const DID = /(^|\b(message|email|inmail|invite|reply|note|application)\s)sent\s+(at|on|to|from|in|by|\d)|^(applied by email|emailed|delivered)\b|^replied\s+(in|at|on)\b|^\d{1,2}[:.]\d{2}:?\s+sent\b/i;
const HEDGE = /\?|\b(not|never|nothing|cannot|can't|couldn't|could not|won't|will|would|to be|should|if|until|unless|draft(ed)?|approval|board|back|yourself|to you|you send|your|possible|pending|queued|waiting|fail(ed|s)?|error|unclear)\b/i;
export function sentNote(id, answers, queue = []) {
  const a = answers?.[id];
  if (a?.sentAt) return `Sent on ${day(a.sentAt)}.`;
  if (a?.wentOut) return String(a.wentOut);   // pinned by the server at a save (serve.mjs): what was known then about this message having gone out
  // Queue notes count only from this approval on: a note about an earlier message on the same card says nothing about this one.
  const since = Date.parse(a?.updated || '') || 0;
  const notes = [a?.acted, ...queue.filter((x) => x.card === id && x.status === 'done' && (Date.parse(x.doneAt || x.at || '') || 0) >= since).map((x) => x.note)].filter(Boolean).map(plain);
  for (const n of notes) for (const s of n.split(/(?<=[.;!?])\s+/)) if (DID.test(s.trim()) && !HEDGE.test(s)) return s.trim();
  return '';
}
export function sameMessage(questions, self, answers = null) {
  const key = normText(messageOf(self)); if (!key) return null;
  const mine = targets(self);
  return questions.find((q) => q.id !== self.id && !q.duplicateOf && isSendCard(q) && normText(messageOf(q)) === key && overlap(mine, targets(q)) && (!answers || approves(q, answers[q.id]))) || null;
}
function day(iso) { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }

export function decide({ questions, answers, queue = [], input }) {
  const q = questions.find((x) => x.id === input.id), prev = answers[input.id];
  const next = { value: input.value, skip: Boolean(input.skip) };
  const sameAsBefore = Boolean(prev) && JSON.stringify(prev.value) === JSON.stringify(next.value) && Boolean(prev.skip) === next.skip;
  // A card given a new message after its first was used is a new thing to approve: "the same" needs the same message.
  const sameDraft = !prev?.draftHash || prev.draftHash === draftHash(q);
  const live = queue.find((x) => x.card === input.id && ['queued', 'working', 'browser'].includes(x.status));
  if (sameAsBefore && sameDraft && ['used', 'done'].includes(prev.status)) return { action: 'same', message: `Already done${prev.usedAt ? ` on ${day(prev.usedAt)}` : ''}. Nothing was started again.` };
  if (sameAsBefore && sameDraft && live) return { action: 'waiting', message: 'Already approved. It is in the queue; nothing was added.' };
  // Clearing the answer on a card whose message went out would delete the record that it was sent, and the card could
  // then be approved and sent again (found by the 0.7.0 release review). A sent card keeps its answer; a plain "no"
  // is still saved, and keeps the record beside it.
  if (q && isSendCard(q) && !next.skip && !hasValue(next.value) && sameDraft) {
    const sent = sentNote(input.id, answers, queue);
    if (sent) return { action: 'sent', message: `This already went out: ${sent.slice(0, 140)} Its record is kept, so the answer was not cleared.` };
  }
  if (q && isSendCard(q) && verdict(q, next) !== 'no') {
    const sent = sameDraft ? sentNote(input.id, answers, queue) : '';
    if (sent) return { action: 'sent', message: `This already went out: ${sent.slice(0, 140)} Nothing was sent again. For a new message, ask for a new card.` };
    // The same message to the same people already went out from another card (that card may since have been
    // answered "no", so it no longer counts as approved): it is not sent a second time from this one.
    const gone = questions.find((x) => x.id !== q.id && isSendCard(x) && normText(messageOf(x)) === normText(messageOf(q)) && overlap(targets(q), targets(x)) && (!answers[x.id]?.draftHash || answers[x.id].draftHash === draftHash(x)) && sentNote(x.id, answers, queue));
    if (gone) return { action: 'sent', message: `This message already went out from another card: ${sentNote(gone.id, answers, queue).slice(0, 120)} Nothing was sent again.` };
    if (verdict(q, next) === 'yes') {
      if (q.duplicateOf) return { action: 'duplicate', other: q.duplicateOf, message: 'This is a copy of another card with the same message. That card handles it; nothing was started here.' };
      const other = sameMessage(questions, q, answers);
      if (other) return { action: 'duplicate', other: other.id, message: `You already approved this message${answers[other.id]?.updated ? ` on ${day(answers[other.id].updated)}` : ''} on another card. It goes out once; this card is closed.` };
    }
    const live2 = questions.find((x) => x.id !== q.id && !x.duplicateOf && isSendCard(x) && normText(messageOf(x)) === normText(messageOf(q)) && overlap(targets(q), targets(x)) && verdict(x, answers[x.id]) !== 'no');
    if (live2) return { action: 'save', twin: live2.id };
  }
  return { action: 'save' };
}
