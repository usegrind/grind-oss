import { execFile } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const run = (lines, args, timeout = 30000) => new Promise((resolve) => {
  execFile('/usr/bin/osascript', [...lines.flatMap((l) => ['-e', l]), '--', ...args.map(String)], { timeout }, (err, out, errText) =>
    resolve(err ? { ok: false, error: String(errText || err.message).replace(/\s+/g, ' ').trim().slice(0, 200) || 'Calendar did not answer' } : { ok: true, out: String(out).trim() }));
});

/** The calendars the person can write to, by name. macOS asks once to allow Grind to use Calendar. */
export async function listCalendars() {
  if (process.env.GRIND_CALENDAR_LOG) return { ok: true, calendars: ['Home', 'Work', 'Google: me@example.test'] };
  const r = await run(['tell application "Calendar"', 'set out to ""', 'repeat with c in (calendars whose writable is true)', 'set out to out & (name of c) & linefeed', 'end repeat', 'return out', 'end tell'], []);
  return r.ok ? { ok: true, calendars: [...new Set(r.out.split('\n').map((x) => x.trim()).filter(Boolean))].slice(0, 60) } : r;
}

/** When an interview is, for its calendar event: { start, end, allDay, label } in local time, or null. Pure. */
const TIMED = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/;
const timed = (t) => { if (!TIMED.test(t)) return null; const d = new Date(t.replace(' ', 'T')); return isNaN(d) ? null : d; };
export function eventOf(iv) {
  const at = String(iv?.at || '').trim(), closes = String(iv?.closes || '').trim();
  const s = timed(at); if (s) return { start: s, end: new Date(s.getTime() + 60 * 60e3), allDay: false, label: 'interview' };
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(at);
  if (m) { const [y, mo, d] = m.slice(1).map(Number), day = new Date(y, mo - 1, d); if (day.getFullYear() === y && day.getMonth() === mo - 1 && day.getDate() === d) return { start: day, end: new Date(y, mo - 1, d + 1), allDay: true, label: 'interview' }; return null; }   // a day that does not exist (13-45, 31 Feb) is no date; the end is the next midnight, whatever the clocks do
  const e = timed(closes); if (e) return { start: new Date(e.getTime() - 30 * 60e3), end: e, allDay: false, label: 'closes' };
  return null;
}

const parts = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
/** Add one event to the named calendar. Returns { ok, uid } or { ok: false, error }. */
export async function addEvent(calendar, title, ev, notes = '') {
  const t = String(title).replace(/\s+/g, ' ').slice(0, 200), n = String(notes).slice(0, 2000), c = String(calendar).slice(0, 200);
  if (process.env.GRIND_CALENDAR_LOG) { appendFileSync(process.env.GRIND_CALENDAR_LOG, `${c}\t${t}\t${ev.start.toISOString()}\t${ev.end.toISOString()}\t${ev.allDay}\n`); return { ok: true, uid: `test-${Date.now()}` }; }
  const date = (i) => [`set d${i} to current date`, `set day of d${i} to 1`, `set year of d${i} to (item ${i * 5 + 4} of argv as integer)`, `set month of d${i} to (item ${i * 5 + 5} of argv as integer)`, `set day of d${i} to (item ${i * 5 + 6} of argv as integer)`, `set hours of d${i} to (item ${i * 5 + 7} of argv as integer)`, `set minutes of d${i} to (item ${i * 5 + 8} of argv as integer)`, `set seconds of d${i} to 0`];
  const lines = ['on run argv', ...date(0), ...date(1), 'tell application "Calendar"', 'tell calendar (item 1 of argv)',
    'set e to make new event with properties {summary:(item 2 of argv), description:(item 3 of argv), start date:d0, end date:d1, allday event:((item 14 of argv) is "true")}',
    'return uid of e', 'end tell', 'end tell', 'end run'];
  const r = await run(lines, [c, t, n, ...parts(ev.start), ...parts(ev.end), ev.allDay ? 'true' : 'false']);
  return r.ok ? { ok: true, uid: r.out } : r;
}

/** Move an event Grind added (by its uid) to a new time. Returns { ok } or { ok: false, error } (deleted: add it again). */
export async function moveEvent(calendar, uid, ev) {
  const c = String(calendar).slice(0, 200), u = String(uid).slice(0, 300);
  if (process.env.GRIND_CALENDAR_LOG) { appendFileSync(process.env.GRIND_CALENDAR_LOG, `move\t${c}\t${u}\t${ev.start.toISOString()}\t${ev.end.toISOString()}\t${ev.allDay}\n`); return /^test-/.test(u) ? { ok: true } : { ok: false, error: 'no such event' }; }
  const date = (i) => [`set d${i} to current date`, `set day of d${i} to 1`, `set year of d${i} to (item ${i * 5 + 3} of argv as integer)`, `set month of d${i} to (item ${i * 5 + 4} of argv as integer)`, `set day of d${i} to (item ${i * 5 + 5} of argv as integer)`, `set hours of d${i} to (item ${i * 5 + 6} of argv as integer)`, `set minutes of d${i} to (item ${i * 5 + 7} of argv as integer)`, `set seconds of d${i} to 0`];
  const lines = ['on run argv', ...date(0), ...date(1), 'tell application "Calendar"', 'tell calendar (item 1 of argv)',
    'set e to first event whose uid is (item 2 of argv)', 'set start date of e to d0', 'set end date of e to d1', 'set allday event of e to ((item 13 of argv) is "true")', 'end tell', 'end tell', 'end run'];
  return run(lines, [c, u, ...parts(ev.start), ...parts(ev.end), ev.allDay ? 'true' : 'false']);
}

/**
 * Whether runs that need the browser should wait: a timed interview starts within `lead` minutes (30, plus how long a
 * run of that kind usually takes, so one that starts now is done before the half hour) or is on, counting half an hour
 * past its hour for a panel that runs long. Returns { iv, until } or null. Pure.
 */
export function interviewNow(interviews, now = Date.now(), lead = 30) {
  for (const iv of interviews || []) {
    const e = eventOf(iv); if (!e || e.allDay || e.label !== 'interview') continue;
    const until = e.end.getTime() + 30 * 60e3;
    if (now >= e.start.getTime() - Math.max(30, lead) * 60e3 && now <= until) return { iv, until };
  }
  return null;
}

const self = (() => { try { return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1] || ''); } catch { return false; } })();
if (self && process.argv.includes('--busy')) {
  const i = process.argv.indexOf('--dir'), dir = i > 0 ? process.argv[i + 1] : '';
  let ivs = []; try { ivs = JSON.parse(readFileSync(path.join(dir, 'interviews.json'), 'utf8')).interviews || []; } catch {}
  const li = process.argv.indexOf('--lead'), lead = li > 0 ? Math.min(240, Math.max(30, Number(process.argv[li + 1]) || 30)) : 30;
  const hit = interviewNow(ivs, Date.now(), lead);
  if (!hit) process.exit(1);
  const { iv } = hit, end = new Date(hit.until);
  const who = String(iv.company || '').replace(/[^\p{L}\p{N} .,&'()-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'a company';   // it ends up in a notification's AppleScript: no quotes, no backslashes
  console.log(`${Math.ceil(hit.until / 1000)}\t${who} until ${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`);
  process.exit(0);
}
