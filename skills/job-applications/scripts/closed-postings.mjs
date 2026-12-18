import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { addressesOf, endsInJob, entriesFor, jobKey, roleKey, sameTitle, words } from './job-address.mjs';
import { postingState } from './posting-state.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const WS = path.resolve(opt('--workspace', '.')), DIR = path.resolve(WS, opt('--dir', 'answer-board')), WRITE = args.includes('--write'), MAX = Number(opt('--max', 40)) || 40, UNTIL = Date.now() + (Number(opt('--minutes', 4)) || 4) * 60e3;
const HOUR = 3600e3, NOW = Date.now(), TODAY = ((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)(new Date());
const read = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')) ?? d; } catch { return d; } };
const save = (f, v, indent) => { const t = `${f}.tmp-${process.pid}`; writeFileSync(t, `${JSON.stringify(v, null, indent)}\n`); renameSync(t, f); };
// Ends by returning, never with process.exit: on a Mac that drops what was printed to another program.
async function main() {
  const Q = read(path.join(DIR, 'questions.json'), null);
  if (!Q) return console.log('closed-postings: no board here');
  const cfg = read(path.join(DIR, 'config.json'), {}), qFile = path.join(WS, cfg.queue || 'applications/_search/x-queue.json'), listOf = (q) => ((cfg.queueList ? q?.[cfg.queueList] : Array.isArray(q) ? q : q?.roles) || []).filter((e) => e && typeof e === 'object');
  const A = read(path.join(DIR, 'answers.json'), {}), seenFile = path.join(DIR, 'postings.json'), seen = read(seenFile, {});
  const said = (a) => !!a && (a.skip || (a.value !== '' && a.value != null && !(Array.isArray(a.value) && !a.value.length)));
  const OVER = /^(applied|sent|skipped|expired|rejected|withdrawn)/i, MINE = /^expired: the job is closed,/;   // MINE: marked by this script
  const address = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && !/(^|\.)(linkedin\.com|lnkd\.in)$/i.test(x.hostname) && x.hostname; } catch { return ''; } };

  const queue = listOf(read(qFile, {})), roles = new Map(), cards = (Q.questions || []).filter(Boolean);
  for (const q of cards) {
    for (const r of (q.roles || []).filter(Boolean)) {
      const es = entriesFor(queue, r), live = es.filter((e) => !OVER.test(String(e.status || ''))), shut = es.filter((e) => MINE.test(String(e.status || '')));
      const ours = live.length ? live : shut; if (said(A[q.id]) && (live.length || !shut.length)) continue;   // answered: only a role this check closed is still looked at
      if (es.length && (!ours.length || es.some((e) => /^(applied|sent)/i.test(String(e.status || ''))))) continue;
      const urls = [...new Map([r.url, ...ours.flatMap(addressesOf)].filter(address).map((u) => [jobKey(u), u])).values()]; if (!urls.length) continue;
      const day = /^\d{4}-\d{2}-\d{2}$/.test(r.closes || '') ? r.closes : Number.isFinite(r.daysLeft) && q.created ? new Date(Date.parse(q.created) + r.daysLeft * 24 * HOUR).toISOString().slice(0, 10) : '';
      const key = roleKey(r); if (!roles.has(key)) roles.set(key, { key, url: r.url, urls, company: r.company, title: r.title, past: !!day && day < TODAY, live: live.length > 0 });
    }
  }
  // Past its day: looked at every day, a first "gone" again after 6 hours. Not past: once in 5 days.
  // Closed: once in 5 days for a month, after everything else; every day while the queue does not say so yet (it could not
  // be read when the job was seen closed, or a run took the role up again).
  const was = (r) => seen[r.key]?.state, shutFor = (s) => NOW - Date.parse(s.since || s.at);
  const due = [...roles.values()].filter((r) => { const s = seen[r.key], age = s ? NOW - Date.parse(s.at) : Infinity; return s?.state === 'closed' ? age >= (r.live ? 20 : 120) * HOUR && shutFor(s) < 30 * 24 * HOUR : !(age < (s?.state === 'closed?' ? 6 : r.past ? 20 : 120) * HOUR); })
    .sort((a, b) => (was(a) === 'closed') - (was(b) === 'closed') || (was(b) === 'closed?') - (was(a) === 'closed?') || b.past - a.past || String(seen[a.key]?.at || '').localeCompare(String(seen[b.key]?.at || ''))).slice(0, MAX);

  const GAP = Number(process.env.GRIND_POSTING_GAP ?? 4000), system = (u) => { const h = new URL(u).hostname.split('.'); return h.slice(-2).join('.'); };
  const lanes = due.reduce((m, r) => m.set(system(r.urls[0]), [...(m.get(system(r.urls[0])) || []), r]), new Map());
  // Is the page at this address about this job alone? Its title is in the address, or the job's number is (at its end, or
  // named after the "?"), and no card or role in the queue has another title there.
  const titles = [...queue.flatMap((e) => addressesOf(e).map((u) => [jobKey(u), e.title])), ...cards.flatMap((q) => (q.roles || []).filter(Boolean).map((r) => [jobKey(r.url), r.title]))].filter(([, t]) => words(t));
  const numbered = (k) => { const [page, more = ''] = k.split('?'); return endsInJob(page) || more.split('&').some((p) => /^(?:#|[^=]*(?:id|job|req|ref|vacan|posi?t|adv|opp|token|career)[^=]*=)[^]*\d/.test(p)); };   // "clientkey=8F3A" is not a job's
  const alone = (u, r) => {
    const k = jobKey(u), n = numbered(k), name = (() => { try { return words(decodeURIComponent(new URL(u).pathname.split('/').filter(Boolean).at(-1) || '')); } catch { return ''; } })(), t = words(String(r.title || '').split(/[(,[]/)[0]);
    return (n || (!!t && name.includes(t)) || (name.includes(' ') && t.includes(name))) && titles.every(([x, other]) => x !== k || sameTitle(other, r.title, n));
  };
  const asked = new Map(), look = (u) => { const k = u.trim(); if (!asked.has(k)) asked.set(k, postingState(u).catch((e) => ({ state: 'unknown', sure: false, why: `could not be read (${e.message})` }))); return asked.get(k); };
  const ask = async (r) => {
    const all = [];
    for (const u of r.urls) {
      const x = await look(u);
      all.push(x.said && !alone(u, r) ? { state: 'unknown', sure: false, why: `${x.why}, which can be about another job` } : x);
    }
    const is = (state, sure) => all.find((x) => x.state === state && (!sure || x.sure));
    return is('open', true) || is('closed', true) || is('open') || is('unknown') || all[0];
  };
  const found = [];
  await Promise.all([...lanes.values()].map(async (lane) => {
    let silent = 0;
    for (const [i, r] of lane.entries()) {
      if (i) await new Promise((ok) => setTimeout(ok, GAP));
      if (silent > 1 || Date.now() > UNTIL) break;
      found.push({ ...r, ...(await ask(r)) });
      silent = found.at(-1).silent ? silent + 1 : 0;
    }
  }));

  const closed = [], back = [];
  for (const f of found) {
    const before = f.live && seen[f.key]?.marked ? undefined : seen[f.key], at = new Date(NOW).toISOString(), over = before?.state === 'closed', again = before?.state === 'closed?' && NOW - Date.parse(before.at) >= 6 * HOUR;
    if (over && f.state !== 'open') { seen[f.key] = { ...before, since: before.since || before.at, at }; if (f.live && f.state === 'closed') closed.push(f); f.still = true; continue; }   // closed stays closed until its job is seen open
    const state = f.state !== 'closed' ? f.state : f.sure || again ? 'closed' : 'closed?';
    seen[f.key] = { at, state, why: f.why, ...(state === 'closed' ? { since: at } : {}) };
    if (state === 'closed') closed.push(f); else if (over) back.push(f);
  }
  const count = (s) => found.filter((f) => !f.still && seen[f.key].state === s).length;
  console.log(`closed-postings: ${found.length} of ${roles.size} looked at: ${count('open')} open, ${count('closed')} closed, ${count('closed?')} look gone (asked again later), ${count('unknown')} could not be told`);
  for (const f of closed) console.log(`  ${WRITE ? 'closed' : 'would close'}: ${f.company}, ${f.title}: ${f.why}`);
  if (!WRITE) return;
  const note = () => save(seenFile, Object.fromEntries(Object.entries(seen).filter(([, s]) => NOW - Date.parse(s?.at) < 60 * 24 * HOUR)), 1);
  if (closed.length + back.length && existsSync(qFile)) {
    const text = readFileSync(qFile, 'utf8'); let all, n = 0, m = 0; try { all = JSON.parse(text); } catch { return console.log('closed-postings: the work queue could not be read, so nothing was written'); }
    const list = listOf(all), entries = (f) => entriesFor(list, f);
    for (const f of closed) for (const e of entries(f)) {
      if (OVER.test(String(e.status || ''))) continue;
      e.note = `${e.note ? `${e.note} | ` : ''}${TODAY}: the job is closed (${f.why}). Status was: ${String(e.status || 'none').slice(0, 160)}`;
      seen[f.key].marked = true;   // a status somebody sets back later starts afresh: it is not closed again on the old word
      e.status_before_closed = e.status || ''; e.status = `expired: the job is closed, ${TODAY} (${f.why})`; n++;
    }
    for (const f of back) for (const e of entries(f)) {
      if (!MINE.test(String(e.status || '')) || typeof e.status_before_closed !== 'string') continue;
      e.status = e.status_before_closed || 'new'; delete e.status_before_closed; e.note = `${e.note ? `${e.note} | ` : ''}${TODAY}: the job is open again (${f.why}).`; m++;
    }
    if (n + m) save(qFile, all, /^[[{]\n {2}\S/.test(text) ? 2 : 1);
    console.log(`closed-postings: ${n} role(s) marked expired in the queue${m ? `, ${m} open again` : ''}`);
  }
  note();
}
await main();
