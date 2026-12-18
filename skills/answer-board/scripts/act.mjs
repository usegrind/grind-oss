#!/usr/bin/env node
// Act now: what the person just did on the board that a run should act on at once (an answer saved, an email approved).
// The board's server adds an item and starts an act run; the run reads the items here, does each, and closes it.
//
//   node act.mjs --dir <board data dir> --list             the items waiting, oldest first (JSON with --json)
//   node act.mjs --dir <board data dir> --take <id>        mark one as being worked on
//   node act.mjs --dir <board data dir> --done <id> --note "<what was done, in plain words>" [--sent [<ISO time>]]
//       --sent: the message went out and is confirmed in Sent; its time is kept on the card's answer (sentAt), so the
//       board can never approve or send it again (once.mjs). The time defaults to now.
//   node act.mjs --dir <board data dir> --fail <id> --note "<why it could not be done>"
//   node act.mjs --dir <board data dir> --browser <id> --note "<what is done, and what waits for the browser>"
//       for a run with no browser: the part that needs none is done, the rest waits for the browser
//
// The file is act-queue.json in the board's folder: newest first, 100 kept. An item: { id, card, text, at, status
// (queued, working, browser, done, failed), note, doneAt }.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const queueFile = (dir) => path.join(dir, 'act-queue.json');
export function readQueue(dir) { try { const q = JSON.parse(readFileSync(queueFile(dir), 'utf8')); return Array.isArray(q) ? q : []; } catch { return []; } }
function write(dir, q) { mkdirSync(dir, { recursive: true }); const p = queueFile(dir), t = `${p}.tmp-${process.pid}`; writeFileSync(t, JSON.stringify(q.slice(0, 100), null, 2) + '\n'); renameSync(t, p); }

// The time a card's message went out (confirmed in Sent), kept on its answer as sentAt. The board reads it first when
// it decides whether something may be approved or sent again (once.mjs: sentNote). Returns the time written, or ''.
export function markSent(dir, card, when) {
  const at = when && !Number.isNaN(Date.parse(when)) ? new Date(when).toISOString() : new Date().toISOString();
  const f = path.join(dir, 'answers.json');
  let A; try { A = JSON.parse(readFileSync(f, 'utf8')); } catch { return ''; }
  if (!A[card]) return '';
  A[card].sentAt = at;
  const t = `${f}.tmp-${process.pid}`; writeFileSync(t, JSON.stringify(A, null, 2) + '\n'); renameSync(t, f);
  return at;
}

// Adds an item for a card, or refreshes the one already waiting for it (one waiting item a card). Returns the item.
const STALE = 30 * 60000;   // an item a run took and never closed is waiting again after this long
export function enqueue(dir, card, text, now = new Date()) {
  const q = readQueue(dir), at = now.toISOString();
  const working = q.find((x) => x.card === card && x.status === 'working' && now.getTime() - Date.parse(x.takenAt || x.at) <= STALE);
  if (working) return working;
  // One live item a card: an item waiting, or one a run took and never closed, is used again rather than joined by a second.
  const waiting = q.find((x) => x.card === card && (x.status === 'queued' || x.status === 'browser' || x.status === 'working'));
  if (waiting) { waiting.at = at; waiting.text = text; waiting.status = 'queued'; write(dir, q); return waiting; }   // a changed answer is looked at again from the start
  const item = { id: `act-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, card, text: String(text || '').slice(0, 300), at, status: 'queued', note: '' };
  q.unshift(item); write(dir, q); return item;
}
export function setStatus(dir, id, status, note = '') {
  const q = readQueue(dir), item = q.find((x) => x.id === id); if (!item) return null;
  item.status = status; if (note) item.note = String(note).slice(0, 400);
  if (status === 'working') item.takenAt = new Date().toISOString();
  if (status === 'done' || status === 'failed') item.doneAt = new Date().toISOString();
  write(dir, q); return item;
}
// An item left "working" by a run that died is waiting again 30 minutes after it was TAKEN, so it is not lost. (It
// used to be 30 minutes after it was queued: an item that waited 40 minutes and was then taken looked abandoned at
// once, and a second run could take it while the first was still sending.)
export function waitingItems(dir, now = Date.now()) {
  return readQueue(dir).filter((x) => x.status === 'queued' || x.status === 'browser' || (x.status === 'working' && now - Date.parse(x.takenAt || x.at) > STALE)).reverse();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (n) => { const i = a.indexOf(`--${n}`); return i > -1 ? a[i + 1] : undefined; };
  const dir = opt('dir'); if (!dir) { console.error('act: say where the board keeps its data: --dir <folder>'); process.exit(2); }
  if (a.includes('--list')) {
    const w = waitingItems(dir);
    if (a.includes('--json')) console.log(JSON.stringify(w, null, 2));
    else if (!w.length) console.log('Nothing is waiting.');
    else for (const x of w) console.log(`${x.id}  card ${x.card}  (${x.at.slice(0, 16).replace('T', ' ')})  ${x.text}`);
  } else {
    const verb = ['take', 'done', 'fail', 'browser'].find((v) => opt(v)); if (!verb) { console.error('act: --list, --take <id>, --done <id>, --fail <id> or --browser <id>'); process.exit(2); }
    if (verb === 'take') {   // one run at a time: an item another run holds is refused (exit 4), as is one already closed
      const cur = readQueue(dir).find((x) => x.id === opt('take'));
      if (cur && (cur.status === 'done' || cur.status === 'failed' || (cur.status === 'working' && Date.now() - Date.parse(cur.takenAt || cur.at) <= STALE))) { console.error(`act: ${cur.id} is ${cur.status === 'working' ? 'already being worked on by another run' : `already ${cur.status}`}. Leave it.`); process.exit(4); }
    }
    const item = setStatus(dir, opt(verb), verb === 'take' ? 'working' : verb === 'done' ? 'done' : verb === 'browser' ? 'browser' : 'failed', opt('note') || '');
    if (!item) { console.error(`act: no item ${opt(verb)}`); process.exit(1); }
    if (verb === 'done' && a.includes('--sent')) {
      const w = opt('sent');
      if (w && Number.isNaN(Date.parse(w))) console.error(`Warning: "${w}" is not a time; the time now is kept as the send time.`);
      // No answer on the card means no sent time can be kept, so the board's guard against sending twice cannot see it.
      if (!markSent(dir, item.card, w)) console.error(`Warning: card ${item.card} has no answer, so its send time was not recorded. Check the card on the board.`);
    }
    console.log(`${item.id}: ${item.status}`);
  }
}
