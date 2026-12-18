
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { companyKey, preferCopy } from './same-role.mjs';
import { politeGet, UNKNOWN } from './polite-fetch.mjs';
import { regexSetting } from './profile-config.mjs';


if (!process.env.UV_THREADPOOL_SIZE) {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, UV_THREADPOOL_SIZE: '64' } });
  process.exit(r.status ?? 1);
}
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i > -1 ? argv[i + 1] : d; };
const ws = path.resolve(opt('workspace', '.'));
const DAYS = Number(opt('days', 14));
const MAX_NEW = Number(opt('max-new', 25));
const today = new Date().toISOString().slice(0, 10);
const now = Date.now();
const here = path.dirname(fileURLToPath(import.meta.url));

// Same title filters as find-jobs.mjs. The person's own lists can live in profile/config.json (search.discover.want,
// .not, .off); the patterns below are the fallback.
const WANT = regexSetting(ws, 'search.discover.want', /\b(product design|designer|design engineer|design lead|head of design|design director|director of design|creative director|chief of staff|chief design officer|chief creative officer|chief product officer|head of product\b(?! marketing| operations| ops)|vp,? (of )?(design|product)\b(?! marketing| operations| ops)|vice president,? (of )?(design|product)\b(?! marketing| operations| ops)|art director|design technologist|ux|user experience|design manager|founding design|staff design|principal design)/i);
const NOT = regexSetting(ws, 'search.discover.not', /\b(chip|asic|soc|silicon|analog|rf|pcb|mechanical|electrical|hardware design engineer|physical design|design verification|verification|structural|civil|interior|instructional|learning|curriculum|game designer|level designer|sound designer|intern|internship|apprentice|fashion|packaging|landscape|architectural|circuit|fpga|layout engineer|power|thermal|database design|clinical|experience manager|guest experience|customer experience|member experience|employee experience|candidate experience|patient experience)\b/i);
const OFF = regexSetting(ws, 'search.discover.off', /\b(overhead line|ohl|cad|drafter|draughts\w*|3d artist|video editor|electronics|microwave)\b/i);
const fits = (title) => WANT.test(title || '') && !NOT.test(title || '') && !OFF.test(title || '');
const fresh = (t, days = DAYS) => !t || (now - t) / 864e5 <= days;
const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&#x2F;/g, '/').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

// --pool: is the fresh pool running dry? Reads the daily find outputs (applications/_search/<date>.json)
// and counts design roles seen for the first time each day. Two dry days in a row (fewer than --dry new
// roles) means the boards on file are used up: scout for new sources (references/job-search.md, Pool check).
if (argv.includes('--pool')) {
  const DRY = Number(opt('dry', 10));
  const dir = path.join(ws, 'applications', '_search');
  const files = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const seenUrls = new Set(), days = [];
  for (const f of files) {
    let d; try { d = JSON.parse(readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    const urls = (d.roles || []).map((r) => r.url).filter(Boolean);
    days.push({ date: f.slice(0, 10), roles: urls.length, fresh: urls.filter((u) => !seenUrls.has(u)).length, boards: d.read ?? d.boards });
    urls.forEach((u) => seenUrls.add(u));
  }
  const recent = days.slice(1).slice(-7); // the first file has nothing to compare with
  for (const d of recent) console.log(`${d.date}  ${String(d.fresh).padStart(3)} new design roles (of ${d.roles} in the window, ${d.boards} boards)`);
  const log = path.join(dir, 'sources-log.csv');
  if (existsSync(log)) {
    const rows = readFileSync(log, 'utf8').trim().split('\n').slice(1).map((l) => l.split(','));
    const last = rows.map((r) => r[0]).sort().at(-1);
    const week = rows.filter((r) => (Date.parse(last) - Date.parse(r[0])) / 864e5 < 7);
    const sum = {};
    for (const [, src, fit, fresh, reached] of week) { sum[src] ??= { fit: 0, fresh: 0, days: 0, down: 0 }; sum[src].fit += +fit; sum[src].fresh += +fresh; sum[src].days++; if (reached === 'no') sum[src].down++; }
    console.log(`Sources, last 7 days of discover: ${Object.entries(sum).map(([k, v]) => `${k} ${v.fit} roles/${v.fresh} new-company${v.down ? ` (${v.down} days unreachable)` : ''}`).join('; ')}`);
    const dead = Object.entries(sum).filter(([k, v]) => v.days >= 5 && v.fit === 0 && k !== 'techcrunch').map(([k]) => k);
    if (dead.length) console.log(`Gave nothing in 5+ days: ${dead.join(', ')} (candidates to drop)`);
  }
  const lastTwo = recent.slice(-2);
  const dry = lastTwo.length === 2 && lastTwo.every((d) => d.fresh < DRY);
  console.log(dry ? `POOL: DRY (under ${DRY} new design roles on each of the last two days). Scout for new sources this run.` : `POOL: OK`);
  process.exit(0);
}

async function get(url, as = 'json') {
  const d = await politeGet(url, { as });
  return d === UNKNOWN ? null : d;
}

const roles = [], companies = [], errors = [];
const role = (source, company, title, location, url, published, days = DAYS) => {
  if (company && fits(title) && fresh(published, days)) roles.push({ source, company: company.trim(), title: title.trim(), location: (location || '').trim(), url, published: published ? new Date(published).toISOString().slice(0, 10) : null });
};

async function hn() {
  const s = await get('https://hn.algolia.com/api/v1/search_by_date?query=%22who%20is%20hiring%22&tags=story,author_whoishiring');
  const story = s?.hits?.find((h) => /who is hiring/i.test(h.title));
  if (!story) return errors.push('hn: no thread');
  const t = await get(`https://hn.algolia.com/api/v1/items/${story.objectID}`);
  for (const c of t?.children || []) {
    const text = strip(c.text);
    const first = text.split(/(?<=\S) {2,}| \| (?=[A-Z][a-z]+ [A-Z]|https?:)/)[0];
    const parts = text.slice(0, 300).split('|').map((x) => x.trim());
    if (parts.length < 2) continue;
    const title = parts.find((p) => fits(p)) || (fits(text.slice(0, 600)) ? (text.slice(0, 600).match(WANT) || [])[0] : '');
    if (!title) continue;
    const loc = parts.find((p) => /remote|onsite|hybrid|\b[A-Z][a-z]+, [A-Z]{2}\b|london|berlin|new york|san francisco|europe|emea|worldwide/i.test(p)) || '';
    const url = (String(c.text).match(/href="([^"]+)"/) || [])[1]?.replace(/&#x2F;/g, '/');
    // The thread opens on the 1st and most posts come in its first week, so it is read for a month and a half.
    role('hn', parts[0].replace(/\(.*?\)/g, '').slice(0, 60), title, loc, url || `https://news.ycombinator.com/item?id=${c.id}`, Date.parse(c.created_at), 45);
    void first;
  }
}
async function remotive() {
  const d = await get('https://remotive.com/api/remote-jobs?category=design');
  if (!d?.jobs) return errors.push('remotive: no answer');
  for (const j of d.jobs) role('remotive', j.company_name, j.title, j.candidate_required_location, j.url, Date.parse(j.publication_date));
}
async function himalayas() {
  let cursor = '', pages = 0;
  while (pages++ < 5) {
    const d = await get(`https://himalayas.app/jobs/api?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    if (!d?.jobs) { if (pages === 1) errors.push('himalayas: no answer'); break; }
    for (const j of d.jobs) role('himalayas', j.companyName, j.title, (j.locationRestrictions || []).join(', ') || 'anywhere', j.applicationLink, Number(j.pubDate) * 1000);
    const oldest = Math.min(...d.jobs.map((j) => Number(j.pubDate) * 1000));
    if (!d.nextCursor || !fresh(oldest)) break;
    cursor = d.nextCursor;
  }
}
async function jobicy() {
  const d = await get('https://jobicy.com/api/v2/remote-jobs?count=100&tag=design');
  if (!d?.jobs) return errors.push('jobicy: no answer');
  for (const j of d.jobs) role('jobicy', j.companyName, strip(j.jobTitle), j.jobGeo, j.url, Date.parse(j.pubDate));
}
async function wwr() {
  const t = await get('https://weworkremotely.com/categories/remote-design-jobs.rss', 'text');
  if (!t) return errors.push('wwr: no answer');
  for (const item of t.match(/<item>[\s\S]*?<\/item>/g) || []) {
    const f = (tag) => strip((item.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, ''));
    const [company, ...title] = f('title').split(':');
    role('wwr', company, title.join(':'), f('region'), f('link') || f('guid'), Date.parse(f('pubDate')));
  }
}
async function techcrunch() {
  const t = await get('https://techcrunch.com/category/fundraising/feed/', 'text');
  if (!t) return errors.push('techcrunch: no answer');
  for (const item of t.match(/<item>[\s\S]*?<\/item>/g) || []) {
    const title = strip((item.match(/<title>([\s\S]*?)<\/title>/) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, ''));
    const when = Date.parse(strip((item.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]));
    // "Agent identity startup Acmeio lands Example Ventures ..." -> Acmeio
    const m = title.match(/((?:[A-Z][\w.&'-]*\s){0,2}[A-Z][\w.&'-]*)\s+(?:raises|lands|secures|closes|nabs|bags|snags|gets|banks|pulls in|scores|grabs)\b/);
    if (m && fresh(when)) companies.push({ source: 'techcrunch', company: m[1].trim(), why: title, published: new Date(when).toISOString().slice(0, 10) });
  }
}

const rss = (t) => (t.match(/<item>[\s\S]*?<\/item>/g) || []).map((item) => (tag) => strip((item.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, '')));
async function dribbble() {
  const t = await get('https://dribbble.com/jobs.rss', 'text');
  if (!t) return errors.push('dribbble: no answer');
  for (const f of rss(t)) {
    // "Quip is hiring for a position of Senior Product Designer, Mobile in Remote - United States & Canada"
    const m = f('title').match(/^(.*?) is hiring for a position of (.*) in (.*)$/);
    if (m) role('dribbble', m[1], m[2], m[3], f('link').replace(/\?source=feed$/, ''), Date.parse(f('pubDate')));
  }
}
const atSplit = (t) => { const i = t.lastIndexOf(' at '); return i > 0 ? [t.slice(0, i), t.slice(i + 4)] : [t, '']; };
async function rwfa() {
  const t = await get('https://www.realworkfromanywhere.com/remote-design-jobs/rss.xml', 'text');
  if (!t) return errors.push('rwfa: no answer');
  for (const f of rss(t)) { const [title, company] = atSplit(f('title')); role('rwfa', f('author') || company, title, 'anywhere', f('link') || f('guid'), Date.parse(f('pubDate'))); }
}
async function nodesk() {
  const t = await get('https://nodesk.co/remote-jobs/design/index.xml', 'text');
  if (!t) return errors.push('nodesk: no answer');
  for (const f of rss(t)) { const [title, company] = atSplit(f('title')); role('nodesk', company, title, 'remote', f('link') || f('guid'), Date.parse(f('pubDate'))); }
}
async function nomads() {
  const d = await get('https://www.workingnomads.com/api/exposed_jobs/');
  if (!Array.isArray(d)) return errors.push('nomads: no answer');
  for (const j of d) role('nomads', j.company_name, j.title, j.location || 'remote', j.url, Date.parse(j.pub_date));
}
async function fourday() {
  const d = await get('https://4dayweek.io/api');
  if (!Array.isArray(d?.jobs)) return errors.push('fourday: no answer');
  for (const j of d.jobs) if (String(j.is_remote) === 'True' || j.is_remote === true) role('fourday', j.company_name, j.title, j.location_original || [j.location_country, j.location_continent].filter(Boolean).join(', ') || 'remote', j.url, Number(j.posted) * 1000);
}
async function crypto() {
  const t = await get('https://cryptocurrencyjobs.co/index.xml', 'text');
  if (!t) return errors.push('crypto: no answer');
  for (const f of rss(t)) {
    // "Product UX/UI Designer-Acmeio at Acmeio Network"
    const m = f('title').match(/^(.*) at ([^@]+)$/);
    if (m) role('crypto', m[2], m[1], '', f('link'), Date.parse(f('pubDate')));
  }
}
async function remoteok() {
  const d = await get('https://remoteok.com/api');
  if (!Array.isArray(d)) return errors.push('remoteok: no answer');
  for (const j of d.slice(1)) role('remoteok', j.company, j.position, j.location || 'remote', j.url, Date.parse(j.date));
}
async function arbeitnow() {
  const d = await get('https://www.arbeitnow.com/api/job-board-api');
  if (!d?.data) return errors.push('arbeitnow: no answer');
  for (const j of d.data) role('arbeitnow', j.company_name, j.title, `${j.location}${j.remote ? ' (remote)' : ''}`, j.url, Number(j.created_at) * 1000);
}
async function hnjobs() {
  const d = await get('https://hn.algolia.com/api/v1/search_by_date?tags=job&hitsPerPage=200');
  if (!d?.hits) return errors.push('hnjobs: no answer');
  for (const h of d.hits) {
    // "Tasklet (YC P26) Is Hiring a Head of Design Engineering"
    const m = (h.title || '').match(/^(.*?)\s*(?:\(YC [^)]*\))?\s+(?:is|are) hiring\b(.*)$/i);
    if (m) role('hnjobs', m[1], m[2].replace(/^\s*(?:an?|for)\s+/i, '') || h.title, '', h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, Date.parse(h.created_at));
  }
}

const known = new Set();
for (const f of ['data/job-boards.json', 'data/extra-boards.json', 'data/watch-companies.json']) {
  const p = path.join(ws, f);
  if (!existsSync(p)) continue;
  const d = JSON.parse(readFileSync(p, 'utf8'));
  for (const b of d.boards || d.companies || (Array.isArray(d) ? d : [])) known.add(companyKey(b.company || b.name));
}

await Promise.all([hn(), himalayas(), jobicy(), wwr(), techcrunch(), dribbble(), crypto(), remoteok(), arbeitnow(), hnjobs(), rwfa(), nodesk(), nomads(), fourday()]);
// The feeds answer in any order. Put them in a fixed order (each feed keeps its own) so the leads file does not depend
// on which answered first, and keep one copy of a job found in two feeds, always the same one: the company's own
// careers page, then an ATS board, then an aggregator; then the earliest published; then the address (same-role.mjs,
// preferCopy). The kept copy stays where its job first appears.
const SOURCES = ['hn', 'himalayas', 'jobicy', 'wwr', 'dribbble', 'crypto', 'remoteok', 'arbeitnow', 'hnjobs', 'rwfa', 'nodesk', 'nomads', 'fourday'];
roles.sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source));
errors.sort();
const pick = new Map();
for (const r of roles) {
  const k = `${companyKey(r.company)}|${r.title.toLowerCase()}`;
  if (!pick.has(k) || preferCopy(r, pick.get(k)) < 0) pick.set(k, r);
}
const leads = [...pick.values()].map((r) => ({ ...r, onBoardList: known.has(companyKey(r.company)) }));
const newNames = [...new Map([...leads.filter((r) => !r.onBoardList).map((r) => [companyKey(r.company), r.company]),
  ...companies.filter((c) => !known.has(companyKey(c.company))).map((c) => [companyKey(c.company), c.company])]).values()];

const out = path.join(ws, 'applications', '_search', `${today}-leads.json`);
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ ranAt: new Date().toISOString(), days: DAYS, errors, roles: leads, funded: companies, newCompanies: newNames }, null, 2));
const by = (k) => leads.filter((r) => r.source === k).length;
console.log(`Leads: ${leads.length} design roles (${SOURCES.map((k) => `${k} ${by(k)}`).join(', ')}), ${companies.length} funded companies. ${newNames.length} companies not on the board lists. -> ${path.relative(ws, out)}`);
// One row per source per day: what it gave, so the pool check can tell a dead source from a good one.
const logFile = path.join(ws, 'applications', '_search', 'sources-log.csv');
if (!existsSync(logFile)) writeFileSync(logFile, 'date,source,fit_roles,new_company_roles,reached\n');
const failed = (k) => errors.some((e) => e.startsWith(`${k}:`));
appendFileSync(logFile, [...SOURCES, 'techcrunch'].map((k) => [today, k,
  k === 'techcrunch' ? companies.length : by(k),
  k === 'techcrunch' ? companies.filter((c) => !known.has(companyKey(c.company))).length : leads.filter((r) => r.source === k && !r.onBoardList).length,
  failed(k) ? 'no' : 'yes'].join(',')).join('\n') + '\n');
if (errors.length) console.log(`Not reached: ${errors.join('; ')}`);

if (argv.includes('--write-boards') && newNames.length) {
  const batch = newNames.slice(0, MAX_NEW);
  console.log(`Looking for the careers boards of ${batch.length} new companies (add-boards.mjs --write) ...`);
  try {
    process.stdout.write(execFileSync('node', [path.join(here, 'add-boards.mjs'), '--workspace', ws, '--write', ...batch], { encoding: 'utf8', timeout: 30 * 60000 }));
  } catch (e) { console.log(`add-boards stopped: ${String(e.message).slice(0, 200)}`); }
}
