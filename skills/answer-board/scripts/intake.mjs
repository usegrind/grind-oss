#!/usr/bin/env node
// Answer board intake: turns the person's answers into work.
//
//   node intake.mjs --workspace <dir>                 # dry run: what would be released, skipped and recorded
//   node intake.mjs --workspace <dir> --list-new      # text answers not yet cleaned (for the run to clean)
//   node intake.mjs --workspace <dir> --clean <id> --text "<cleaned>" [--changes "a; b"]
//   node intake.mjs --workspace <dir> --write         # release roles, record answers, mark them used
//   node intake.mjs --workspace <dir> --sync          # refresh status.json (what happened to each role) for the board
//   node intake.mjs --workspace <dir> --done <id> [--note "what was done"] [--sent [<ISO time>]]   # a decision card was acted on;
//                                                                       # --sent: its message went out, confirmed in Sent
//
// A role is released (queue status "new") when every card that lists it is answered, and skipped when any of its
// cards is skipped. Only roles whose queue status starts with "held" are touched. Text answers are recorded in the
// answer bank under "Answer board", using the cleaned text when the run has cleaned it. Config: answer-board/config.json.
import { readFileSync, writeFileSync, renameSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { noteBrowsers } from './browsers.mjs';
import { roleFacts, buildCompanies } from './company-facts.mjs';
import { addressesOf, entriesFor, entriesThere, jobKey, likeIt, roleKey } from './job-address.mjs';

const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 ? argv[i + 1] : d; };
const has = (n) => argv.includes(`--${n}`);
const WS = path.resolve(arg('workspace', '.'));
const DIR = path.resolve(arg('dir', path.join(WS, 'answer-board'))); // --dir: board data outside the workspace (a login item can't read an external drive)
const cfg = { queue: 'applications/_search/x-queue.json', queueList: 'roles', bank: 'profile/answer-bank.md', ...(read(path.join(DIR, 'config.json'), {})) };
const today = new Date().toISOString().slice(0, 10);

function read(p, d) { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } }
function writeAtomic(p, text) { mkdirSync(path.dirname(p), { recursive: true }); const t = `${p}.tmp-${process.pid}`; writeFileSync(t, text); renameSync(t, p); }   // the board's folder may not exist yet in a new workspace
const entriesIn = (q) => { const l = q && (cfg.queueList ? q[cfg.queueList] : q); return Array.isArray(l) ? l.filter((e) => e && typeof e === 'object') : []; };   // an empty line in the queue stops nothing
// The same job queued twice: the entry that says it was applied to speaks for it, then one still being worked on.
const oneOf = (es) => es.find((e) => /^(applied|sent)/i.test(String(e.status || ''))) || es.find((e) => /^(held|new|later)/i.test(String(e.status || ''))) || es[0];
const jobShut = (status) => /^expired: (?:the job is|posting) closed\b/i.test(String(status || ''));   // a role can be expired for another reason (too old to apply to)
const isAnswered = (a) => !!a && (a.skip || (a.value !== '' && a.value != null && !(Array.isArray(a.value) && !a.value.length)));
const show = (v) => Array.isArray(v) ? v.join('; ') : v && typeof v === 'object' ? (v.file || JSON.stringify(v)) : String(v ?? '');

const qfile = path.join(DIR, 'questions.json');
const afile = path.join(DIR, 'answers.json');
const Q = read(qfile, { questions: [] });
const A = read(afile, {});
const textTypes = new Set(['text', undefined, '']);
const optsOf = (q) => (q.type === 'yesno' ? ['Yes', 'No'] : q.options || []);
const ownWords = (q, a = A[q.id]) => {
  if (!['yesno', 'single', 'multi'].includes(q.type) || !isAnswered(a) || a.skip) return '';
  const vals = Array.isArray(a.value) ? a.value : [a.value];
  return vals.filter((v) => !optsOf(q).includes(v)).map(show).join('; ');
};
const toRead = (q) => !q.allowOther && !!ownWords(q) && A[q.id].status !== 'used';

if (has('list-new')) {
  const list = Q.questions.filter((q) => textTypes.has(q.type) && A[q.id] && !A[q.id].skip && typeof A[q.id].value === 'string' && A[q.id].value.trim() && !A[q.id].cleaned && A[q.id].status !== 'used');
  for (const q of list) console.log(`${q.id}\t${q.text}\n${A[q.id].value}\n`);
  if (!list.length) console.log('No new text answers to clean.');
  process.exit(0);
}

if (has('clean')) {
  const id = arg('clean'); const text = arg('text');
  if (!A[id] || !text) { console.error('Need an answered card id and --text.'); process.exit(1); }
  A[id].cleaned = text;
  A[id].cleanedAt = new Date().toISOString();
  A[id].changes = (arg('changes', '') || '').split(';').map((s) => s.trim()).filter(Boolean);
  writeAtomic(afile, JSON.stringify(A, null, 2) + '\n');
  console.log(`Cleaned text saved for ${id}; the board shows it with the changes.`);
  process.exit(0);
}

if (has('done')) {
  const id = arg('done');
  if (!A[id]) { console.error(`No answer for ${id}.`); process.exit(1); }
  A[id].status = 'used'; A[id].usedAt = new Date().toISOString(); A[id].acted = arg('note', '') || A[id].usedAt;
  if (has('sent') && arg('sent', '') && Number.isNaN(Date.parse(arg('sent', '')))) console.error(`Warning: "${arg('sent', '')}" is not a time; the time now is kept as the send time.`);
  if (has('sent')) { const w = arg('sent', ''); A[id].sentAt = w && !Number.isNaN(Date.parse(w)) ? new Date(w).toISOString() : A[id].usedAt; }   // the time it went out: the board never sends it again
  writeAtomic(afile, JSON.stringify(A, null, 2) + '\n');
  (await import('./notify.mjs')).addActivity(DIR, { kind: 'done', text: `${(Q.questions.find((q) => q.id === id)?.text || id).slice(0, 90)}: ${A[id].acted && !/^\d{4}-/.test(A[id].acted) ? A[id].acted : 'acted on'}`, card: id });
  console.log(`Marked ${id} as acted on.`);
  process.exit(0);
}

// Role status and detail for the board: what happened to every role on a card, where it was found, its score, its
// links, and the company's domain (for its logo), read from the queue and the role folders; plus a summary of all
// applications from the outcomes file. The board's server can't read the workspace, so the runs write it here.
const LINKEDIN = /linkedin\.com|\blnkd\.in\b/i;   // in an address, whatever its case; its own short links too
const ATS = /(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workday|linkedin\.com|lnkd\.in|seek\.com|seek\.co\.nz|wellfound\.com|smartrecruiters\.com|workable\.com|recruitee\.com|teamtailor\.com|bamboohr\.com|personio|jobvite\.com|icims\.com|breezy\.hr|rippling|gem\.com|pinpointhq\.com|eightfold\.ai|successfactors|taleo|oraclecloud|applytojob\.com|homerun\.co|join\.com|comeet|dover\.com|uiuxjobsboard\.com|ycombinator\.com|google\.com|x\.com|twitter\.com|elmotalent|pageuppeople|avature|jazzhr|recruitcrm|zohorecruit|freshteam|hibob|trakstar|paylocity|ultipro|adp\.com|indeed\.com|glassdoor)/i;
function regDomain(u) {
  let h; try { h = new URL(u).hostname.toLowerCase(); } catch { return ''; }
  if (ATS.test(h)) return '';
  const parts = h.replace(/^www\./, '').split('.');
  const n = parts.length >= 3 && /^(co|com|org|net|gov|ac|edu)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}
const SOURCES = [
  [/uiuxjobsboard/i, 'uiux', 'UI/UX Jobs Board', 'uiuxjobsboard.com'], [/linkedin/i, 'linkedin', 'LinkedIn', 'linkedin.com'],
  [/seek/i, 'seek', 'SEEK', 'seek.com.au'], [/wellfound|angel/i, 'wellfound', 'Wellfound', 'wellfound.com'],
  [/ycombinator|work at a startup/i, 'yc', 'YC Work at a Startup', 'ycombinator.com'], [/jobbie|docs\.google/i, 'sheet', 'Jobbie sheet', 'sheets.google.com'],
  [/\bx\b|bookmark|twitter/i, 'x', 'X', 'x.com'], [/watch/i, 'watch', 'Watch list', ''], [/company board|npm run find|careers/i, 'boards', 'Company board', ''],
  [/feed/i, 'feeds', 'Job feeds', ''], [/leftover|sweep/i, 'sweep', 'Earlier find', ''],
];
function sourceOf(s) { for (const [re, key, label, domain] of SOURCES) if (re.test(s || '')) return { key, label, domain }; return s ? { key: 'other', label: String(s).replace(/\s*\(.*$/, '').slice(0, 40), domain: '' } : null; }
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows; return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
function readText(p) { try { return readFileSync(p, 'utf8'); } catch { return ''; } }
// Where the person lives (profile/location.json, current.country): a role there needs no visa. Unknown is left unknown.
const HOME_COUNTRY = (() => { try { return JSON.parse(readFileSync(path.join(WS, 'profile', 'location.json'), 'utf8')).current?.country || ''; } catch { return ''; } })();
const slug = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function foldersFor(e, r) {   // the role's working folder: named in the queue, or company-title as the runs name them
  const names = ['role_folder', 'folder', 'applied_folder'].map((k) => e?.[k]).filter(Boolean).map((f) => String(f).replace(/^applications\//, '').replace(/\/$/, ''));
  names.push(slug(`${r.company} ${r.title}`));
  return [...new Set(names)].filter((f) => existsSync(path.join(WS, 'applications', f)));
}
function scoreFor(e, r) {
  if (e?.score != null && e.score !== '') return Number(e.score) || null;
  for (const f of foldersFor(e, r)) {
    const m = readText(path.join(WS, 'applications', f, 'notes.md')).match(/[Ss]core[^0-9\n]{0,25}(\d{1,3})\s*(?:\/\s*100|out of 100)/);
    if (m) return Number(m[1]);
  }
  return null;
}
// A domain counts for a company only when it carries the company's name, so no company shows another's logo
// (Same company only on evidence). company_site is the company's own site, so it is taken as is.
function named(d, r) {
  const name = slug(r.company).replace(/-/g, ''), label = d.split('.')[0].replace(/-/g, '');
  return name.length >= 3 && (label.includes(name.slice(0, 12)) || name.includes(label) && label.length >= 4);
}
// Researched domains:
// <board dir>/company-domains.json maps a company, exactly as named on the board, to the domain whose homepage was
// checked to name it (or a second source), with the evidence. It wins over the guesses below.
const KNOWN = (() => { try { return JSON.parse(readFileSync(path.join(DIR, 'company-domains.json'), 'utf8')); } catch { return {}; } })();
function domainFor(e, r) {
  if (KNOWN[r?.company]?.domain) return KNOWN[r.company].domain;
  if (e?.company_site) { const d = regDomain(/^https?:/.test(e.company_site) ? e.company_site : `https://${e.company_site}`); if (d) return d; }
  for (const k of ['posting_url', 'url', 'applied_url', 'board_url', 'link']) { const d = e?.[k] && regDomain(e[k]); if (d && named(d, r)) return d; }
  const name = slug(r.company).replace(/-/g, '');
  for (const f of foldersFor(e, r)) {
    const b = read(path.join(WS, 'applications', f, 'board.json'), null);
    const d = b?.absolute_url && regDomain(b.absolute_url); if (d && named(d, r)) return d;
    // A link in the role's own notes whose domain carries the company's name (evidence, not a guess)
    if (name.length >= 3) for (const file of ['notes.md', 'research.md', 'job-description.md']) {
      for (const u of readText(path.join(WS, 'applications', f, file)).match(/https?:\/\/[^\s)>"'\]]+/g) || []) {
        const dd = regDomain(u); if (dd && dd.split('.')[0].replace(/-/g, '').includes(name.slice(0, 12))) return dd;
      }
    }
  }
  return '';
}
const CLOSED = /^(closed|expired|undeliver)/;
function summary() {
  const rows = parseCsv(readText(path.join(WS, cfg.outcomes || 'profile/outcomes.csv'))).filter((r) => !r.kind || r.kind === 'job');
  const c = { applied: rows.length, pending: 0, rejected: 0, replied: 0, withdrawn: 0, closed: 0 };
  for (const r of rows) {
    const o = (r.outcome || '').toLowerCase();
    if (/reject/.test(o)) c.rejected++; else if (/withdr/.test(o)) c.withdrawn++; else if (CLOSED.test(o)) c.closed++;
    else if (/interview|offer|screen|assessment|call|next (step|stage|round)|moving forward/.test(o) || /personal/.test(r.reply_kind || '')) c.replied++;
    else c.pending++;
  }
  return c;
}
// Every application, for the Applications view: its status, the facts that went out, and what happened since, with
// the one sentence that decides a reply. A reply's
// sentence comes from the inbox log's "Read by Claude" line of the email the outcome itself points to: the same
// minute as the outcome's reply time and, when the outcome names one, the same sender. Never matched by name alone.
function inboxLog() {
  const dir = path.resolve(cfg.inbox || path.join(DIR, '..', 'inbox'));
  let files = []; try { files = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)); } catch { return []; }
  const out = [];
  for (const f of files) for (const blk of readText(path.join(dir, f)).split(/\n(?=## )/)) {
    const d = blk.match(/^- Date: (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/m); if (!d) continue;
    const from = blk.match(/^- From: *(.*?) *<([^>]+)>/m), rb = blk.match(/^- Read by Claude: (.*)$/m), asks = blk.match(/^- They ask him to: (.*)$/m);
    out.push({ t: Date.parse(`${d[1]}T${d[2]}:00Z`), name: from?.[1].trim() || '', addr: (from?.[2] || '').toLowerCase(), read: rb?.[1] || '', asks: asks?.[1] || '' });
  }
  return out;
}
const PLATFORM = { ashby: 'Ashby', greenhouse: 'Greenhouse', lever: 'Lever', workday: 'Workday', workable: 'Workable', teamtailor: 'Teamtailor', wellfound: 'Wellfound', email: 'email', smartrecruiters: 'SmartRecruiters', recruitee: 'Recruitee', personio: 'Personio', seek: 'SEEK', linkedin: 'LinkedIn' };
function stateOf(r) {
  const o = (r.outcome || '').toLowerCase();
  return /reject/.test(o) ? 'rejected' : /withdr/.test(o) ? 'withdrawn' : CLOSED.test(o) ? 'closed' : /interview|offer|screen|assessment|call|next (step|stage|round)|moving forward/.test(o) || /personal/.test(r.reply_kind || '') ? 'next' : 'waiting';
}
const REASONS = [
  ['citizenship', 'Citizenship or clearance', /citizen|security clearance|green card|permanent resident/i],
  ['visa', 'Visa or work rights', /sponsor|visa|work(ing)?[ -]rights|work permit|work authori[sz]ation|right to work|authori[sz]ed to work|eligib/i],
  ['location', 'Location or time zone', /locat|time ?zone|on.?site|in.?office|relocat|based|residen|country|countries|region|hybrid|commute/i],
  ['salary', 'Salary', /salary|\bpay\b|compensation|\bband\b/i],
  ['screen', 'Automatic CV screen', /automatic|auto.?reject|\bATS\b|parse/i],
  ['fit', 'Skills or role fit', /brand|not a design role|management role|code|prototyp|portfolio|skill|domain|industry|must.?have|technolog|front.?end|engineer|shipping|depth|requirement|craft|research/i],
  ['level', 'Years or level', /years|seniority|level|too senior|junior|title|over.?qualif|staff|principal|director|competition/i],
];
const REVIEWED = read(path.join(WS, 'applications', '_review', 'rejection-reasons.json'), {});
function whyRejected(r) {
  const rv = REVIEWED[r.id];
  if (rv?.key) {
    const lab = REASONS.find(([k]) => k === rv.key)?.[1] || rv.label || 'Other or unclear';
    return { key: rv.key, label: lab, strength: rv.strength || '', causes: (rv.causes || []).map((c) => (typeof c === 'string' ? { text: c, strength: '' } : c)), differently: rv.differently || '', source: 'review' };
  }
  const t = readText(path.join(WS, 'applications', r.id, 'rejection-analysis.md'));
  const sec = (t.split(/^## (?:Likely causes|Why it was most likely rejected)[^\n]*\n/m)[1] || '').split(/^## /m)[0];
  const causes = [...sec.matchAll(/^\s*\d+\.\s+(.+)$/gm)].slice(0, 4).map((m) => {
    const line = m[1].trim(), head = (line.match(/^\*\*(.+?)\*\*/) || [])[1] || line.split(/(?<=[.)])\s/)[0];
    const strength = ([...head.matchAll(/\b(certain|strong|medium|weak)\b/gi)].pop() || [])[1]?.toLowerCase() || '';
    return { text: head.replace(/\s*\((?:[^()]*(?:certain|strong|medium|weak|inferred|record|stated)[^()]*)\)\.?$/i, '').replace(/[.:]$/, '').trim(), strength };
  }).filter((c) => c.text);
  const differently = ((t.split(/^## What we'd do differently[^\n]*\n/m)[1] || '').split(/^## /m)[0].trim().split('\n').find((l) => l.trim() && !/^\[/.test(l)) || '').trim();
  let source = 'post-mortem', basis = causes[0]?.text || '';
  if (!basis) {   // no cause written: the form answers decide
    source = 'form answers';
    if (/citizen/i.test(`${r.posting_sponsorship} ${r.notes}`) && /no|not/i.test(r.sponsorship_answer || '')) basis = 'citizenship';
    else if (/^y/i.test(r.visa_needed || '') || /^y/i.test(r.sponsorship_answer || '')) basis = `Needs sponsorship (form: ${r.sponsorship_answer || 'yes'}; posting: ${r.posting_sponsorship || 'not stated'})`;
    else if (/^y/i.test(r.country_locked || '')) basis = 'Country-locked role';
  }
  const hit = REASONS.find(([, , re]) => re.test(basis));
  return { key: hit?.[0] || 'other', label: hit?.[1] || 'Other or unclear', strength: causes[0]?.strength || '', causes, differently: differently.slice(0, 400), source };
}
// The hiring side the runs record after each application (outreach/connections.csv), shown as the contact in the board's
// Details.
const dayOf = (v) => (String(v || '').match(/^\d{4}-\d{2}-\d{2}/) || [''])[0];
const contactOut = (c) => ({ name: c.name, title: c.title, why: c.why_them || '', linkedin: c.linkedin_url || '', x: c.x_url || '', email: c.public_email || '',
  invited: dayOf(c.li_invited), skipped: /^skip/i.test(c.li_invited || ''), accepted: dayOf(c.li_accepted), messaged: dayOf(c.messaged_by_me), role: c.role_applied || '' });
const roleWords = (t) => String(t || '').toLowerCase().replace(/\([^)]*\)?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const contactFor = (c, r) => { if (c.company !== r.company) return false; const cr = roleWords(c.role_applied), rr = roleWords(r.role); return !!rr && (cr === rr || ` ${cr} `.includes(` ${rr} `)); };
function applications(lst) {
  const rows = parseCsv(readText(path.join(WS, cfg.outcomes || 'profile/outcomes.csv'))).filter((r) => !r.kind || r.kind === 'job');
  const log = inboxLog();
  const conns = parseCsv(readText(path.join(WS, cfg.connections || 'outreach/connections.csv')));
  const byFolder = new Map();
  for (const e of lst || []) for (const f of [e.role_folder, e.folder, e.applied_folder].filter(Boolean)) byFolder.set(String(f).replace(/^applications\//, '').replace(/\/$/, ''), e);
  const quoteOf = (s) => (String(s).match(/"([^"]{8,400})"/) || [])[1] || '';
  const plat = (p) => PLATFORM[String(p || '').toLowerCase()] || p || '';
  return rows.map((r) => {
    const role = { company: r.company, title: r.role };
    const e0 = byFolder.get(r.id) || null;
    const e = { ...(e0 || {}), role_folder: r.id, folder: e0?.role_folder || e0?.folder || '' };
    const board = read(path.join(WS, 'applications', r.id, 'board.json'), null);
    const link = [e0?.posting_url, e0?.url, e0?.seek_url, board?.absolute_url].find((u) => u && !LINKEDIN.test(u)) || '';
    const state = stateOf(r), events = [];
    const sentAt = r.applied_at || r.date_sent;
    events.push({ kind: 'sent', at: sentAt, text: r.platform ? `Applied on ${plat(r.platform)}` : 'Applied' });
    if (/^received$/i.test(r.outcome)) {
      const q = (r.notes.match(/(?:receipt|[Cc]onfirmation|[Pp]roof)[^']{0,80}'([^']{10,240})'/) || [])[1] || '';
      events.push({ kind: 'receipt', at: r.outcome_date || r.date_sent, text: 'They confirmed it arrived', quote: q });
    }
    for (const c of conns) {   // the runs log each invite against the application's own company and role
      if (!contactFor(c, r)) continue;
      if (/^\d{4}-\d{2}-\d{2}/.test(c.li_invited)) events.push({ kind: 'linkedin', at: c.li_invited.slice(0, 10), text: `LinkedIn invite to ${c.name}`, sub: c.title });
      if (/^\d{4}-\d{2}-\d{2}/.test(c.li_accepted)) events.push({ kind: 'linkedin-ok', at: c.li_accepted.slice(0, 10), text: `${c.name} accepted on LinkedIn`, sub: c.title });
    }
    if (Number(r.followups) > 0 && r.followup_last) events.push({ kind: 'followup', at: r.followup_last, text: Number(r.followups) > 1 ? `Follow-up ${r.followups} sent` : 'Follow-up sent' });
    if (state !== 'waiting') {
      const named = r.notes.match(/(?:rejected|reply|replied) \(([^<()\n]{2,80}?)\s*<([^>]+@[^>]+)>/i);
      const t = Date.parse(r.replied_at || ''), addr = named?.[2].toLowerCase() || '';
      // Hiring systems send for many companies from one address, so the email's own verdict must agree with the
      // outcome too (a receipt from another company can land in the same minute), and one naming the company wins.
      const kindOk = (m) => (state === 'rejected' ? /^rejection/i : /^(interview|next|call|screen|assessment|personal|reply)/i).test(m.read.replace(/^held: */i, ''));
      const near = Number.isFinite(t) ? log.filter((m) => Math.abs(m.t - t) <= 120000 && (!addr || m.addr === addr) && kindOk(m) && quoteOf(m.read)) : [];
      const co = slug(r.company).replace(/-/g, ' ');
      const mail = near.find((m) => `${m.name} ${m.read}`.toLowerCase().includes(co)) || (near.length === 1 ? near[0] : null);
      const step = mail?.asks && /^(?:assessment|interview|offer|screen|next step)?$/i.test((r.stage_reached || '').trim()) ? mail.asks : r.stage_reached || '';
      // Closed after they had answered: the answer keeps its own line, day and words (#285).
      if (state === 'closed' && r.replied_at) events.push({ kind: 'next', at: r.replied_at, text: step ? `Next step: ${step}` : 'They replied', from: mail?.name || named?.[1].trim() || '', quote: mail ? quoteOf(mail.read) : '', template: /template/i.test(r.reply_kind || ''), hours: Number(r.hours_to_reply) || null });
      events.push({ kind: state, at: (state === 'closed' ? r.outcome_date || r.replied_at : r.replied_at || r.outcome_date) || '', text: state === 'rejected' ? 'Rejected' : state === 'next' ? ((st) => (st ? `Next step: ${st}` : 'They replied'))(step || (/^(applied|received|sent)?$/i.test(String(r.outcome || '').trim()) ? '' : r.outcome)) : state === 'closed' ? (r.replied_at || r.reply_kind || r.stage_reached ? 'Closed' : 'Closed without an answer') : 'Withdrawn',
        ...(state === 'closed' ? { from: '', quote: '', template: false, hours: null } : { from: mail?.name || named?.[1].trim() || '', quote: mail ? quoteOf(mail.read) : '', template: /template/i.test(r.reply_kind || ''), hours: Number(r.hours_to_reply) || null }), postMortem: !!r.post_mortem });
    }
    events.sort((a, b) => String(a.at).slice(0, 10).localeCompare(String(b.at).slice(0, 10)));   // by day; same day keeps the order above
    return { id: r.id, company: r.company, role: r.role, state, sent: r.date_sent, at: sentAt, platform: plat(r.platform),
      source: sourceOf(r.found_via || e0?.source), score: Number(r.score) || scoreFor(e, role), domain: domainFor(e, role), link, linkedin: e0?.linkedin_url || '',
      place: [r.location_type, r.posting_countries].filter(Boolean).join(' · '), pay: /not (shown|listed)/i.test(e0?.pay || '') ? '' : payShown(e0?.pay),
      posted: r.posted_at || e0?.listed || e0?.posted || '', title: r.title_used && !/not asked/i.test(r.title_used) ? r.title_used : '',
      letter: /^yes/i.test(r.cover_letter || ''), sponsorship: r.sponsorship_answer || '', events, why: state === 'rejected' ? whyRejected(r) : null, facets: facetsOf(r, e0),
      contacts: conns.filter((c) => c.name && contactFor(c, r)).map(contactOut) };
  });
}
const IND = (() => { try { return JSON.parse(readFileSync(path.join(DIR, 'company-industries.json'), 'utf8')); } catch { return { companies: {} }; } })();
const USD = { USD: 1, $: 1, US$: 1, GBP: 1.27, '£': 1.27, EUR: 1.08, '€': 1.08, AUD: .66, A$: .66, CAD: .73, C$: .73, SGD: .74, S$: .74, AED: .27, CHF: 1.13, SEK: .095, NZD: .6, INR: .012 };
function payShown(text) {
  const note = (x) => /\bnpm run\b|\bfloors?\b|\bsalary answer\b/i.test(x);
  // a part (between semicolons) with a run note anywhere in it goes whole: what is left of it would read as a posted figure
  // ("the floor for this country applies"); a bracket or string with no run note stays exactly as written
  const keep = (t) => t.split(/;\s*/).map((x) => x.trim()).filter((x) => x && !note(x)).join('; ');
  const out = String(text || '').replace(/\(([^()]*)\)/g, (m0, inner) => { if (!note(inner)) return m0; const k = keep(inner); return k ? `(${k})` : ''; });
  const parts = []; let depth = 0, cur = '';
  for (const ch of out) { if (ch === '(') depth++; if (ch === ')') depth = Math.max(0, depth - 1); if (ch === ';' && !depth) { parts.push(cur); cur = ''; } else cur += ch; }
  parts.push(cur);
  if (!parts.some(note)) return out.replace(/\s{2,}/g, ' ').replace(/\s+([,.;)])/g, '$1').trim();
  return parts.map((x) => x.trim()).filter((x) => x && !note(x)).join('; ').replace(/\s{2,}/g, ' ').replace(/\s+([,.;)])/g, '$1').trim();
}
function payBand(text) {   // the posting's top figure as a yearly US dollar amount, banded; hourly and monthly pay scaled up
  const t = String(text || ''); if (!t || /not (shown|listed|posted)/i.test(t)) return 'Not posted';
  const m = t.match(/(USD|GBP|EUR|AUD|CAD|SGD|AED|CHF|SEK|NZD|INR|US\$|A\$|C\$|S\$|\$|£|€)\s?([\d.,]+)\s?([kKmM])?(?:[^\d]{1,12}([\d.,]+)\s?([kKmM])?)?/);
  if (!m) {   // "204000-255000 USD": the currency after the numbers
    const t2 = t.match(/([\d.,]+)\s?([kK])?\s?(?:-|–|to)\s?([\d.,]+)\s?([kK])?\s?(USD|GBP|EUR|AUD|CAD|SGD|AED|CHF)/);
    if (!t2) return 'Not posted';
    return payBand(`${t2[5]} ${t2[1]}${t2[2] || ''} to ${t2[3]}${t2[4] || ''}`);
  }
  const num = (v, k) => { let x = parseFloat(String(v).replace(/,/g, '')); if (/k/i.test(k || '')) x *= 1e3; if (/m/i.test(k || '')) x *= 1e6; return x; };
  let top = num(m[4] || m[2], m[5] || m[3]) * (USD[m[1]] || 1);
  if (/hour|\/h\b|per h/i.test(t)) top *= 2000; else if (/month|\/mo\b|per m/i.test(t)) top *= 12;
  if (!top || top < 1000) return 'Not posted';
  return top < 100e3 ? 'Under $100K' : top < 150e3 ? '$100K to $150K' : top < 200e3 ? '$150K to $200K' : '$200K and up';
}
function industryOfSector(sec) {
  const s = String(sec || '').toLowerCase(); if (!s) return '';
  const rules = [[/crypto|web3/, 'crypto'], [/gambl|sports/, 'betting'], [/telco|telecom/, 'telecom'], [/legal/, 'legal'], [/climate|energy/, 'climate'],
    [/proptech|real estate|construction/, 'property'], [/travel|aviation|airline/, 'travel'], [/mobility|logistics|automotive|ev /, 'mobility'],
    [/robot|hardware|manufactur|geospatial|defen[cs]e/, 'hardware'], [/health|senior care/, 'health'], [/edtech|education/, 'education'], [/games|gaming/, 'games'],
    [/generative media ai/, 'ai'], [/media|creator/, 'media'], [/e-?commerce|marketplace/, 'marketplace'], [/design|agency/, 'design'], [/\bhr\b|recruit|payroll/, 'hr'],
    [/security/, 'security'], [/dev|data/, 'devtools'], [/fintech|bank|payments|insur/, 'fintech'], [/\bai\b|ai /, 'ai'], [/saas|software/, 'software'], [/consumer/, 'consumer']];
  for (const [re, k] of rules) if (re.test(s + ' ')) return k;
  return '';
}
function roleType(title) {
  const t = String(title || '').toLowerCase();
  if (/design engineer|design technologist|front.?end|ui engineer|prototyp/.test(t)) return 'Design engineering';
  if (/head of|director|vp|chief|manager|lead/.test(t) && /design|ux|product|experience/.test(t) && /head|director|vp|chief|manager/.test(t)) return 'Design leadership';
  if (/research/.test(t)) return 'UX research';
  if (/head of product|product manager|chief of staff/.test(t)) return 'Product and other';
  if (/content|conversation|service designer|brand|visual|graphic|creative/.test(t)) return 'Other design';
  return 'Product design';
}
const LEVEL = { mid: 'Mid', senior: 'Senior', staff: 'Staff or principal', principal: 'Staff or principal', lead: 'Lead', founding: 'Lead',
  head: 'Head, director or VP', director: 'Head, director or VP', vp: 'Head, director or VP', executive: 'Head, director or VP', manager: 'Head, director or VP' };
function yearsBand(v) { const n = parseInt(String(v || ''), 10); return !n ? 'Not stated' : n <= 4 ? 'Up to 4 years' : n <= 6 ? '5 to 6 years' : n <= 8 ? '7 to 8 years' : '9 years or more'; }
function modeOf(v) { const m = String(v || '').toLowerCase(); return /remote/.test(m) ? 'Remote' : /hybrid/.test(m) ? 'Hybrid' : /onsite|office|on.?site/.test(m) ? 'On site' : 'Not stated'; }
function sponsorsOf(r, e) {
  const p = String(r.posting_sponsorship || '').toLowerCase();
  if (/^yes|available|offered/.test(p)) return 'Sponsors visas';
  if (/^no\b|not available|refused|none|citizen/.test(p)) return "Doesn't sponsor";
  const q = sponsorOf(e); return q === 'Yes' ? 'Sponsors visas' : q === 'No' ? "Doesn't sponsor" : 'Not stated';
}
function facetsOf(r, e) {
  let pay = e?.pay || '';
  const dirs = [...new Set([r.id, ...foldersFor(e, { company: r.company, title: r.role })])].filter((f) => f && existsSync(path.join(WS, 'applications', f)));
  if (!pay || payBand(pay) === 'Not posted') for (const f of dirs) {   // the posting's own pay line, saved in the role folder
    const m = readText(path.join(WS, 'applications', f, 'job-description.md')).slice(0, 4000).match(/^[-*\s]*(?:Pay|Compensation|Salary|Base Salary)[^\n:]{0,20}:\s*([^\n]+)/im);
    if (m && payBand(m[1]) !== 'Not posted') { pay = m[1]; break; }
    if (m && /see (text|posting|below)|varies|range below|transparency/i.test(m[0])) {   // the range is in the posting's body
      const body = readText(path.join(WS, 'applications', f, 'job-description.md'));
      const b = body.match(/(?:USD|GBP|EUR|AUD|CAD|US\$|\$|£|€)\s?\d[\d,.]*\s?[kK]?\s?(?:-|–|to)\s?(?:USD|GBP|EUR|AUD|CAD|US\$|\$|£|€)?\s?\d[\d,.]*\s?[kK]?/);
      if (b && payBand(b[0]) !== 'Not posted') { pay = b[0]; break; }
    }
  }
  return { industry: IND.companies?.[r.company]?.industry || industryOfSector(r.sector), pay: payBand(pay), visa: /^no/i.test(r.visa_needed || '') ? 'No visa needed' : 'Needs a visa',
    sponsor: sponsorsOf(r, e), mode: modeOf(r.location_type), type: roleType(r.role), level: LEVEL[String(r.level || '').toLowerCase()] || 'Not stated', years: yearsBand(r.years_asked) };
}
function sponsorOf(e) {
  if (e?.sponsorship === false) return 'No';
  const n = String(e?.note || '');
  if (/not eligible for (new )?visa sponsorship|no (visa )?sponsorship (offered|available)|does not (offer|provide) (visa )?sponsorship|without (visa )?sponsorship|sponsorship(:)? not available|visa sponsorship: not available|will not sponsor|cannot sponsor/i.test(n)) return 'No';
  if (/offers? [\w ]{0,12}visa|visa ([\w-]+ )?(and [\w-]+ )?sponsorship( and relocation)? offered|support visa sponsorship|lists visa sponsorship|sponsorship is "depending|will sponsor|sponsorship available|sponsors visas/i.test(n)) return 'Yes';
  return 'Not stated';
}
function syncStatus() {
  const qp = path.join(WS, cfg.queue);
  // No work queue yet (a new folder, or an older kit just brought in, before any run): the board still shows what the
  // records hold, so applications already sent appear at once. Only when the workspace itself can be read; a folder
  // this process cannot reach (a drive a background job may not open) is left alone, so nothing is replaced by blanks.
  let qq = read(qp, null);
  if (!qq) { if (!existsSync(path.join(WS, 'profile'))) return 0; qq = cfg.queueList ? { [cfg.queueList]: [] } : []; }
  const lst = entriesIn(qq);
  const out = {}, looked = read(path.join(DIR, 'postings.json'), null) || {};   // closed-postings.mjs: which postings were seen open, and when
  const appsOut = applications(lst);
  const byDomain = new Map();
  for (const a of appsOut) if (a.domain && a.contacts.length) byDomain.set(a.domain, [...(byDomain.get(a.domain) || []), ...a.contacts]);
  const contactsAt = (d) => { const seen = new Set(); return (byDomain.get(d) || []).filter((c) => { const k = c.linkedin || c.name; if (seen.has(k)) return false; seen.add(k); return true; }); };
  for (const q of Q.questions) for (const r of q.roles || []) {
    const e = oneOf(entriesFor(lst, r));
    const st = String(e?.status || '');
    const k = roleKey(r), look = looked[k], shut = !e && look?.state === 'closed';   // not in the work queue, so this is the only word on it
    const kind = shut ? 'expired' : !e ? 'unknown' : /^applied|^sent/i.test(st) ? 'applied' : /^new|^later/i.test(st) ? 'queued' : /^held/i.test(st) ? 'held' : /^skipped/i.test(st) ? 'skipped' : /^expired/i.test(st) ? 'expired' : 'other';
    const gone = shut || jobShut(st);
    const date = (st.match(/\d{4}-\d{2}-\d{2}/) || [])[0] || '';
    const linkedin = e?.linkedin_url || (/linkedin\.com\.?\/jobs|\blnkd\.in\//i.test(r.url || '') ? r.url : '');
    const link = [e?.posting_url, e?.url, e?.seek_url, r.url].find((u) => u && !LINKEDIN.test(u)) || '';
    const jobId = (x) => roleKey({ url: addressesOf(x)[0], title: x.title, company: x.company }), beside = e ? null : oneOf(entriesThere(lst, r));
    out[k] = { kind, job: e ? jobId(e) : k, ...(beside ? { with: jobId(beside) } : {}), ...(gone ? { gone } : {}), date, status: shut ? `expired: the job is closed (${look.why})`.slice(0, 140) : st.slice(0, 140),
      source: sourceOf(e?.source), score: scoreFor(e, r), domain: domainFor(e, r) || ((d) => d && named(d, r) ? d : '')(regDomain(r.url)),
      link, linkedin, location: e?.location || '', mode: e?.work_mode || '', pay: /not (shown|listed)/i.test(e?.pay || '') ? '' : (e?.pay || ''),
      posted: e?.listed || e?.posted || e?.posted_at || '', seen: e?.seen_at || '', why: String(e?.note || '').split(/(?<=\.)\s/)[0].slice(0, 180),
      sponsor: sponsorOf(e), easyApply: e?.apply_via === 'linkedin-easy-apply',
      facts: roleFacts(e, { home: HOME_COUNTRY, posting: e ? foldersFor(e, r).map((f) => readText(path.join(WS, 'applications', f, 'job-description.md')).slice(0, 20000)).find(Boolean) || '' : '' }) };
    if (look?.state === 'open') out[k].checked = { at: look.at, state: 'open' };
    out[k].contacts = out[k].domain ? contactsAt(out[k].domain) : [];
  }
  // company -> industry for every company on the board (pills on role cards, and the glyph shown where no logo was found)
  const industries = {};
  for (const [c, v] of Object.entries(IND.companies || {})) industries[c] = v.industry;
  for (const a of appsOut) if (a.facets?.industry && !industries[a.company]) industries[a.company] = a.facets.industry;
  const cutoff = new Date(Date.now() - 365 * 86400e3).toISOString().slice(0, 10), news = [];
  try { for (const f of readdirSync(path.join(WS, 'applications', '_search')).filter((x) => /^\d{4}-\d\d-\d\d-leads\.json$/.test(x) && x.slice(0, 10) >= cutoff)) for (const it of (JSON.parse(readText(path.join(WS, 'applications', '_search', f)) || '{}').funded || [])) news.push(it); } catch { /* no feeds yet */ }
  const funding = (() => { try { return JSON.parse(readFileSync(path.join(DIR, 'company-funding.json'), 'utf8')).companies || {}; } catch { return {}; } })();
  const companies = buildCompanies({ roles: Q.questions.flatMap((q) => (q.roles || []).map((r) => ({ company: r.company, facts: out[roleKey(r)]?.facts }))), funding, news });
  const sent = buildCompanies({ roles: appsOut.map((a) => ({ company: a.company })), funding, news });
  const band = (w) => w >= 1e9 ? '$1B and up' : w >= 1e8 ? '$100M to $1B' : w >= 2e7 ? '$20M to $100M' : w >= 1e7 ? '$10M to $20M' : w >= 1e6 ? '$1M to $10M' : 'Under $1M';
  for (const a of appsOut) { const c = sent[a.company]; if (!c) continue; a.facets ||= {};
    if (c.worth) a.facets.size = band(c.worth);
    if (c.lastRaise?.date) a.facets.raised = c.lastRaise.date >= cutoff ? 'In the last 12 months' : 'Over 12 months ago'; }
  writeAtomic(path.join(DIR, 'status.json'), JSON.stringify({ updated: new Date().toISOString(), summary: summary(), roles: out, applications: appsOut, industries, companies }, null, 2) + '\n');
  return Object.keys(out).length;
}
// The board's server may not read another drive; this, started by the runs, may, so it notes the browsers kept there.
if (has('sync') && path.relative(WS, DIR).startsWith('..')) await noteBrowsers(DIR).catch(() => {});
if (has('sync')) { console.log(`Role status written for ${syncStatus()} roles.`); process.exit(0); }

// Decisions (cards with no roles) are acted on by a chat session; list the answered ones still open.
const decisions = Q.questions.filter((q) => (q.kind === 'decision' || !(q.roles || []).length) && isAnswered(A[q.id]) && A[q.id].status !== 'used');
for (const q of decisions) console.log(`decision to act on: ${q.id}: ${show(A[q.id].value)}${ownWords(q) ? ' (his own words, not one of the options: read it as a message from him)' : ''}${A[q.id].note ? ` (note: ${A[q.id].note})` : ''}`);
const reads = Q.questions.filter((q) => (q.roles || []).length && toRead(q));
for (const q of reads) console.log(`read first: ${q.id}: his own words instead of an option: "${ownWords(q)}" (${q.roles.length} role${q.roles.length === 1 ? '' : 's'} stay held until it is read and acted on; then --done ${q.id} --note "<what was done>")`);

// Which cards does each role wait on?
// Not on one closed with a note (the form no longer asks it, say), unless it was answered or skipped all the same. A held
// role with nothing but such cards waits for nothing any more, so it goes back to work.
const qpath = path.join(WS, cfg.queue);
const queue = read(qpath, null);
const list = entriesIn(queue);
const entriesOf = (r) => (r.url ? entriesFor(list, r) : list.filter((e) => `${e.company}|${e.title}`.toLowerCase() === `${r.company}|${r.title}`.toLowerCase()));
const entryFor = (r) => oneOf(entriesOf(r));

// Each role on a card is first matched to its entry in the queue, then the cards are put together by entry: one job can
// stand on two cards under two titles or addresses, and it is released only when all of them are answered.
const byRole = new Map(), onCards = Q.questions.flatMap((q) => (q.roles || []).map((r) => ({ q, r, es: entriesOf(r) })));
for (const x of onCards) { x.job = oneOf(x.es) || roleKey(x.r); if (!byRole.has(x.job)) byRole.set(x.job, { e: oneOf(x.es), role: x.r, cards: [], shut: [] }); }
for (const { q, es, job } of onCards) for (const k of new Set([job, ...es.filter((e) => byRole.has(e))])) {
  const to = byRole.get(k)[q.closedNote && !isAnswered(A[q.id]) ? 'shut' : 'cards']; if (!to.includes(q)) to.push(q);
}

const selfApplied = (ids) => ids.some((id) => /^i applied myself/i.test(show(A[id]?.value)));

const saidOfAll = (q) => new Set((q.roles || []).map((r) => entryFor(r) || roleKey(r))).size === 1 || (q.roles || []).every((r) => jobShut(entryFor(r)?.status));

// The same job posted again, and already applied to under a slightly different title: never applied to twice.
const again = (e) => addressesOf(e).flatMap((url) => likeIt(list, { url, title: e.title })).find((x) => /^(applied|sent)/i.test(String(x.status || '')));
const release = [], skip = [], waiting = [], missing = [];
for (const { e, role, cards, shut } of byRole.values()) {
  const answers = cards.map((q) => A[q.id]);
  const skipped = cards.find((q) => A[q.id]?.skip);
  if (!e) { if (cards.some((q) => isAnswered(A[q.id]))) missing.push(role); continue; }
  const own = cards.filter((q) => A[q.id]?.status !== 'used' && !A[q.id]?.skip && selfApplied([q.id]) && (/^held/.test(String(e.status || '')) || saidOfAll(q))).map((q) => q.id);
  if (own.length && !/^(applied|sent)/i.test(String(e.status || ''))) { release.push({ e, role, cards: own }); continue; }
  if (!String(e.status || '').startsWith('held')) continue;
  if (skipped) skip.push({ e, role, reason: A[skipped.id].skipReason || 'no reason given', card: skipped.id });
  else if (cards.some(toRead)) waiting.push({ role, open: cards.filter(toRead).map((q) => q.id), read: true });
  else if (answers.every(isAnswered) && again(e)) console.log(`  not released: ${e.company}, ${e.title}: an entry at the same address with nearly the same title was already applied to (${again(e).title}). When it is another job, say so in the queue by its own address.`);
  else if (answers.every(isAnswered)) release.push({ e, role, cards: (cards.length ? cards : shut).map((q) => q.id) });
  else waiting.push({ role, open: cards.filter((q) => !isAnswered(A[q.id])).map((q) => q.id) });
}

const DECIDES = (q) => q && (['single', 'multi'].includes(q.type) || q.blocker || /^(manual|code|captcha|signin|apply|open)-/.test(q.id) || /at your desk|apply yourself/i.test(q.group || ''));
const SELF_RE = /\bmyself\b|\byourself\b|\bmanually\b|\bon my side\b|\bby hand\b|\bon my own\b|^\s*applying\b|\b(?:i['\u2019]?ll|i will|i['\u2019]?m (?:going to|gonna)|i am (?:going to|gonna)|im gonna|let me)\b/i;
const GO_ON_RE = /\byou(?:['\u2019]ll| will| can| could| should| may| please)? (?:apply|submit|send)\b|\bplease (?:apply|submit)\b/i;
const selfPick = (id) => { const q = Q.questions.find((x) => x.id === id), v = show(A[id]?.value); return DECIDES(q) && SELF_RE.test(v) && !GO_ON_RE.test(v) ? v : ''; };
const willApplySelf = (ids) => !selfApplied(ids) && ids.some((id) => selfPick(id));
const selfWords = (ids) => ids.map(selfPick).find(Boolean) || '';

const place = (u) => { const [page, after = ''] = jobKey(u).split('?'); return { page, named: after.split('&').filter((p) => p && !/^(?:src|source|ref|referr?er|ref_?id|lang|language|locale|hl)=/.test(p)).join('&') }; };
const onePage = (a, b) => { const x = place(a), y = place(b); return !!x.page && x.page === y.page && (!x.named || !y.named || x.named === y.named); };
const settledCard = (q) => (q.closedNote && !isAnswered(A[q.id])) || (isAnswered(A[q.id]) && (A[q.id].status === 'used' || (!A[q.id].skip && !toRead(q) && !selfApplied([q.id]) && !selfPick(q.id))));
const loose = onCards.filter(({ q, es }) => !es.length && !settledCard(q));
for (const r of [...release]) {
  if (selfApplied(r.cards) || willApplySelf(r.cards)) continue;
  const by = [...new Set(loose.filter((x) => addressesOf(r.e).some((u) => onePage(u, x.r.url))).map((x) => x.q.id))]; if (!by.length) continue;
  release.splice(release.indexOf(r), 1); waiting.push({ role: r.role, open: by });
  console.log(`  not released: ${r.e.company}, ${r.e.title}: ${by.join(', ')} may be about the same job (same page, another title or address) and has no plain answer yet.`);
}
const ticks = read(path.join(DIR, 'applied.json'), {});
const ticked = [];
for (const [k, t] of Object.entries(ticks)) {
  if (t.recorded) continue;
  const e = oneOf(entriesFor(list, { url: t.url || k, title: t.title })) || list.find((x) => `${x.company}|${x.title}`.toLowerCase() === k);
  ticked.push({ k, t, e });
}
for (const x of ticked) console.log(`  ticked applied by him: ${x.t.company}, ${x.t.title} (${x.t.at.slice(0, 10)})${x.e ? '' : ' (not in the queue: log it in the outcomes file and the tracker)'}`);

const toRecord = Q.questions.filter((q) => (q.roles || []).length && textTypes.has(q.type) && A[q.id] && !A[q.id].skip && !A[q.id].recorded && show(A[q.id].value).trim());

console.log(`Release ${release.length}, skip ${skip.length}, still waiting ${waiting.length}, answers to record ${toRecord.length}.`);
for (const r of release) console.log(`  ${selfApplied(r.cards) ? 'applied by him' : willApplySelf(r.cards) ? 'he will apply himself' : 'release'}: ${r.role.company}, ${r.role.title} (cards: ${r.cards.join(', ')})`);
for (const s of skip) console.log(`  skip: ${s.role.company}, ${s.role.title} (${s.reason})`);
for (const m of missing) console.log(`  not in the queue: ${m.company}, ${m.title} ${m.url || ''}`);

if (!has('write')) process.exit(0);

for (const r of release) {
  const done = selfApplied(r.cards), his = !done && willApplySelf(r.cards);
  r.e.note = `${r.e.note ? `${r.e.note} | ` : ''}${today}: ${r.cards.some((id) => isAnswered(A[id])) ? 'answered on' : 'nothing waits for it any more on'} the answer board (${r.cards.join(', ')}); ${done ? 'he applied himself' : his ? 'he will apply himself' : 'released'}. Held status was: ${String(r.e.status).slice(0, 160)}`;
  r.e.status = done ? `applied: by the person himself, ${today} (answer board: ${r.cards.join(', ')})` : his ? `skipped: he applies himself (answer board: ${r.cards.join(', ')}, ${today}; his words: "${selfWords(r.cards).slice(0, 120)}"). Not for the runs; his "I applied" tick on the board logs it as applied by him` : 'new';
  if (his) (await import('./notify.mjs')).addActivity(DIR, { kind: 'info', card: r.cards[0], text: `${r.role.company}, ${r.role.title}: set aside for you, because your answer says you will do it yourself ("${selfWords(r.cards).slice(0, 120)}"). Tick I applied when it is done. If Grind should apply after all, say so on the card.` });
  r.e.answer_board = r.cards;
}
for (const x of ticked) {
  if (x.e && !/^applied/i.test(String(x.e.status || ''))) {
    x.e.note = `${x.e.note ? `${x.e.note} | ` : ''}${x.t.at.slice(0, 10)}: the person ticked "I applied" on the answer board. Status was: ${String(x.e.status).slice(0, 160)}`;
    x.e.status = `applied: by the person himself, ${x.t.at.slice(0, 10)} (answer board tick)`;
  }
  ticks[x.k] = { ...x.t, recorded: new Date().toISOString() };
}
if (ticked.length) writeAtomic(path.join(DIR, 'applied.json'), JSON.stringify(ticks, null, 2) + '\n');
for (const s of skip) {
  s.e.note = `${s.e.note ? `${s.e.note} | ` : ''}${today}: skipped by the person on the answer board (${s.card}). Held status was: ${String(s.e.status).slice(0, 160)}`;
  s.e.status = `skipped: the person on the answer board, ${today}: ${s.reason}`;
}
if (queue && (release.length || skip.length || ticked.some((x) => x.e))) {
  const raw = readFileSync(qpath, 'utf8');
  const indent = (raw.match(/\n( +)"/) || [, '  '])[1].length;
  writeAtomic(qpath, JSON.stringify(queue, null, indent) + '\n');
}

if (toRecord.length && existsSync(path.join(WS, cfg.bank))) {
  const bank = path.join(WS, cfg.bank);
  let text = readFileSync(bank, 'utf8');
  const head = '\n## Answer board (his own answers, given on the board)\n\nEach was typed by the person on the answer board; approved as written (grammar and filler cleaned only, with the changes listed). Reuse by question.\n';
  if (!text.includes('## Answer board (his own answers')) text = text.replace(/\s*$/, '\n') + head;
  for (const q of toRecord) {
    const a = A[q.id];
    const roles = [...new Set((q.roles || []).map((r) => r.company))].join(', ');
    text += `\n### ${q.text}\n\n**Card:** ${q.id}. **First used for:** ${roles}. **Given:** ${a.updated.slice(0, 10)}.${a.changes?.length ? ` **Cleaned:** ${a.changes.join('; ')}.` : ''}\n\n> ${(a.cleaned || show(a.value)).replace(/\n+/g, '\n> ')}\n`;
    a.recorded = true;
  }
  writeAtomic(bank, text);
}
const usedCards = new Set(release.flatMap((r) => r.cards).concat(skip.map((s) => s.card)));
for (const id of usedCards) if (A[id]) { A[id].status = 'used'; A[id].usedAt = A[id].usedAt || new Date().toISOString(); }
writeAtomic(afile, JSON.stringify(A, null, 2) + '\n');
console.log(`Written. Role status for ${syncStatus()} roles.`);
