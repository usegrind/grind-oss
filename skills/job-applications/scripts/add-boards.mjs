#!/usr/bin/env node
// Turns company names into job boards the finder reads.
//
//   node add-boards.mjs [Name | Name=domain.com ...] [--from <wellfound-companies.json>] [--all]
//                       [--workspace .] [--skip-hq <Country,...>] [--sector <s>] [--write]
//
// Run from the person's workspace. Input: companies named on the command line,
// and the new entries in the inbox watcher's wellfound-companies.json (default
// ~/Library/Application Support/Grind/inbox/wellfound-companies.json;
// read when no names are given, or when --from is). --all re-reads entries
// already handled.
//
// For each company not already in data/job-boards.json, data/extra-boards.json
// or data/watch-companies.json, it probes the public APIs of the seven systems
// find-jobs.mjs reads (Greenhouse, Ashby, Lever, Workable, SmartRecruiters, Gem,
// BambooHR) with slug variants of the name, then looks for an ATS link in the
// company's careers page (domain given as Name=domain.com, else guessed). A
// board counts only if it answers with jobs and its name matches the company
// (the API's own company name, or the name appearing in its postings), because
// short slugs are often taken by another company.
//
// Companies headquartered in a country the person excludes are skipped: the
// country comes from --skip-hq, or from "headquartered in <Country>" in the
// workspace's profile/targeting.md, along with any companies that line names.
//
// Prints a proposal. With --write: boards are appended to data/extra-boards.json,
// companies without one to data/watch-companies.json (for a weekly check in the
// browser), and each Wellfound entry's status is updated. Never opens wellfound.com.

import { politeGet, UNKNOWN as POLITE_UNKNOWN } from './polite-fetch.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';


if (!process.env.UV_THREADPOOL_SIZE) {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, UV_THREADPOOL_SIZE: '64' } });
  process.exit(r.status ?? 1);
}
const argv = process.argv.slice(2);
const FLAGS_WITH_VALUE = new Set(['--from', '--workspace', '--skip-hq', '--sector']);
const opt = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const has = (name) => argv.includes(`--${name}`);
const names = argv.filter((a, i) => !a.startsWith('--') && !FLAGS_WITH_VALUE.has(argv[i - 1]));

const WS = opt('workspace', '.');
const WRITE = has('write');
const DEFAULT_INBOX = join(homedir(), 'Library/Application Support/Grind/inbox/wellfound-companies.json');
const FROM = opt('from', names.length ? null : DEFAULT_INBOX);
const DEADLINE = Date.now() + Number(opt('budget', 420)) * 1000;
const overBudget = () => Date.now() > DEADLINE;
const today = new Date().toISOString().slice(0, 10);
const paths = {
  boards: join(WS, 'data/job-boards.json'),
  extra: join(WS, 'data/extra-boards.json'),
  watch: join(WS, 'data/watch-companies.json'),
  targeting: join(WS, 'profile/targeting.md'),
};

const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback);
// Same style as the existing files: 1-space indent, no trailing newline. Written to a temp file first. A new person has no data folder yet.
const writeJson = (p, data) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(`${p}.tmp`, JSON.stringify(data, null, 1)); renameSync(`${p}.tmp`, p); };

// ---------- names and keys ----------

const SUFFIX = new Set(['inc', 'incorporated', 'ltd', 'limited', 'llc', 'gmbh', 'co', 'corp', 'corporation', 'company', 'hq', 'labs', 'lab',
  'ai', 'app', 'io', 'technologies', 'technology', 'tech', 'software', 'the', 'group', 'holdings', 'plc', 'sa', 'bv', 'ag']);
const words = (s) => (s || '').replace(/\(.*?\)/g, ' ').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
const core = (s) => { const w = words(s); const c = w.filter((x) => !SUFFIX.has(x)); return (c.length ? c : w).join(''); };
const keysOf = (name, slug) => {
  const k = new Set([words(name).join(''), core(name)]);
  if (slug) { const s = String(slug).toLowerCase(); k.add(s.replace(/[^a-z0-9]/g, '')); k.add(core(s.split('.')[0].replace(/[-_]/g, ' '))); }
  k.delete('');
  return k;
};

function slugVariants(name, extra = []) {
  const base = (name || '').replace(/\(.*?\)/g, '').trim();
  const w = words(base);
  const c = w.filter((x) => !SUFFIX.has(x));
  const coreJoined = (c.length ? c : w).join('');
  const v = [w.join(''), w.join('-'), coreJoined, c.join('-'), `${coreJoined}hq`, `${coreJoined}labs`, `${coreJoined}ai`, `get${coreJoined}`,
    ...extra.map((x) => x.toLowerCase())];
  return [...new Set(v.filter((s) => s && s.length >= 2))];
}

// ---------- HTTP ----------

// Returns the body, null when the answer is a clear no (404, a redirect, not JSON), or UNKNOWN when the
// system did not answer (rate limit, server error, network) after retries. UNKNOWN is never read as "no board".
const UNKNOWN = Symbol('unknown');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Every call goes through polite-fetch: paced per host (Workable one at a time, six seconds apart), resting a
// host after its second block in a run and remembering why (references/rate-limits.md).
async function get(url, { json = true, timeout = 15000, tries = 3 } = {}) {
  if (overBudget()) return UNKNOWN;   // no new requests past the budget; in-flight ones finish on their own timeouts
  const d = await politeGet(url, { as: json ? 'json' : 'text', timeout, tries, init: { redirect: json ? 'manual' : 'follow' } });
  return d === POLITE_UNKNOWN ? UNKNOWN : d;
}

// Run fn over items with at most n in flight.
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

// ---------- the seven systems ----------
// Each returns null (no board), UNKNOWN (no answer) or {roles, boardName, text: postings text for the name check, locations}.

const PROBES = {
  async ashby(s) {
    const d = await get(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(s)}`);
    if (d === UNKNOWN) return d;
    if (!d?.jobs) return null;
    return { roles: d.jobs.length, boardName: null, text: d.jobs.slice(0, 20).map((j) => j.descriptionPlain || '').join(' '),
      locations: d.jobs.flatMap((j) => [j.location, ...(j.secondaryLocations || []).map((x) => x.location)]) };
  },
  async greenhouse(s) {
    if (/[^a-z0-9-]/i.test(s)) return null;
    const [jobs, board] = await Promise.all([get(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`), get(`https://boards-api.greenhouse.io/v1/boards/${s}`)]);
    if (jobs === UNKNOWN) return jobs;
    if (!jobs?.jobs) return null;
    return { roles: jobs.jobs.length, boardName: board === UNKNOWN ? null : board?.name || null, text: '', locations: jobs.jobs.map((j) => j.location?.name) };
  },
  async lever(s) {
    const d = await get(`https://api.lever.co/v0/postings/${encodeURIComponent(s)}?mode=json`);
    if (d === UNKNOWN) return d;
    if (!Array.isArray(d)) return null;
    return { roles: d.length, boardName: null, text: d.slice(0, 20).map((j) => `${j.descriptionPlain || ''} ${j.additionalPlain || ''}`).join(' '),
      locations: d.flatMap((j) => [j.categories?.location, ...(j.categories?.allLocations || [])]) };
  },
  async workable(s) {
    const d = await get(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(s)}`);
    if (d === UNKNOWN) return d;
    if (!d?.jobs) return null;
    return { roles: d.jobs.length, boardName: d.name || null, text: '', locations: d.jobs.map((j) => [j.city, j.country].filter(Boolean).join(', ')) };
  },
  async smartrecruiters(s) {
    // Any id answers 200 here, so a board counts only with postings.
    const d = await get(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(s)}/postings?limit=100`);
    if (d === UNKNOWN) return d;
    if (!d?.totalFound) return null;
    return { roles: d.totalFound, boardName: d.content?.[0]?.company?.name || null, text: '', locations: (d.content || []).map((j) => j.location?.fullLocation) };
  },
  async gem(s) {
    const d = await get(`https://api.gem.com/job_board/v0/${encodeURIComponent(s)}/job_posts/`);
    if (d === UNKNOWN) return d;
    if (!Array.isArray(d)) return null;
    return { roles: d.length, boardName: null, text: d.slice(0, 20).map((j) => j.content_plain || '').join(' '), locations: d.map((j) => j.location?.name) };
  },
  async bamboohr(s) {
    if (!/^[a-z0-9-]+$/i.test(s)) return null;
    const d = await get(`https://${s}.bamboohr.com/careers/list`);
    if (d === UNKNOWN) return d;
    if (!Array.isArray(d?.result)) return null;
    const info = await get(`https://${s}.bamboohr.com/careers/company-info`);
    return { roles: d.result.length, boardName: info === UNKNOWN ? null : info?.result?.name || null, text: '',
      locations: d.result.map((j) => [j.atsLocation?.city || j.location?.city, j.atsLocation?.country].filter(Boolean).join(', ')) };
  },
};

// ATS links in a careers page's source, as [ats, slug].
const PAGE_LINKS = [
  ['ashby', /jobs\.ashbyhq\.com\/([\w.%-]+)/gi],
  ['greenhouse', /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=)?([\w-]+)/gi],
  ['greenhouse', /boards-api\.greenhouse\.io\/v1\/boards\/([\w-]+)/gi],
  ['lever', /jobs\.(?:eu\.)?lever\.co\/([\w.-]+)/gi],
  ['workable', /apply\.workable\.com\/(?:api\/v\d\/widget\/accounts\/)?([\w-]+)/gi],
  ['workable', /\/\/([\w-]+)\.workable\.com/gi],
  ['smartrecruiters', /(?:jobs|careers)\.smartrecruiters\.com\/([\w-]+)/gi],
  ['gem', /jobs\.gem\.com\/([\w-]+)/gi],
  ['bamboohr', /\/\/([\w-]+)\.bamboohr\.com/gi],
];
const NOT_SLUGS = new Set(['embed', 'api', 'www', 'jobs', 'careers', 'v1', 'apply', 'static', 'assets', 'images', 'app']);

// ---------- name check and region ----------

function nameCheck(company, hit) {
  const want = core(company);
  if (hit.boardName) return core(hit.boardName) === want || words(hit.boardName).join('') === words(company).join('') ? 'match' : 'mismatch';
  const first = (company || '').replace(/\(.*?\)/g, '').trim();
  const rx = new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return hit.text && rx.test(hit.text) ? 'mentioned' : 'unverified';
}

const REGIONS = [
  ['uk', /\b(united kingdom|uk|england|scotland|london|manchester|edinburgh)\b/i],
  ['na', /\b(united states|usa|canada|new york|san francisco|seattle|austin|boston|chicago|los angeles|toronto|vancouver|americas)\b/i],
  ['na', /\b(US|[A-Z][a-z]+, (CA|NY|WA|TX|MA|IL|CO|GA|FL|NC|VA|OR|UT|NJ|PA|AZ|MN|MI|OH|TN|DC))\b/],
  ['eu', /\b(germany|france|spain|netherlands|ireland|portugal|italy|poland|sweden|denmark|finland|norway|austria|switzerland|belgium|czech|berlin|paris|amsterdam|dublin|madrid|barcelona|lisbon|munich|stockholm|warsaw|zurich|europe|emea)\b/i],
  ['apac', /\b(australia|new zealand|singapore|japan|korea|hong kong|philippines|indonesia|vietnam|sydney|melbourne|tokyo|apac)\b/i],
  ['india', /\b(india|bangalore|bengaluru|mumbai|delhi|hyderabad|pune|gurgaon|noida)\b/i],
  ['africa', /\b(kenya|nigeria|south africa|ghana|egypt|rwanda|lagos|cape town|johannesburg|africa)\b/i],
  ['latam', /\b(brazil|mexico|argentina|colombia|chile|latam|são paulo|sao paulo)\b/i],
];
function region(locations) {
  const count = {};
  for (const l of locations.filter(Boolean)) {
    const r = REGIONS.find(([, rx]) => rx.test(l));
    if (r) count[r[0]] = (count[r[0]] || 0) + 1;
  }
  const sorted = Object.entries(count).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((s, [, n]) => s + n, 0);
  if (!total) return 'global';
  return sorted[0][1] / total >= 0.6 ? sorted[0][0] : 'global';
}

// ---------- excluded headquarters ----------

// Well-known companies headquartered in a country, for countries a person may exclude. Lowercase core names.
const KNOWN_HQ = {
  nigeria: ['paywell', 'flutterwave', 'moniepoint', 'teamapt', 'kuda', 'opay', 'interswitch', 'piggyvest', 'cowrywise', 'paga', 'carbon',
    'jumia', 'risevest', 'chowdeck', 'termii', 'bumpa', 'mono', 'okra', 'brass', 'prospa', 'kobo360', 'gokada', 'heliumhealth', 'releaf',
    'seamlesshr', 'sendbox', 'fairmoney', 'palmpay', 'lidya', 'thriveagric', 'farmcrowdy', 'reliancehmo', 'bamboo', 'trove', 'sterling', 'gtbank'],
};
const COUNTRY_PLACES = { nigeria: /\b(nigeria|lagos|port harcourt|ibadan|kano|enugu)\b/i };

function excludedHq() {
  const countries = new Set((opt('skip-hq') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  const named = new Set();
  if (!opt('skip-hq') && existsSync(paths.targeting)) {
    for (const line of readFileSync(paths.targeting, 'utf8').split('\n')) {
      const m = line.match(/headquartered in ([A-Z][a-z]+(?: [A-Z][a-z]+)*)/);
      if (!m) continue;
      countries.add(m[1].trim().toLowerCase());
      const out = line.match(/((?:[A-Z][\w.&-]*(?: [A-Z][\w.&-]*)*)(?:, [A-Z][\w.&-]*(?: [A-Z][\w.&-]*)*)*,? and [A-Z][\w.&-]*(?: [A-Z][\w.&-]*)*) are out/);
      if (out) out[1].split(/, | and /).forEach((n) => named.add(core(n)));
    }
  }
  const known = new Set([...named, ...[...countries].flatMap((c) => KNOWN_HQ[c] || [])]);
  const places = [...countries].map((c) => COUNTRY_PLACES[c] || new RegExp(`\\b${c}\\b`, 'i'));
  return { countries: [...countries], known, places };
}

// ---------- main ----------

const entryKey = (e) => e.wellfound_slug || words(e.company).join('');

async function probeCompany(c, hq) {
  const domains = c.domain ? [c.domain] : [];
  const variants = slugVariants(c.company, [c.wellfound_slug, ...domains.map((d) => d.split('.')[0])].filter(Boolean));
  const ashbyExtra = [...domains, ...['com', 'ai', 'io'].map((t) => `${core(c.company)}.${t}`)];
  // Lever ids can be case-sensitive: also try the name as written.
  const leverExtra = [c.company.replace(/\(.*?\)/g, '').replace(/[^A-Za-z0-9]/g, '')].filter((x) => !variants.includes(x));
  const extra = { ashby: ashbyExtra, lever: leverExtra };
  const tries = [];
  // Workable rate-limits after a few dozen calls, so it gets only the likeliest slugs.
  for (const ats of Object.keys(PROBES)) for (const s of ats === 'workable' ? variants.slice(0, 4) : [...variants, ...(extra[ats] || [])]) tries.push([ats, s]);

  const unanswered = new Set();
  const hitsFrom = async (pairs, via) => (await pool(pairs, 10, async ([ats, s]) => {
    const r = await PROBES[ats](s);
    if (r === UNKNOWN) { unanswered.add(ats); return null; }
    return r && { ats, slug: s, via, ...r, check: nameCheck(c.company, r) };
  })).filter(Boolean);

  // Lever and SmartRecruiters ids can differ only by case: keep one of each board.
  // The first variant tried (lowercase) wins.
  const dedupe = (hits) => { const m = new Map(); for (const h of hits) { const k = `${h.ats}:${h.slug.toLowerCase()}`; if (!m.has(k)) m.set(k, h); } return [...m.values()]; };
  let hits = dedupe(await hitsFrom(tries, 'name'));
  let careersUrl = c.careers_url || null;

  const good = (h) => h.roles > 0 && (h.check === 'match' || h.check === 'mentioned');
  if (!hits.some(good)) {
    const guesses = c.domain ? [c.domain] : ['com', 'ai', 'io', 'co'].map((t) => `${core(c.company)}.${t}`);
    const pages = guesses.flatMap((d) => [`https://${d}/careers`, `https://${d}/jobs`, `https://${d}`]);
    const found = new Set();
    const fetched = await pool(pages, 8, async (url) => [url, await get(url, { json: false, timeout: 8000, tries: 1 })]);
    for (const [url, html] of fetched) {
      if (typeof html !== 'string') continue;
      let any = false;
      for (const [ats, rx] of PAGE_LINKS) for (const m of html.matchAll(rx)) {
        const s = decodeURIComponent(m[1]).replace(/\.$/, '');
        if (!NOT_SLUGS.has(s.toLowerCase())) { found.add(`${ats} ${s}`); any = true; }
      }
      if (any || (!careersUrl && /\/(careers|jobs)$/.test(url) && /\b(careers|open (roles|positions)|join us|jobs)\b/i.test(html))) careersUrl = careersUrl || url;
      if (any) break;
    }
    hits = dedupe([...hits, ...await hitsFrom([...found].map((x) => x.split(' ')), 'careers page')]);
  }

  const order = { match: 0, mentioned: 1, unverified: 2, mismatch: 3 };
  hits.sort((a, b) => order[a.check] - order[b.check] || b.roles - a.roles);
  const best = hits.find(good) || null;
  const locs = best ? best.locations : [];
  const inCountry = hq.places.length ? locs.filter((l) => l && hq.places.some((rx) => rx.test(l))).length : 0;
  return { hits, best, careersUrl, region: best ? region(locs) : null, inCountry, located: locs.filter(Boolean).length, unanswered: [...unanswered] };
}

async function main() {
  const known = [];
  for (const [file, label] of [[paths.boards, 'job-boards'], [paths.extra, 'extra-boards']]) {
    for (const b of readJson(file, { boards: [] }).boards) known.push({ keys: keysOf(b.company, b.slug), label: `${label}: ${b.company} (${b.ats}/${b.slug})` });
  }
  const watch = readJson(paths.watch, null);
  for (const w of watch?.companies || []) known.push({ keys: keysOf(w.company), label: `watch list: ${w.company}` });
  const isKnown = (name, slug) => { const k = keysOf(name, slug); return known.find((x) => [...k].some((y) => x.keys.has(y))); };

  // Input: names from the command line, then Wellfound entries.
  const input = names.map((n) => { const [company, domain] = n.split('='); return { company: company.trim(), domain: domain?.trim() || null, source: 'command line' }; });
  let inbox = null;
  if (FROM) {
    if (!existsSync(FROM)) console.log(`No ${FROM} yet (no Wellfound alerts seen).`);
    else {
      inbox = readJson(FROM, { companies: [] });
      for (const e of inbox.companies || []) {
        if (!has('all') && e.status && e.status !== 'new') continue;
        input.push({ ...e, source: 'wellfound', entry: e });
      }
    }
  }
  if (!input.length) { console.log('Nothing to check.'); return; }

  const hq = excludedHq();
  const sector = opt('sector', 'unknown');
  const newBoards = [], newWatch = [], seen = new Set(), statuses = new Map();
  console.log(`${input.length} compan${input.length === 1 ? 'y' : 'ies'} to check. Excluding headquarters in: ${hq.countries.join(', ') || 'none'}.\n`);

  // Cheap checks first, then the remaining companies are probed a few at a time; results print in input order.
  const plan = input.map((c) => {
    const k = core(c.company);
    if (seen.has(k)) return { c, skip: 'repeated in this run, skipped', status: 'skipped: repeated' };
    seen.add(k);
    const dup = isKnown(c.company, c.wellfound_slug);
    if (dup) return { c, skip: `already listed (${dup.label})`, status: 'skipped: already listed' };
    if (hq.known.has(k)) return { c, skip: `EXCLUDED, headquartered in ${hq.countries.join('/') || 'an excluded country'} (known)`, status: 'skipped: excluded headquarters' };
    return { c };
  });
  await pool(plan.filter((p) => !p.skip), 3, async (p) => { if (overBudget()) { p.budget = true; return; } p.r = await probeCompany(p.c, hq); });
  const leftOver = plan.filter((p) => p.budget).length;
  if (leftOver) console.log(`Time budget reached: ${leftOver} compan${leftOver === 1 ? 'y' : 'ies'} not checked, left as new for the next run.\n`);

  for (const { c, skip, status, r } of plan) {
    const mark = (s) => { if (c.entry) statuses.set(entryKey(c.entry), s); };
    if (skip) { console.log(`- ${c.company}: ${skip}`); mark(status); continue; }
    if (!r) { console.log(`! ${c.company}: not checked (time budget). Left as new; run again later.`); continue; }
    const others = r.hits.filter((h) => h !== r.best).map((h) => `${h.ats}/${h.slug} ${h.roles} roles, ${h.check}${h.boardName ? ` "${h.boardName}"` : ''}`);
    if (r.best && r.located && r.inCountry === r.located) {
      console.log(`- ${c.company}: EXCLUDED, all ${r.located} located roles on ${r.best.ats}/${r.best.slug} are in ${hq.countries.join('/')}`);
      mark('skipped: excluded headquarters');
      continue;
    }
    if (!r.best && r.unanswered.length) {
      console.log(`! ${c.company}: not decided, ${r.unanswered.join(', ')} did not answer (rate limit or outage). Left as new; run again later.`);
      continue;
    }
    if (r.best) {
      const row = { ats: r.best.ats, slug: r.best.slug, company: c.company, region: r.region, sector: c.sector || sector, roles: r.best.roles };
      newBoards.push(row);
      mark('board');
      console.log(`+ ${c.company}: ${row.ats}/${row.slug}, ${row.roles} roles, name ${r.best.check}${r.best.boardName ? ` ("${r.best.boardName}")` : ''}, region ${row.region}, via ${r.best.via}`
        + (r.inCountry ? `\n    note: ${r.inCountry} of ${r.located} roles in ${hq.countries.join('/')}; check where it is headquartered` : '')
        + (others.length ? `\n    also answered: ${others.join('; ')}` : '')
        + (r.unanswered.length ? `\n    not checked (no answer): ${r.unanswered.join(', ')}` : ''));
    } else {
      const zero = r.hits.find((h) => h.roles === 0 && h.check !== 'mismatch');
      const note = zero ? `board ${zero.ats}/${zero.slug} answers with no open roles; recheck`
        : r.hits.length ? `boards answered but the company name did not check out (${others.join('; ')}); confirm in the browser`
          : 'no public board on the seven systems; check the careers page';
      const row = { company: c.company, source: c.source, first_seen: c.first_seen || today, careers_url: r.careersUrl, note };
      if (c.wellfound_url) row.wellfound_url = c.wellfound_url;
      newWatch.push(row);
      mark('watch');
      console.log(`? ${c.company}: watch list. ${note}${r.careersUrl ? ` (careers page: ${r.careersUrl})` : ''}`);
    }
  }

  console.log(`\nProposal: ${newBoards.length} board(s) for data/extra-boards.json, ${newWatch.length} for data/watch-companies.json.`);
  if (newBoards.length) console.log(`Sector is "${sector}" unless given with --sector; edit it after writing if it matters.`);
  if (!WRITE) { console.log('Nothing written. Run again with --write to add them.'); return; }

  if (newBoards.length) {
    const extra = readJson(paths.extra, { about: 'Boards added in this workspace. Each answered its public API on the date checked.', boards: [] });
    extra.boards.push(...newBoards);
    writeJson(paths.extra, extra);
  }
  if (newWatch.length) {
    const w = watch || { about: 'Companies with no public board on the seven systems the finder reads (Greenhouse, Ashby, Lever, Workable, SmartRecruiters, Gem, BambooHR). Check each careers page in the browser once a week; when a board appears, move it to extra-boards.json.', companies: [] };
    w.companies.push(...newWatch);
    writeJson(paths.watch, w);
  }
  if (inbox && statuses.size) {
    // Re-read: the inbox watcher may have added companies while the boards were probed.
    const fresh = readJson(FROM, { companies: [] });
    for (const e of fresh.companies || []) if (statuses.has(entryKey(e))) { e.status = statuses.get(entryKey(e)); e.checked = today; }
    writeJson(FROM, fresh);
  }
  console.log(`Written: ${[newBoards.length && paths.extra, newWatch.length && paths.watch, inbox && statuses.size && FROM].filter(Boolean).join(', ')}`);
}

main();
