import { execFile } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

export const addressOk = (t) => typeof t === 'string' && (/^(?!-)[^\s@"\\]{1,64}@[^\s@"\\]{1,190}\.[A-Za-z]{2,24}$/.test(t) || /^\+?[0-9][0-9 ()-]{6,19}$/.test(t));
const RUN_NAMES = { apply: 'Apply', queued: 'Apply', seek: 'Country Scout', search: 'Country Scout', wellfound: 'Company Scout', sites: 'Company Scout', linkedin: 'LinkedIn Scout', x: 'Bookmark Reader', bookmarks: 'Bookmark Reader', feeds: 'Feed Reader', skipped: 'Day Wrap-up', wrapup: 'Day Wrap-up', act: 'Act Now', review: 'Reviewer' };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Send one iMessage through the Messages app. The address and text go as arguments, never inside the script. */
export function sendIMessage(to, text) {
  return new Promise((resolve) => {
    if (!addressOk(to)) return resolve({ ok: false, error: 'not an Apple ID email or phone number' });
    if (process.env.GRIND_PHONE_LOG) { appendFileSync(process.env.GRIND_PHONE_LOG, `${to}\t${clip(text, 900)}\n`); return resolve({ ok: true }); }   // the board's own checks: written down, never sent
    const script = ['on run argv', 'tell application "Messages"', 'set s to 1st account whose service type = iMessage',
      'send (item 2 of argv) to participant (item 1 of argv) of s', 'end tell', 'end run'];
    execFile('/usr/bin/osascript', [...script.flatMap((l) => ['-e', l]), '--', to, clip(text, 900)], { timeout: 30000 }, (err, out, errText) =>
      resolve(err ? { ok: false, error: clip(errText || err.message, 200) || 'Messages did not send it' } : { ok: true }));
  });
}

/** What to send now, given the sources and what was sent. Pure: returns { messages, sent }. */
export function phoneDue({ activity: a0 = [], codes: c0 = [], verdicts: v0 = [], runLines: r0 = [], sent = {}, now = Date.now() }) {
  const arr = (x) => (Array.isArray(x) ? x : []), activity = arr(a0), codes = arr(c0), verdicts = arr(v0), runLines = arr(r0);
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}), base = obj(sent);
  const s = { ...base, ids: { ...obj(base.ids) }, last: Number(base.last) || 0, day: String(base.day || ''), count: Number(base.count) || 0, runAt: { ...obj(base.runAt) } }, day = new Date(now).toISOString().slice(0, 10), keys = new Set(Object.keys(s.ids));
  if (s.day !== day) { s.day = day; s.count = 0; }
  const urgent = [], codesDue = [], needs = [], seen = new Set(), mark = (k) => { s.ids[k] = now; };
  // The code itself never goes, even inside a company name: a name that holds it (letters and digits only, any case, any
  // spacing) is not used at all, and any run of four or more digits is dropped, before the name is cut to length.
  const alnum = (t) => String(t || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');   // NFKC: full-width digits count as digits
  const DIGITS = /\p{Nd}(?:[\s.-]*\p{Nd}){3,}/gu, codesAll = codes.map((c) => alnum(c?.code)).filter((c) => c.length >= 3);
  const noCode = (c) => { const full = String(c?.company || ''), code = alnum(c?.code); if (code.length >= 3 && alnum(full).includes(code)) return 'a company'; return clip(full.normalize('NFKC').replace(DIGITS, '').replace(/[:\s-]+$/, ''), 60) || 'a company'; };
  for (const c of codes) {
    const k = `code|${c?.company}|${c?.received}`; seen.add(k);
    if (c && !keys.has(k) && !/used|expired/i.test(String(c.status || ''))) codesDue.push({ k, who: noCode(c) });
  }
  for (const v of verdicts) {
    const k = `mail|${v?.messageId}`; if (v?.messageId) seen.add(k);
    if (v?.messageId && !keys.has(k) && ['interview', 'assessment', 'offer', 'unclear'].includes(v.kind)) urgent.push({ k, rank: v.kind === 'offer' ? 0 : v.kind === 'interview' ? 1 : 2, text: v.kind === 'unclear' ? `Grind: ${clip(v.company, 60)} wrote to you, and Grind could not tell what the email asks. Open Grind to read it.` : `Grind: ${clip(v.company, 60)} ${v.asks && v.kind !== 'offer' ? `asks you to ${clip(v.asks, 90)}` : `replied. It is ${v.kind === 'offer' ? 'an offer' : `an ${v.kind} invite`}`}. Open Grind.` });
  }
  for (const l of runLines) {
    const m = /^(\S+ \S+) end kind=(--[\w-]+) pid=(\d+).* exit=(\d+)/.exec(l); if (!m || ['0', '3', '143'].includes(m[4])) continue;   // 3: deferred; 143: stopped on purpose
    const k = `run|${m[3]}|${m[1]}`, kind = m[2].replace(/^--/, ''); seen.add(k); if (keys.has(k)) continue;
    if (now - (s.runAt[kind] || 0) < 2 * 3600e3 || urgent.some((x) => x.kind === kind)) { mark(k); continue; }   // a run that keeps failing as it retries: one message per kind every two hours
    urgent.push({ k, kind, rank: 3, text: `Grind: the ${RUN_NAMES[kind] || kind} run failed (exit ${m[4]}). It tries again on its own; Grind's Activity log has the details.` });
  }
  // A 'needs' line about a code (the inbox watcher writes one per code) never carries the code either: a line that holds
  // a known code is replaced, and a line about a code loses its runs of four or more digits.
  const hideCode = (t) => { const n = String(t || '').normalize('NFKC'); if (codesAll.some((c) => alnum(n).includes(c))) return 'A company emailed a verification code. Open Grind to see it.'; return /code|verification|one-time|otp/i.test(n) ? n.replace(DIGITS, '') : n; };
  for (const a of activity) {
    const k = `needs|${a?.at}|${clip(a?.text, 80)}`; if (a?.kind === 'needs') seen.add(k);
    if (a?.kind === 'needs' && !keys.has(k)) needs.push({ k, text: clip(hideCode(a.text), 90) });
  }
  if (!s.started) { for (const x of [...urgent, ...codesDue, ...needs]) mark(x.k); s.started = now; return { messages: [], sent: s }; }   // first switch-on: nothing old
  const messages = [];
  if (codesDue.length) { const who = [...new Set(codesDue.map((x) => x.who))]; urgent.push({ rank: 2, ks: codesDue.map((x) => x.k), text: who.length === 1 && codesDue.length === 1 ? `Grind: an emailed code from ${who[0]} is waiting. Open Grind to see it.` : `Grind: ${codesDue.length} emailed codes are waiting (${who.slice(0, 3).join(', ')}${who.length > 3 ? ` and ${who.length - 3} more` : ''}). Open Grind to see them.` }); }
  urgent.sort((a, b) => a.rank - b.rank);   // offers, then interviews, then assessments and codes, then failed runs
  // 30 a day in all, and the last of them are kept for what matters most: things waiting stop at 20, codes and failed
  // runs at 26, offers and interviews can use all 30.
  const CAP = [30, 30, 26, 26];
  for (const x of urgent.slice(0, 5)) { if (s.count >= (CAP[x.rank] ?? 26)) continue; messages.push(x.text); for (const k of x.ks || [x.k]) mark(k); s.count++; if (x.kind) s.runAt[x.kind] = now; }
  if (needs.length && now - (s.last || 0) >= 15 * 60e3 && s.count < 20) {
    messages.push(`Grind: ${needs.length === 1 ? 'one thing needs' : `${needs.length} things need`} you: ${needs.slice(0, 3).map((x) => x.text).join('; ')}${needs.length > 3 ? `; and ${needs.length - 3} more` : ''}.`);
    for (const x of needs) mark(x.k); s.count++; s.last = now;
  }
  // Keep the record small, but forget an item only once it has left its source and 30 days have passed. A source that
  // came back empty (a file being rewritten, a read that failed) forgets nothing of its kind.
  const has = { code: codes.length > 0, mail: verdicts.length > 0, run: runLines.length > 0, needs: activity.length > 0 };
  for (const [k, t] of Object.entries(s.ids)) if (has[k.split('|')[0]] && !seen.has(k) && now - Number(t) > 30 * 86400e3) delete s.ids[k];
  return { messages, sent: s };
}

export const lastLines = (file, n = 200) => { try { return readFileSync(file, 'utf8').split('\n').slice(-n); } catch { return []; } };
