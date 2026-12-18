
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { compare, knownRoles, preferCopy } from './same-role.mjs';
import { politeGet, UNKNOWN } from './polite-fetch.mjs';
import { regexSetting } from './profile-config.mjs';


if (!process.env.UV_THREADPOOL_SIZE) {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, UV_THREADPOOL_SIZE: '64' } });
  process.exit(r.status ?? 1);
}
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const DAYS = Number(opt('days', 14));
const today = new Date().toISOString().slice(0, 10);
const OUT = opt('out', `applications/_search/${today}.json`);
const now = Date.now();

const boards = opt('boards', 'data/job-boards.json,data/extra-boards.json').split(',')
  .filter((f) => existsSync(f)).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).boards);
if (!boards.length) { console.error('No boards file found. Pass --boards <file.json>.'); process.exit(1); }

// Titles to keep, and design words that mean another field. Override with --want / --not. The person's own lists can
// live in profile/config.json (search.find_jobs.want, .not, .brand_work); the patterns below are the fallback.
const WANT = opt('want') ? new RegExp(opt('want'), 'i') : regexSetting('.', 'search.find_jobs.want', /\b(product design|designer|design engineer|design lead|head of design|design director|director of design|creative director|chief of staff|chief design officer|chief creative officer|chief product officer|head of product\b(?! marketing| operations| ops)|vp,? (of )?(design|product)\b(?! marketing| operations| ops)|vice president,? (of )?(design|product)\b(?! marketing| operations| ops)|art director|design technologist|ux|user experience|design manager|founding design|staff design|principal design)/i);
const NOT_FIELDS = opt('not') ? new RegExp(opt('not'), 'i') : regexSetting('.', 'search.find_jobs.not', /\b(chip|asic|soc|silicon|analog|rf|pcb|mechanical|electrical|hardware design engineer|physical design|design verification|verification|structural|civil|interior|industrial engineer|instructional|learning|curriculum|game designer|level designer|sound designer|solutions architect|intern|internship|apprentice|graphic design intern|fashion|packaging|landscape|architectural|tooling|mold|optical|photonics|circuit|fpga|layout engineer|firmware|mask design|co-design engineer|noise|power|thermal|test engineer|data design|database design|clinical|experience manager|guest experience|customer experience|member experience|employee experience|candidate experience|patient experience)\b/i);
// Brand work is not product design. A title that says product design stays,
// and so does Product Marketing Designer (product marketing designer roles are in when the work is in the product;
// the run reads the posting and skips it if the job is campaign or brand assets).
const BRAND_WORK = regexSetting('.', 'search.find_jobs.brand_work', /\b(brand|branding|graphic|graphics|marketing designer)\b/i);
const NOT = { test: (t) => NOT_FIELDS.test(t) || (!opt('not') && BRAND_WORK.test(t) && !/product (design|marketing design)/i.test(t)) };

// Every call goes through polite-fetch: paced per host, and it learns from blocks (references/rate-limits.md).
async function get(url, init) {
  const d = await politeGet(url, { init, as: 'json' });
  return d === UNKNOWN ? null : d;
}

const strip = (html) => (html || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ');

async function readBoard(b) {
  const out = [];
  let reached = false; // boards that only return title matches can answer with none
  if (b.ats === 'ashby') {
    const d = await get(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}?includeCompensation=true`);
    for (const j of d?.jobs || []) {
      out.push({
        title: j.title, url: j.jobUrl, location: [j.location, ...(j.secondaryLocations || []).map((s) => s.location)].join('; '),
        remote: !!j.isRemote || /remote/i.test(j.workplaceType || ''), published: j.publishedAt, dateKind: 'published',
        pay: j.compensation?.compensationTierSummary || null, text: j.descriptionPlain || '',
      });
    }
  } else if (b.ats === 'greenhouse') {
    const d = await get(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`);
    for (const j of d?.jobs || []) {
      out.push({
        title: j.title, url: j.absolute_url, location: j.location?.name || '', remote: /remote/i.test(j.location?.name || ''),
        published: j.first_published || j.updated_at, dateKind: j.first_published ? 'published' : 'updated',
        pay: null, text: strip(j.content ? j.content.replace(/&lt;/g, '<').replace(/&gt;/g, '>') : ''),
      });
    }
  } else if (b.ats === 'lever') {
    const d = await get(`https://api.lever.co/v0/postings/${b.slug}?mode=json`);
    for (const j of Array.isArray(d) ? d : []) {
      const loc = [j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean);
      out.push({
        title: j.text, url: j.hostedUrl, location: [...new Set(loc)].join('; '), remote: /remote/i.test(j.workplaceType || '') || loc.some((l) => /remote/i.test(l)),
        published: j.createdAt ? new Date(j.createdAt).toISOString() : null, dateKind: 'created',
        pay: j.salaryRange ? `${j.salaryRange.currency} ${j.salaryRange.min}–${j.salaryRange.max}` : null, text: j.descriptionPlain || '',
      });
    }
  } else if (b.ats === 'workable') {
    const d = await get(`https://apply.workable.com/api/v1/widget/accounts/${b.slug}?details=true`);
    for (const j of d?.jobs || []) {
      const loc = (j.locations?.length ? j.locations : [j]).map((l) => [l.city, l.country].filter(Boolean).join(', ')).filter(Boolean);
      out.push({
        title: j.title, url: j.url, location: [...new Set(loc)].join('; '), remote: !!j.telecommuting,
        published: j.published_on || j.created_at, dateKind: j.published_on ? 'published' : 'created',
        pay: null, text: strip(j.description),
      });
    }
  } else if (b.ats === 'smartrecruiters') {
    // The list has no description, so only title matches inside the window are opened.
    const api = `https://api.smartrecruiters.com/v1/companies/${b.slug}/postings`;
    for (let offset = 0; offset < 2000; offset += 100) {
      const d = await get(`${api}?limit=100&offset=${offset}`);
      if (d) reached = true;
      for (const j of d?.content || []) {
        if (!keep(j.name, j.releasedDate)) continue;
        const full = await get(`${api}/${j.id}`);
        const s = full?.jobAd?.sections || {};
        out.push({
          title: j.name, url: full?.postingUrl || `https://jobs.smartrecruiters.com/${b.slug}/${j.id}`,
          location: j.location?.fullLocation || [j.location?.city, j.location?.country].filter(Boolean).join(', '),
          remote: !!j.location?.remote, published: j.releasedDate, dateKind: 'published',
          pay: null, text: strip(['jobDescription', 'qualifications', 'additionalInformation'].map((k) => s[k]?.text).join(' ')),
        });
      }
      if (!d || offset + 100 >= (d.totalFound || 0)) break;
    }
  } else if (b.ats === 'gem') {
    const d = await get(`https://api.gem.com/job_board/v0/${b.slug}/job_posts/`);
    for (const j of Array.isArray(d) ? d : []) {
      out.push({
        title: j.title, url: j.absolute_url, location: j.location?.name || '', remote: j.location_type === 'remote' || /remote/i.test(j.location?.name || ''),
        published: j.first_published_at || j.created_at, dateKind: j.first_published_at ? 'published' : 'created',
        pay: null, text: j.content_plain || strip(j.content),
      });
    }
  } else if (b.ats === 'bamboohr') {
    // The list has no date or description, so title matches are opened for both.
    const d = await get(`https://${b.slug}.bamboohr.com/careers/list`);
    if (d) reached = true;
    for (const j of d?.result || []) {
      if (!keep(j.jobOpeningName)) continue;
      const o = (await get(`https://${b.slug}.bamboohr.com/careers/${j.id}/detail`))?.result?.jobOpening;
      if (!o) continue;
      const l = o.atsLocation || o.location || {};
      out.push({
        title: j.jobOpeningName, url: o.jobOpeningShareUrl || `https://${b.slug}.bamboohr.com/careers/${j.id}`,
        location: [l.city, l.state || l.province, l.country].filter(Boolean).join(', '), remote: !!j.isRemote || /remote/i.test(String(o.locationType ?? '')),
        published: o.datePosted, dateKind: 'published', pay: null, text: strip(o.description),
      });
    }
  } else if (b.ats === 'workday') {
    // slug "tenant|wdN|site", e.g. "acme|wd1|jobs" for acme.wd1.myworkdayjobs.com/jobs. The careers site's own
    // search (POST, the call its page makes); the list gives only "Posted N Days Ago", so title matches are opened.
    const [tenant, wd, site] = b.slug.split('|');
    const base = `https://${tenant}.${wd}.myworkdayjobs.com/wday/cxs/${tenant}/${site}`;
    const ago = (s) => { const m = String(s || '').match(/(\d+)\+? Days? Ago/i); const d = /today/i.test(s) ? 0 : /yesterday/i.test(s) ? 1 : m ? +m[1] + (/\+/.test(s) ? 1 : 0) : null; return d === null ? null : new Date(now - d * 864e5).toISOString(); };
    for (let offset = 0; offset < 100; offset += 20) {
      const d = await get(`${base}/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: 'designer' }) });
      if (d) reached = true;
      const list = d?.jobPostings || [];
      for (const j of list) {
        const published = ago(j.postedOn);
        if (!keep(j.title, published)) continue;
        const o = (await get(`${base}${j.externalPath}`, { headers: { accept: 'application/json' } }))?.jobPostingInfo || {};
        out.push({
          title: j.title, url: o.externalUrl || `https://${tenant}.${wd}.myworkdayjobs.com/${site}${j.externalPath}`,
          location: o.location || j.locationsText || '', remote: /remote/i.test(`${o.remoteType || ''} ${j.locationsText || ''}`),
          published: o.startDate || published, dateKind: 'published', pay: null, text: strip(o.jobDescription),
        });
      }
      if (list.length < 20) break;
    }
  }
  const jobs = out.map((j) => ({ company: b.company, sector: b.sector, region: b.region, ats: b.ats, slug: b.slug, ...j }));
  jobs.reached = reached || jobs.length > 0;
  return jobs;
}

// Used before opening a posting's own page: the title fits and, when the list gives a date, it is inside the window.
function keep(title, published) {
  if (!WANT.test(title || '') || NOT.test(title || '')) return false;
  return !published || (now - Date.parse(published)) / 86400000 <= DAYS;
}

const signals = (text) => ({
  sponsor: /\b(visa sponsorship|sponsor(ship)? (is )?available|we (can|will|do) sponsor|sponsor visas?|relocation (support|assistance|package))\b/i.test(text),
  noSponsor: /\b(unable to sponsor|cannot sponsor|can't sponsor|not (able to )?sponsor|no (visa )?sponsorship|do not sponsor|does not sponsor|without (the need for )?(visa )?sponsorship|must be (legally )?authori[sz]ed to work)\b/i.test(text),
  code: /\b(typescript|react|swift|production code|write code|ship code|front-?end engineering)\b/i.test(text),
  anywhere: /\b(work(ing)? from anywhere|remote[- ]first[^.]{0,40}anywhere|anywhere in the world|hir(e|es|ing) (from )?anywhere|(fully )?remote[,:]? ?\(?(worldwide|global(ly)?|international|EMEA|Africa)\)?|(worldwide|global|EMEA|Africa)[- ]remote|remote (across|within|in|from) (EMEA|Africa)|open to (candidates|applicants) (anywhere|worldwide|globally|in any country)|any (country|time ?zone))\b/i.test(text),
  years: (text.match(/(\d{1,2})\+?\s*(?:-|to|–)?\s*\d{0,2}\+?\s*years/i) || [])[1] || null,
});

async function main() {
  const found = [];
  let read = 0, failed = 0;
  const queue = [...boards];
  await Promise.all(Array.from({ length: 24 }, async () => {
    while (queue.length) {
      const b = queue.shift();
      const jobs = await readBoard(b);
      if (!jobs.reached) failed++; else read++;
      for (const j of jobs) {
        if (!WANT.test(j.title) || NOT.test(j.title)) continue;
        const age = j.published ? (now - Date.parse(j.published)) / 86400000 : null;
        if (age === null || age > DAYS) continue;
        const { text, ...rest } = j;
        found.push({ ...rest, ageDays: Math.round(age * 10) / 10, ...signals(text) });
      }
    }
  }));
  // One job, one entry, and the same entry whichever board answered first (boards are read in parallel): the company's
  // own careers page, then an ATS board, then an aggregator; then the earliest published; then the address.
  found.sort(preferCopy);
  const roles = [];
  for (const j of found) {
    const twin = roles.find((k) => compare(k, j).same);
    if (twin) { (twin.alsoAt ||= []).push(`${j.ats}:${j.slug} ${j.location || ''}`.trim()); continue; }
    roles.push(j);
  }
  const known = knownRoles('.');
  for (const j of roles) {
    const hit = known.find((k) => compare(j, k).same);
    if (hit) j.alreadyApplied = `${hit.company}, ${hit.title} (${hit.status || hit.source})`;
  }
  found.length = 0;
  found.push(...roles.sort((a, b) => a.ageDays - b.ageDays));
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ ranAt: new Date().toISOString(), days: DAYS, boards: boards.length, read, failed, roles: found }, null, 2));
  console.log(`${boards.length} boards, ${read} read, ${failed} empty or unreachable. ${found.length} design roles from the last ${DAYS} days -> ${OUT}`);
  for (const j of found) {
    console.log([`${j.ageDays}d${j.dateKind === 'updated' ? '*' : ''}`, j.company, j.sector, j.title, j.location.slice(0, 60), j.remote ? 'remote' : '', j.remote && (j.anywhere || /\b(worldwide|anywhere|global|emea|africa)\b/i.test(j.location)) ? 'ANYWHERE' : '', j.sponsor ? 'sponsor' : '', j.noSponsor ? 'NO-sponsor' : '', j.code ? 'code' : '', j.years ? `${j.years}y` : '', j.pay || '', j.alreadyApplied ? `ALREADY APPLIED: ${j.alreadyApplied}` : '', j.alsoAt ? `also at ${j.alsoAt.length} more` : ''].join(' | '));
  }
}

main();
