import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setting } from './profile-config.mjs';

const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 ? argv[i + 1] : d; };
const has = (n) => argv.includes(`--${n}`);
const ws = path.resolve(arg('workspace', process.cwd()));
// Who the held roles wait on, in the report and in "skipped by <name>" answers (profile/config.json identity.short_name).
const WHO = setting(ws, 'identity.short_name', 'the person');
const SKIP_ANSWER = new RegExp(String.raw`\b(skip|drop) (it|this one|them)\b|: skip\b|skip(ped)? (on|by) ` + WHO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const DAYS = Number(arg('days', 14));
const WINDOW = Number(arg('window', 30)); // application window in days
const SEARCH = path.join(ws, 'applications', '_search');
const QFILE = path.join(SEARCH, 'x-queue.json');
const today = new Date().toLocaleDateString('en-CA');
const now = new Date();

// ---------------------------------------------------------------- helpers
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [h, ...rest] = rows;
  return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k.trim(), (r[i] ?? '').trim()])));
}
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const normUrl = (u) => String(u || '').trim().replace(/[)>.,;:'"`*]+$/, '').replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
// One key per posting whatever form its link takes: the posting id when there is one (Ashby and Lever ids, Greenhouse
// gh_jid or job number, Workday R-numbers), otherwise the address without query, trailing /apply or /application.
const norm = (u) => {
  const s = String(u || ''); if (!s.trim()) return '';
  const id = s.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] || s.match(/gh_jid=(\d{6,})/)?.[1]
    || s.match(/\/jobs?\/(\d{6,})/)?.[1] || s.match(/_(R-?\d{5,})/i)?.[1] || s.match(/\/(\d{7,})(?:[/?#]|$)/)?.[1];
  return id ? `id:${id.toLowerCase()}` : normUrl(s).replace(/\/(apply|application)$/, '');
};
const nameKey = (s) => String(s || '').toLowerCase().replace(/\b(inc|ltd|llc|gmbh|plc|group|labs?|technologies|the)\b/g, '').replace(/[^a-z0-9]+/g, '');
const URL_RE = /https?:\/\/[^\s)>\]"'`|]+/g;
// Links that are postings or application forms, not profiles, posts or sources.
const JOBLINK = /(greenhouse|ashbyhq|lever\.co|workable|smartrecruiters|myworkdayjobs|icims|breezy|teamtailor|recruitee|personio|bamboohr|gem\.com|seek\.com|wellfound\.com\/jobs|dribbble\.com\/jobs|weworkremotely|careers|jobs|job\/|apply)/i;
const LABEL = /^(?:[-*|\s]*)(?:(?:not prepared|held|skipped|skip|waiting|later|added|sent|applied)[^:]{0,40}:\s*)?/i;
const whoFrom = (text) => {
  const bold = [...String(text).matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1].trim()).find((b) => /^[^,:]{2,40},\s*\S/.test(b) && !/^(ANSWERED|DECIDED)/.test(b));
  const plain = bold || String(text).replace(LABEL, '').match(/^([^,|:(]{2,40}),\s*([^(|:]{2,90}?)\s*(?:[(:|]|https?:|$)/)?.slice(1).join(', ');
  const [company = '', ...t] = String(plain || '').split(/,\s*/);
  return { company: company.replace(LABEL, '').trim(), title: t.join(', ').replace(/\s*\(.*$/, '').trim() };
};
const daysAgo = (d) => Math.floor((now - new Date(d)) / 86400000);

// ---------------------------------------------------------------- what was sent
const outcomes = parseCsv(read(path.join(ws, 'profile', 'outcomes.csv')));
const tracker = parseCsv(read(path.join(ws, 'tracker.csv')));
const sentIds = new Set(outcomes.map((o) => o.id));
const SENT = /^(applied|rejected|sent|withdrawn|received|interview|offer|declined|contract)/i;
const sentUrls = new Set(tracker.filter((t) => SENT.test(t.Status || '')).map((t) => norm(t['Link to posting'])).filter(Boolean));
const sentPairs = new Set([...tracker.filter((t) => SENT.test(t.Status || '')).map((t) => nameKey(t.Company) + '|' + nameKey(t['Role title'])),
  ...outcomes.map((o) => nameKey(o.company) + '|' + nameKey(o.role))]);

// ---------------------------------------------------------------- the queue
const raw = existsSync(QFILE) ? JSON.parse(read(QFILE)) : { roles: [] };
const queue = Array.isArray(raw) ? raw : raw.roles;
const urlsOf = (e) => [e.posting_url, e.post_url, e.url, e.company_site].map(norm).filter(Boolean);
const byUrl = new Map();
for (const e of queue) for (const u of urlsOf(e)) if (!byUrl.has(u)) byUrl.set(u, e);
const isSent = ({ url, folder, company, title }) => (folder && sentIds.has(folder)) || (url && sentUrls.has(norm(url)))
  || (company && title && sentPairs.has(nameKey(company) + '|' + nameKey(title)))
  || (url && /^applied/i.test(byUrl.get(norm(url))?.status || ''));
const changes = { released: [], added: [], recorded: [], folders: [] };
const add = (entry, list) => { entry.seen_at ||= now.toISOString().slice(0, 16); entry.source ||= 'leftovers sweep'; queue.push(entry);
  for (const u of urlsOf(entry)) byUrl.set(u, entry); list.push(entry); };

// Days left in the application window, from the newest search results that list the role.
const published = new Map();
for (const f of readdirSync(SEARCH).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().slice(-7)) {
  try { for (const r of JSON.parse(read(path.join(SEARCH, f))).roles || []) if (r.url && r.published) published.set(norm(r.url), r.published); } catch { /* a bad file is skipped */ }
}
const daysLeft = (e) => { const p = urlsOf(e).map((u) => published.get(u)).find(Boolean) || e.posted || e.published;
  const t = p && Date.parse(p); return t ? WINDOW - Math.floor((now - t) / 86400000) : null; };

// ---------------------------------------------------------------- recent notes
const recent = readdirSync(SEARCH).filter((f) => /^\d{4}-\d{2}-\d{2}-(questions|daily-report|ranking)\.md$/.test(f) && daysAgo(f.slice(0, 10)) <= DAYS).sort();

// 1. Answered questions release their roles.
for (const f of recent.filter((x) => x.includes('questions'))) {
  const items = read(path.join(SEARCH, f)).split(/\n(?=\s*\d+[a-z]?\.\s)/);
  for (const item of items) {
    if (!/\*\*\s*(ANSWERED|DECIDED)/.test(item)) continue;
    if (SKIP_ANSWER.test(item.split('\n')[0])) continue; // answered "skip"
    for (const line of item.split('\n')) {
      for (const u of (line.match(URL_RE) || []).filter((x) => JOBLINK.test(x))) {
        if (isSent({ url: u })) continue;
        const e = byUrl.get(norm(u));
        const who = whoFrom(line).company ? whoFrom(line) : whoFrom(item.split('\n')[0].replace(/\*\*\s*(ANSWERED|DECIDED)[^*]*\*\*/, ''));
        if (e) {
          // Once only: if a run holds it again after the answer, that newer reason stands (no release loop).
          if (/^(held|later)/i.test(e.status || '') && !e.released_by_sweep) { e.status = 'new'; e.released_by_sweep = today; e.note = `${e.note ? e.note + ' ' : ''}Released by the leftovers sweep ${today}: answered in ${f}.`; changes.released.push(e); }
        } else {
          add({ company: who.company, title: who.title, posting_url: u, status: 'new', note: `Answered in ${f}; was never queued (leftovers sweep ${today}).` }, changes.added);
        }
      }
    }
  }
}

// 2. "Later" in prose becomes "later" in the queue.
const LATER = /later run|left for (a )?later|not prepared|carr(y|ied) over|next run|for the next run|not screened further|further today|tomorrow's run/i;
const SKIPLINE = /\bskip(ped)?\b|not applied|held back/i;
const proseSkip = new Map(); // posting key -> recorded status, from reports, questions files, the backlog and folder notes
const HELDLINE = /\bheld\b|waiting on|needs (you|his|her|them)|your (own )?words|questions file|ask(ing)? (you|them)|only you|account/i;
for (const f of recent.filter((x) => x.includes('questions'))) {
  for (const item of read(path.join(SEARCH, f)).split(/\n(?=\s*\d+[a-z]?\.\s)/)) {
    if (/\*\*\s*(ANSWERED|DECIDED)/.test(item)) continue;
    for (const u of (item.match(URL_RE) || []).filter((x) => JOBLINK.test(x))) if (!proseSkip.has(norm(u))) proseSkip.set(norm(u), `held: waiting on ${WHO}, ${f} (${item.split('\n')[0].replace(/\*\*/g, '').trim().slice(0, 160)})`);
  }
}
try {
  const back = JSON.parse(read(path.join(SEARCH, 'backlog.json')));
  for (const r of back.roles || []) for (const u of [r.url, r.posting_url, r.link].filter(Boolean)) if (r.status && !/^new$/i.test(r.status) && !proseSkip.has(norm(u))) proseSkip.set(norm(u), `${r.status.slice(0, 200)} (backlog.json)`);
} catch { /* no backlog */ }
for (const f of recent.filter((x) => !x.includes('questions'))) {
  for (const line of read(path.join(SEARCH, f)).split('\n')) {
    const urls = (line.match(URL_RE) || []).filter((x) => JOBLINK.test(x));
    if (!urls.length) continue;
    if (LATER.test(line)) {
      for (const u of urls) {
        if (isSent({ url: u }) || byUrl.has(norm(u))) continue;
        const w = whoFrom(line.replace(/^\|\s*[^|]*\|\s*/, ''));
        add({ company: w.company, title: w.title, posting_url: u, status: 'later',
          note: `"${line.trim().slice(0, 300)}" (${f}); only written in prose until the leftovers sweep, ${today}.` }, changes.added);
      }
    } else if (SKIPLINE.test(line) || HELDLINE.test(line)) for (const u of urls) if (!proseSkip.has(norm(u)))
      proseSkip.set(norm(u), `${SKIPLINE.test(line) && !HELDLINE.test(line) ? 'skipped' : 'held'}: ${line.trim().replace(/^[-*|\s]+/, '').slice(0, 220)} (${f})`);
  }
}

// 3. Role folders with no outcome get a status.
const appsDir = path.join(ws, 'applications');
for (const d of readdirSync(appsDir).sort()) {
  const dir = path.join(appsDir, d);
  if (/^[_.]/.test(d) || !statSync(dir).isDirectory() || sentIds.has(d)) continue;
  const files = readdirSync(dir);
  const text = ['job-description.md', 'notes.md', 'posting.md'].map((f) => read(path.join(dir, f))).join('\n');
  const url = (text.match(URL_RE) || []).find((x) => JOBLINK.test(x));
  const title = (text.match(/^#\s*(.+)$/m) || [])[1] || '';
  const [company, ...t] = title.split(/,\s*/);
  if (isSent({ url, folder: d, company, title: t.join(', ') })) continue;
  const e = (url && byUrl.get(norm(url))) || queue.find((q) => q.folder === d);
  if (e) { e.folder ||= d; continue; }
  const noted = read(path.join(dir, 'notes.md')).split('\n').reverse().find((l) => /\b(held|skipped|skip|not applied|not sent|waiting|withdrawn|closed|drop(ped)?)\b/i.test(l));
  const why = (url && proseSkip.get(norm(url))) || (noted && `${/skip|drop|closed|withdrawn/i.test(noted) && !/held|waiting/i.test(noted) ? 'skipped' : 'held'}: ${noted.replace(/^[-*\s]+/, '').slice(0, 220)} (applications/${d}/notes.md)`);
  const stage = files.includes('form-answers-submitted.md') ? 'answers saved' : files.includes('upload-check.md') ? 'CV and letter staged'
    : files.includes('cover-letter.md') ? 'letter written' : files.includes('keywords.txt') ? 'CV keywords written' : 'posting saved';
  if (why) add({ company: company.trim(), title: t.join(', ').trim(), posting_url: url, folder: d, status: why }, changes.recorded);
  else add({ company: company.trim() || d, title: t.join(', ').trim(), posting_url: url || '', folder: d, status: 'later',
    note: `Folder ${d} (${stage}) has no outcome and no recorded reason${url ? '' : ', and no posting link: find it from the company'}; found by the leftovers sweep, ${today}.` }, changes.folders);
}

const held = queue.filter((e) => /^held/i.test(e.status || '')).map((e) => ({ e, left: daysLeft(e), waited: e.seen_at ? daysAgo(e.seen_at) : null }));
const expiring = held.filter((h) => h.left !== null && h.left <= 2);
const rejected = outcomes.filter((o) => o.outcome === 'rejected').map((o) => o.company);
const checkSkips = queue.filter((e) => /^skipped/i.test(e.status || '') && /reject/i.test(e.status)).filter((e) => {
  const named = rejected.filter((c) => nameKey(c) && e.status.toLowerCase().includes(c.toLowerCase()));
  return named.length && !named.some((c) => nameKey(c) === nameKey(e.company));
});
const carry = queue.filter((e) => /^later/i.test(e.status || '') || (/^new$/i.test(e.status || '') && e.seen_at && daysAgo(e.seen_at) >= 1));

// ---------------------------------------------------------------- report
const line = (e, extra = '') => `- ${e.company || '?'}, ${e.title || '?'}: ${e.posting_url || e.post_url || '(no link)'}${extra}`;
const out = [`# Leftovers, ${today} ${now.toTimeString().slice(0, 5)}`, '',
  `Carry-overs for this run: ${carry.length}. Released after an answer: ${changes.released.length}. Added from notes: ${changes.added.length}. Folders given a status: ${changes.folders.length + changes.recorded.length}. Held on ${WHO}: ${held.length} (${expiring.length} leave the window within 2 days). Skips to check: ${checkSkips.length}.`, '',
  '## Take these first (status "later", or "new" for a day or more)', ...carry.map((e) => line(e, daysLeft(e) !== null ? ` (${daysLeft(e)} days left)` : '')), '',
  `## Released after ${WHO} answered`, ...changes.released.map((e) => line(e)), '',
  '## Added: written down but never queued', ...changes.added.map((e) => line(e, ` (${e.status})`)), '',
  '## Role folders that stopped with no record', ...changes.folders.map((e) => line(e, ` (${e.folder})`)), ...changes.recorded.map((e) => line(e, ` (${e.folder}: ${e.status.slice(0, 120)})`)), '',
  `## Held on ${WHO}`, ...held.sort((a, b) => (a.left ?? 99) - (b.left ?? 99)).map(({ e, left, waited }) => line(e, ` (${left !== null ? `${left} days left` : 'window unknown'}${waited !== null ? `, waiting ${waited} days` : ''}): ${String(e.status).slice(5, 160)}`)), '',
  '## Skips to check (the reason names a different company)', ...checkSkips.map((e) => line(e, `: ${e.status.slice(0, 160)}`)), ''];
const report = out.join('\n');
const summary = out[2];

if (has('write')) {
  writeFileSync(QFILE, `${JSON.stringify(Array.isArray(raw) ? queue : { ...raw, roles: queue }, null, 1)}\n`);
  writeFileSync(path.join(SEARCH, `${today}-leftovers.md`), report);
  console.log(`leftovers: ${summary} Report: applications/_search/${today}-leftovers.md`);
} else console.log(report);
if (has('notify') && expiring.length) {
  const msg = `${expiring.length} held role${expiring.length > 1 ? 's' : ''} leave the ${WINDOW}-day window within 2 days: ${expiring.map(({ e }) => e.company).join(', ')}. They need you.`;
  try { execFileSync('osascript', ['-e', `display notification ${JSON.stringify(msg)} with title "Job applications: waiting on you"`]); } catch { /* no notification is not an error */ }
  try {
    const dir = [process.env.GRIND_BOARD, path.join(process.env.HOME || '', 'Library/Application Support/Grind/answer-board'), path.join(ws, 'answer-board')].find((d) => d && existsSync(d));
    if (dir) {
      const file = path.join(dir, 'activity.json'); let feed = []; try { feed = JSON.parse(readFileSync(file, 'utf8')); } catch { /* new feed */ }
      const day = new Date().toISOString().slice(0, 10);
      if (!feed.some((x) => x.text === msg && String(x.at).slice(0, 10) === day)) {
        feed.unshift({ at: new Date().toISOString(), kind: 'needs', text: msg });
        const tmp = `${file}.tmp-${process.pid}`; writeFileSync(tmp, `${JSON.stringify(feed.slice(0, 300), null, 2)}\n`); renameSync(tmp, file);
      }
    }
  } catch { /* the feed never stops this script */ }
}
