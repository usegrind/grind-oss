// node scripts/calendar.test.mjs : when an interview's event is, and when runs wait for it. Nothing reaches Calendar.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addEvent, eventOf, interviewNow, listCalendars, moveEvent } from './calendar.mjs';

let n = 0; const ok = (c, w) => { if (!c) throw new Error(`FAIL: ${w}`); n++; };
const tmp = mkdtempSync(path.join(tmpdir(), 'grind-cal-'));
try {
  const live = eventOf({ at: '2026-11-26T14:00:00Z' });
  ok(live && !live.allDay && live.label === 'interview' && live.end - live.start === 3600e3, 'a timed interview is a one-hour event');
  const day = eventOf({ at: '2026-11-26' });
  ok(day && day.allDay && day.end - day.start === 86400e3, 'an interview with a date only is an all-day event');
  const rec = eventOf({ at: '', closes: '2026-11-24T23:00:00Z' });
  ok(rec && rec.label === 'closes' && rec.end.toISOString() === '2026-11-24T23:00:00.000Z' && rec.end - rec.start === 30 * 60e3, 'a recorded interview is the half hour before it closes');
  ok(eventOf({ at: 'next week' }) === null && eventOf({}) === null, 'no date, no event');
  ok(eventOf({ at: '2026-13-45' }) === null && eventOf({ at: '2026-02-31' }) === null, 'a day that does not exist is no date (no error, no 3 March)');
  const sp = eventOf({ at: '2026-11-26 14:00' }); ok(sp && !sp.allDay && sp.start.getTime() === new Date('2026-11-26T14:00').getTime(), 'a time written with a space counts, as the page shows it');
  const dst = eventOf({ at: '2026-03-29' }); ok(dst.end.getDate() === 30 && dst.end.getHours() === 0 && dst.end.getMinutes() === 0, 'an all-day event ends at the next midnight, even across a clock change');

  const t = Date.parse('2026-11-26T14:00:00Z'), ivs = [{ id: 'a', at: '2026-11-26T14:00:00Z' }, { id: 'b', at: '2026-11-26' }, { id: 'c', closes: '2026-11-26T14:10:00Z' }];
  ok(interviewNow(ivs, t - 31 * 60e3) === null && interviewNow(ivs, t - 29 * 60e3)?.iv.id === 'a', 'runs wait from 30 minutes before a timed interview');
  ok(interviewNow(ivs, t - 100 * 60e3, 110)?.iv.id === 'a' && interviewNow(ivs, t - 100 * 60e3, 60) === null, 'a long kind of run waits from further ahead (its lead)');
  ok(interviewNow(ivs, t + 89 * 60e3)?.until === t + 90 * 60e3 && interviewNow(ivs, t + 91 * 60e3) === null, 'and goes again half an hour after the interview\'s hour, for a panel that runs long');
  ok(interviewNow([ivs[1], ivs[2]], t) === null, 'an all-day date or a recorded interview never holds runs');

  process.env.GRIND_CALENDAR_LOG = path.join(tmp, 'cal.log');
  ok((await listCalendars()).calendars.includes('Work'), 'the test calendars stand in for the Mac\'s');
  const r = await addEvent('Work', 'Interview:\n Acme', live, 'notes');
  ok(r.ok && readFileSync(process.env.GRIND_CALENDAR_LOG, 'utf8') === 'Work\tInterview: Acme\t2026-11-26T14:00:00.000Z\t2026-11-26T15:00:00.000Z\tfalse\n', 'with GRIND_CALENDAR_LOG an event is written to the file, never to Calendar');
  ok((await moveEvent('Work', r.uid, eventOf({ at: '2026-11-28T10:00:00Z' }))).ok && !(await moveEvent('Work', 'deleted-uid', live)).ok && /^move\tWork\t/m.test(readFileSync(process.env.GRIND_CALENDAR_LOG, 'utf8')), 'moving an event is written to the file too; an unknown event cannot be moved');

  const cli = fileURLToPath(new URL('./calendar.mjs', import.meta.url)), busy = (dir) => { try { return { code: 0, out: execFileSync(process.execPath, [cli, '--busy', '--dir', dir], { encoding: 'utf8' }).trim() }; } catch (e) { return { code: e.status }; } };
  writeFileSync(path.join(tmp, 'interviews.json'), JSON.stringify({ interviews: [{ id: 'x', company: 'Northwind', at: new Date(Date.now() + 10 * 60e3).toISOString() }] }));
  const b = busy(tmp), [endAt, said] = (b.out || '').split('\t'); ok(b.code === 0 && /^Northwind until \d\d:\d\d$/.test(said) && Math.abs(Number(endAt) * 1000 - (Date.now() + 100 * 60e3)) < 5000, '--busy prints when the wait ends and names the interview, exit 0');
  writeFileSync(path.join(tmp, 'interviews.json'), JSON.stringify({ interviews: [{ id: 'y', company: 'Evil" & do shell script "x\\', at: new Date(Date.now() + 10 * 60e3).toISOString() }] }));
  const e = busy(tmp); ok(e.code === 0 && !/["\\]/.test(e.out) && /^\d+\tEvil & do shell script x until/.test(e.out), 'a company name loses quotes and backslashes before it reaches a notification');
  writeFileSync(path.join(tmp, 'interviews.json'), '{ broken');
  ok(busy(tmp).code === 1 && busy(path.join(tmp, 'missing')).code === 1, '--busy exits 1 with no interview, a broken file or no folder');
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(`${n} checks pass`);
