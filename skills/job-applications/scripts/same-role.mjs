
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LEGAL = /\b(inc|incorporated|ltd|limited|llc|plc|gmbh|ag|sa|sas|bv|nv|pty|corp|corporation|co|company|holdings?|group)\b\.?/g;
// A descriptor in brackets is not part of the name: "Lantern (restaurant software)" is Lantern (a duplicate it once missed).
export const companyKey = (s) => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(LEGAL, ' ').replace(/\s+/g, ' ').trim();

const ABBR = { sr: 'senior', snr: 'senior', jr: 'junior', mgr: 'manager', eng: 'engineer', ux: 'ux', ui: 'ui', pd: 'product designer', ii: '2', iii: '3', iv: '4', l5: 'senior', l6: 'staff', l7: 'principal' };
const DROP = new Set(['a', 'an', 'the', 'and', 'of', 'for', 'to', 'in', 'at', 'on', 'with', 'remote', 'hybrid', 'onsite', 'on-site', 'office', 'contract', 'full', 'time', 'fulltime', 'permanent', 'us', 'usa', 'uk', 'eu', 'emea', 'apac', 'latam', 'americas', 'europe', 'canada', 'global', 'worldwide', 'anywhere', 'new', 'york', 'nyc', 'san', 'francisco', 'sf', 'london', 'berlin', 'toronto', 'seattle', 'austin', 'boston', 'amsterdam', 'dublin', 'paris', 'singapore', 'sydney', 'melbourne', 'lisbon', 'barcelona', 'madrid', 'munich', 'tel', 'aviv', 'bengaluru', 'bangalore']);
export function titleTokens(t) {
  const s = String(t || '').toLowerCase()
    .replace(/\((?:[^)]*)\)/g, ' ')                    // "(Remote)", "(Canada)"
    .replace(/\s[-–—|·]\s(.*)$/, (m, rest) => (rest.toLowerCase().split(/[^a-z]+/).filter(Boolean).every((w) => DROP.has(w)) ? ' ' : ` ${rest}`)) // " - Remote US" goes, " - Spend" stays
    .replace(/[^a-z0-9+ ]+/g, ' ');
  const out = new Set();
  for (const w of s.split(/\s+/).filter(Boolean)) {
    const x = ABBR[w] || w;
    for (const y of x.split(' ')) if (!DROP.has(y)) out.add(y);
  }
  return out;
}
const jaccard = (a, b) => { if (!a.size && !b.size) return 1; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
export function shingles(text, k = 5) {
  const w = String(text || '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set();
  for (let i = 0; i + k <= w.length; i++) out.add(w.slice(i, i + k).join(' '));
  return out;
}

// One key per posting, from its address: an ATS job ID (Greenhouse gh_jid or /jobs/<n>, Lever, Ashby and other
// UUIDs, SmartRecruiters, LinkedIn /jobs/view/<n>), else the host and path without query, apply step or trailing slash.
export function postingKey(url) {
  let u; try { u = new URL(String(url || '').trim()); } catch { return ''; }
  const host = u.hostname.toLowerCase().replace(/^www\./, ''), p = decodeURIComponent(u.pathname).toLowerCase();
  const uuid = p.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  if (uuid) return `id:${uuid[0]}`;
  const gh = u.searchParams.get('gh_jid') || (/greenhouse\.io$/.test(host) && (p.match(/\/jobs\/(\d{5,})/) || [])[1]);
  if (gh) return `gh:${gh}`;
  const li = /linkedin\.com$/.test(host) && (p.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/) || [])[1];
  if (li) return `li:${li}`;
  const sr = /smartrecruiters\.com$/.test(host) && (p.match(/\/(\d{10,})/) || [])[1];
  if (sr) return `sr:${sr}`;
  return `${host}${p.replace(/\/(apply|application|applications\/new)\/?$/, '').replace(/\/+$/, '')}`;
}

// a, b: { company, title, text?, url? }. Returns { same, why, title, text }.
export function compare(a, b) {
  const ka = postingKey(a.url), kb = postingKey(b.url);
  if (ka && ka === kb) return { same: true, why: 'same posting link' };
  const ca = companyKey(a.company), cb = companyKey(b.company);
  if (!ca || !cb) return { same: false, why: 'different company' };
  const t = jaccard(titleTokens(a.title), titleTokens(b.title));
  const d = a.text && b.text ? jaccard(shingles(a.text), shingles(b.text)) : null;
  const pct = (x) => `${Math.round(x * 100)}%`;
  if (ca !== cb) {
    const longer = ca.length > cb.length ? ca : cb, shorter = ca.length > cb.length ? cb : ca;
    if (!longer.startsWith(`${shorter} `) || t < 0.8) return { same: false, why: 'different company' };
    if (d !== null && d >= 0.6) return { same: true, why: `company names differ ("${a.company}", "${b.company}") but the title is ${pct(t)} and the description ${pct(d)} alike`, title: t, text: d };
    return { same: false, maybe: true, why: `company names differ ("${a.company}", "${b.company}") and the title is ${pct(t)} alike: confirm from both websites whether they are one company`, title: t, text: d };
  }
  if (t >= 0.8 && (d === null || d >= 0.25)) return { same: true, why: `title ${pct(t)} alike${d !== null ? `, description ${pct(d)}` : ''}`, title: t, text: d };
  if (t >= 0.5 && d !== null && d >= 0.6) return { same: true, why: `reposted: title ${pct(t)}, description ${pct(d)} alike`, title: t, text: d };
  if (t >= 0.6 && d === null) return { same: false, maybe: true, why: `title ${pct(t)} alike, no description to compare`, title: t, text: d };
  return { same: false, why: `title ${pct(t)}${d !== null ? `, description ${pct(d)}` : ''}`, title: t, text: d };
}

// The applicant tracking systems find-jobs.mjs reads (used when a copy has no address).
const RANK = { greenhouse: 1, ashby: 1, lever: 1, workable: 1, smartrecruiters: 1, gem: 1, bamboohr: 1, workday: 1 };

// Which copy to keep when one job is found in several places, always the same one whichever board or feed answered
// first. Read from the posting's address:
//   1. the company's own careers page (any other host: a Greenhouse posting on the company's site, a feed's original link),
//   2. an applicant tracking system's board (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday ...),
//   3. an aggregator or feed (Wellfound, LinkedIn, Himalayas, Remote OK ...),
// then the earliest published, then the address in alphabetical order, then the board, title and location.
const ATS_HOSTS = /(^|\.)(greenhouse\.io|ashbyhq\.com|lever\.co|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|myworkdaysite\.com|gem\.com|bamboohr\.com|breezy\.hr|recruitee\.com|teamtailor\.com|personio\.(de|com)|jobvite\.com|icims\.com|applytojob\.com|jazzhr\.com|rippling\.com|pinpointhq\.com|dover\.com|comeet\.com|homerun\.co|taleo\.net|successfactors\.(com|eu)|oraclecloud\.com|workforcenow\.adp\.com|ultipro\.com|paylocity\.com|join\.com|factorialhr\.com)$/i;
const AGGREGATOR_HOSTS = /(^|\.)(wellfound\.com|angel\.co|linkedin\.com|indeed\.com|glassdoor\.[a-z.]+|himalayas\.app|jobicy\.com|weworkremotely\.com|dribbble\.com|cryptocurrencyjobs\.co|remoteok\.(com|io)|arbeitnow\.com|ycombinator\.com|workatastartup\.com|remotive\.com|builtin\.com|welcometothejungle\.com|otta\.com|seek\.com\.au|seek\.co\.nz|x\.com|twitter\.com|ziprecruiter\.com|simplyhired\.com|workingnomads\.com|behance\.net)$/i;
const KIND_RANK = { careers: 0, ats: 1, aggregator: 2, unknown: 3 };
export function sourceKind(url, ats) {
  let host = '';
  try { host = new URL(url).hostname; } catch { /* no address: go by the board type */ }
  if (host) return AGGREGATOR_HOSTS.test(host) ? 'aggregator' : ATS_HOSTS.test(host) ? 'ats' : 'careers';
  const a = String(ats || '').toLowerCase();
  return a === 'careers' ? 'careers' : a === 'wellfound' ? 'aggregator' : RANK[a] ? 'ats' : 'unknown';
}
// Sort comparator over { url, ats?, slug?, published?, title?, location? }: the copy to keep sorts first.
export function preferCopy(a, b) {
  const kind = KIND_RANK[sourceKind(a.url, a.ats)] - KIND_RANK[sourceKind(b.url, b.ats)];
  if (kind) return kind;
  const when = (x) => { const t = Date.parse(x.published || ''); return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER; };
  if (when(a) !== when(b)) return when(a) < when(b) ? -1 : 1;
  for (const k of ['url', 'ats', 'slug', 'title', 'location']) {
    const x = String(a[k] ?? ''), y = String(b[k] ?? '');
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

// Everything already applied to or prepared in a workspace.
export function knownRoles(ws) {
  const out = [];
  const csv = path.join(ws, 'tracker.csv');
  if (existsSync(csv)) {
    const rows = parseCsv(readFileSync(csv, 'utf8'));
    for (const r of rows) if (r.Company && r['Role title']) out.push({ company: r.Company, title: r['Role title'], status: r.Status, url: r['Link to posting'] || '', source: 'tracker.csv' });
  }
  // Each role folder: company and title from the outcome log (id = folder) or the "# Company, Role" heading of
  // notes.md or job-description.md, whichever names the company; the posting text from job-description.md.
  const outcomes = existsSync(path.join(ws, 'profile', 'outcomes.csv')) ? parseCsv(readFileSync(path.join(ws, 'profile', 'outcomes.csv'), 'utf8')) : [];
  const apps = path.join(ws, 'applications');
  if (existsSync(apps)) for (const d of readdirSync(apps)) {
    if (d.startsWith('_')) continue;
    const f = path.join(apps, d, 'job-description.md');
    const text = existsSync(f) ? readFileSync(f, 'utf8') : undefined;
    const o = outcomes.find((r) => r.id === d);
    let company = o?.company, title = o?.role;
    if (!company) {
      for (const n of ['notes.md', 'job-description.md']) {
        const p = path.join(apps, d, n);
        const head = existsSync(p) ? ((readFileSync(p, 'utf8').match(/^#\s+(.+)$/m) || [])[1] || '') : '';
        const [c, ...rest] = head.split(',');
        if (c && rest.length && !/[\[\]]/.test(c) && d.startsWith(c.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').split('-')[0])) { company = c.trim(); title = rest.join(','); break; }
      }
    }
    if (!company || !title) continue;
    const notes = existsSync(path.join(apps, d, 'notes.md')) ? readFileSync(path.join(apps, d, 'notes.md'), 'utf8') : '';
    let board = null; try { board = JSON.parse(readFileSync(path.join(apps, d, 'board.json'), 'utf8')); } catch { /* none */ }
    const url = board?.absolute_url || (notes.match(/^-?\s*Posting:\s*(https?:\/\/\S+)/m) || [])[1] || '';
    const role = { company, title: title.replace(/\(.*?\)\s*$/, '').trim(), text, url, source: `applications/${d}`, folder: d, prepared: !o };
    // The same role in the tracker gets the saved posting, so it can be compared on its description.
    const twin = out.find((k) => !k.text && companyKey(k.company) === companyKey(role.company) && jaccard(titleTokens(k.title), titleTokens(role.title)) >= 0.8);
    if (twin) Object.assign(twin, { text, folder: d, source: `${twin.source} + applications/${d}` }); else out.push(role);
  }
  return out;
}

function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...b] = rows.filter((r) => r.some(Boolean));
  return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}

// ---------------------------------------------------------------- CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i > -1 ? argv[i + 1] : undefined; };
  const ws = path.resolve(opt('workspace') || '.');
  const role = { company: opt('company'), title: opt('title'), url: opt('url'), text: opt('text') && existsSync(opt('text')) ? readFileSync(opt('text'), 'utf8') : undefined };
  if (!role.company || !role.title) { console.error('Usage: same-role.mjs --company "<Company>" --title "<Title>" [--url <posting link>] [--text <posting.md>]'); process.exit(2); }
  const known = knownRoles(ws).filter((k) => !opt('self') || k.folder !== opt('self'));
  const hits = known.map((k) => ({ k, r: compare(role, k) })).filter((x) => x.r.same);
  const seen = new Set();
  const all = hits.filter(({ k }) => { const key = `${k.company}|${k.title}|${k.source}`; if (seen.has(key)) return false; seen.add(key); return true; });
  const own = all.filter(({ k }) => k.prepared), uniq = all.filter(({ k }) => !k.prepared);
  for (const { k, r } of own) console.log(`PREPARED  ${k.company}, ${k.title}  (${k.source}: a folder with nothing sent from it; ${r.why}). Not counted as an earlier application; use that folder, never a second one.`);
  const maybes = known.map((k) => ({ k, r: compare(role, k) })).filter((x) => x.r.maybe);
  if (!uniq.length && maybes.length) {
    for (const { k, r } of maybes) console.log(`CHECK     ${k.company}, ${k.title}  (${k.source}; ${r.why}). Pass --text with the posting to decide.`);
    process.exit(3);
  }
  if (!uniq.length) { console.log(`New: no earlier application or saved posting matches ${role.company}, ${role.title}.`); process.exit(0); }
  for (const { k, r } of uniq) console.log(`SAME JOB  ${k.company}, ${k.title}  (${k.source}${k.status ? `, ${k.status}` : ''}; ${r.why})`);
  process.exit(1);
}
