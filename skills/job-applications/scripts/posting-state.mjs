import { politeGet, UNKNOWN } from './polite-fetch.mjs';

const NEVER = /(^|\.)(linkedin\.com|lnkd\.in)$/i;
const open = (why) => ({ state: 'open', sure: true, why }), closed = (why) => ({ state: 'closed', sure: true, why }), unknown = (why, silent = false) => ({ state: 'unknown', sure: false, why, silent });   // silent: nobody answered
// The page's words, a line for each block. What a visitor can pick or press is left out: a job site's own report form
// offers "The job is expired" on every posting.
const words = (html) => html.replace(/<(script|style|noscript|template|select|button|label)\b[^]*?<\/\1>/gi, '\n').replace(/<\/?(?:a|abbr|b|em|i|mark|small|span|strong|u)\b[^>]*>/gi, '').replace(/<[^>]+>/g, '\n').replace(/&#39;|&#x27;|&rsquo;|’/gi, "'").replace(/&[a-z#0-9]+;/gi, ' ').replace(/[^\S\n]+/g, ' ');
// A whole sentence that says this job is closed. "Reviewed until the position is filled", "our internship applications are
// closed" and "where the role is filled" say nothing about it, so the words must start the sentence and end it.
const JOB = '(?:job|position|role|vacancy|posting|job posting|advert|opportunity|requisition)', GONE = '(?:no longer (?:available|open|active|accepting applications|being advertised|posted)|closed|expired|filled|removed|taken down|unpublished)';
const SAYS_CLOSED = new RegExp(`(?:^|[\\n.!:|])\\s*(?:(?:(?:we(?:'re| are) )?(?:very )?sorry[,!.]?(?: but)?|unfortunately,?|oops[,!.]?) )?((?:(?:this|the) ${JOB}(?: you(?:'re| are) (?:looking for|trying to (?:view|access)))?(?: posting| opening| ad)? (?:is|has|was)(?: been| now| already)* ${GONE}|(?:we(?:'re| are) )?no longer accepting applications|applications (?:are|have)(?: now| been)* closed|${JOB} (?:not found|(?:has )?expired|closed))(?: for this ${JOB})?)\\s*(?:[.!,;|\\n]|$)`, 'i');
const CAN_APPLY = />\s*(?:easy apply|apply(?: now| here| online| today)?|apply (?:for|to) (?:this|the) (?:job|position|role|vacancy)(?: now| here| online| today)?|start (?:your |my )?application)\s*</i;

async function byApi(job, board, name, get, there = () => true) {
  const j = await get(job);
  if (j === UNKNOWN) return unknown(`${name} did not answer`, true);
  if (j.status === 200) return { json: j.text };
  if (j.status !== 404 && j.status !== 410) return unknown(`${name} answered ${j.status}`);
  const b = await get(board);
  return b !== UNKNOWN && b.status === 200 && there(parse(b.text)) ? closed(`${name} no longer lists this job, and the company's board answers`) : unknown(`${name} does not know this company's board`);
}
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

export async function postingState(url, { get = (u, init) => politeGet(u, { as: 'page', init, tries: 2 }) } = {}) {
  let u; try { u = new URL(url); } catch { return unknown('no link'); }
  if (!/^https?:$/.test(u.protocol)) return unknown('no link');
  const h = u.hostname.toLowerCase(), seg = u.pathname.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  if (NEVER.test(h)) return unknown('LinkedIn is never asked');
  const api = async (name, job, board, yes = () => true, there) => { const r = await byApi(job, board, name, get, there); return r.state ? r : yes(parse(r.json)) ? open(`${name} lists this job`) : unknown(`${name}'s answer could not be read`); };
  let m;
  if (h === 'jobs.ashbyhq.com' && /^[0-9a-f-]{36}$/i.test(seg[1] || '')) {
    const p = await get(`https://jobs.ashbyhq.com/${encodeURIComponent(seg[0])}/${seg[1]}`);
    if (p === UNKNOWN || p.status !== 200) return unknown('Ashby did not answer', true);
    if (/"posting":\{/.test(p.text)) return open('Ashby shows this job');
    return /"organization":\{/.test(p.text) && /"posting":null/.test(p.text) ? closed('Ashby no longer shows this job, and the company\'s board answers') : unknown('Ashby\'s page could not be read');
  }
  if (/^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$/.test(h) && seg[1] === 'jobs' && /^\d+$/.test(seg[2] || '')) {
    const a = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(seg[0])}`; return api('Greenhouse', `${a}/jobs/${seg[2]}`, a, (j) => String(j?.id) === seg[2]);
  }
  if ((m = h.match(/^jobs(\.eu)?\.lever\.co$/)) && seg[1]) {
    const a = `https://api${m[1] || ''}.lever.co/v0/postings/${encodeURIComponent(seg[0])}`; return api('Lever', `${a}/${seg[1]}`, `${a}?mode=json&limit=1`, (j) => j?.id === seg[1]);
  }
  if (h === 'jobs.smartrecruiters.com' && (m = (seg[1] || '').match(/^\d{9,}/))) {
    const a = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(seg[0])}/postings`; return api('SmartRecruiters', `${a}/${m[0]}`, `${a}?limit=1`, (j) => j?.active !== false && String(j?.id) === m[0], (b) => b?.totalFound > 0);   // it answers with an empty list for a company that does not exist
  }
  if (h === 'apply.workable.com' && seg[1] === 'j' && seg[2]) {
    return api('Workable', `https://apply.workable.com/api/v2/accounts/${encodeURIComponent(seg[0])}/jobs/${seg[2]}`, `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(seg[0])}`, (j) => j?.shortcode === seg[2] && (j.state || 'published') === 'published');
  }
  if (/\.recruitee\.com$/.test(h) && seg[0] === 'o' && seg[1]) return api('Recruitee', `https://${h}/api/offers/${encodeURIComponent(seg[1])}`, `https://${h}/api/offers`, (j) => !!j?.offer);
  if ((m = h.match(/^([\w-]+)\.wd\d+\.myworkdayjobs\.com$/))) {
    const at = seg.findIndex((s) => s === 'job' || s === 'details'), site = seg[at - 1]; if (at < 1 || !seg[at + 1]) return unknown('not one job\'s address');
    const r = await get(`https://${h}/wday/cxs/${m[1]}/${site}/job/${seg.slice(at + 1).map(encodeURIComponent).join('/')}`, { headers: { accept: 'application/json' } });
    if (r === UNKNOWN) return unknown('Workday did not answer', true);
    const j = parse(r.text)?.jobPostingInfo; if (j) return j.posted === false || j.canApply === false ? { ...closed('Workday says this job takes no applications'), sure: j.posted === false } : open('Workday lists this job');
    if (!(r.status === 404 || r.status === 410 || (r.status === 403 && parse(r.text)?.errorCode === 'S22'))) return unknown(`Workday answered ${r.status}`);
    // Its number is looked up in the company's own list as well: a job that moved to another address is not closed.
    const list = async (searchText) => { const b = await get(`https://${h}/wday/cxs/${m[1]}/${site}/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText }) }); return b !== UNKNOWN && b.status === 200 ? parse(b.text) : null; };
    const id = (seg.at(-1).match(/_([a-z]*[-_]?\d[\w-]*?)(?:-\d{1,2})?$/i) || [])[1], all = id && await list(''), hits = all?.total > 0 && await list(id);
    if (!hits || !Array.isArray(hits.jobPostings)) return unknown('Workday does not show this company\'s jobs');
    return hits.jobPostings.some((x) => JSON.stringify(x).toLowerCase().includes(id.toLowerCase())) ? unknown('Workday lists this job at another address') : closed('Workday no longer lists this job, and the company\'s list has nothing under its number');
  }
  if (/\.oraclecloud\.com$/.test(h) && (m = u.pathname.match(/\/sites\/([\w-]+)\/(?:[^?]*\/)?job\/(\d+)/))) {
    const a = `https://${h}/hcmRestApi/resources/latest`, q = (s) => encodeURIComponent(s);
    const r = await get(`${a}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=${q(`ById;Id="${m[2]}",siteNumber=${m[1]}`)}`, { headers: { accept: 'application/json' } });
    const items = r !== UNKNOWN && r.status === 200 ? parse(r.text)?.items : null; if (!items) return unknown('Oracle did not answer');
    return items.length ? open('Oracle lists this job') : { ...closed('Oracle no longer lists this job'), sure: false };
  }
  // Any other site: only its own page, so never "sure". One that still carries the job's own record, or a way to apply, is
  // not closed by a sentence or by a 404 (some sites answer 404 for every page a script draws).
  const p = await get(url);
  if (p === UNKNOWN) return unknown('the site did not answer', true);
  const gone = p.status === 404 || p.status === 410; if (p.status !== 200 && !gone) return unknown(`the site answered ${p.status}`);
  const until = Date.parse((p.text.match(/"validThrough"\s*:\s*"([^"]+)"/) || [])[1] || '');   // left up after its last day: not open, and not proof either
  const live = /"@type"\s*:\s*\[?\s*"JobPosting"/.test(p.text) && !(until < Date.now() - 24 * 3600e3), said = gone ? null : words(p.text).match(SAYS_CLOSED)?.[1];
  if (live) return gone || said ? unknown('its page says two things') : { ...open('its page still shows the job'), sure: false };
  if (gone) return { state: 'closed', sure: false, why: `its page is gone (${p.status})` };
  if (said) return CAN_APPLY.test(p.text) ? unknown('its page says two things') : { state: 'closed', sure: false, said: true, why: `its page says "${said.slice(0, 80)}"` };
  return unknown('its page does not say');
}
