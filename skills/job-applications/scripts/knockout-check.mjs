#!/usr/bin/env node
// Reads a posting's application form before applying and names the questions that can auto-reject the person
// on a true answer (references/ats.md, "What actually rejects an application": Greenhouse Application Rules and
// Ashby auto-reject rules act on yes/no and select questions; work rights, sponsorship, "based in", relocation
// support, citizenship and years are the usual ones). Answers stay true; this only forecasts the outcome, so the
// ranking and the daily report can say "likely auto-reject" before effort is spent.
//
//   node knockout-check.mjs <posting-url> --profile <workspace>/profile [--json]
//
// Reads <profile>/screening.json: {"work_rights": ["Nigeria"], "design_since": 2019}
// and <profile>/location.json ("current": {"city", "country"}), the person's facts, not the skill's.
// Greenhouse (boards-api, questions=true) and Ashby (the public form endpoint its job pages use) are read;
// other boards print "form not readable here: check in the browser".
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { politeGet } from './polite-fetch.mjs';

const argv = process.argv.slice(2);
const url = argv.find((a) => /^https?:\/\//.test(a));
const prof = argv[argv.indexOf('--profile') + 1];
const asJson = argv.includes('--json');
if (!url || !argv.includes('--profile')) { console.error('Usage: knockout-check.mjs <posting-url> --profile <profile-dir> [--json]'); process.exit(1); }

const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const screening = readJson(path.join(prof, 'screening.json'));
const where = readJson(path.join(prof, 'location.json')).current || {};
const rights = (screening.work_rights || []).map((s) => s.toLowerCase());
const years = screening.design_since ? new Date().getFullYear() - screening.design_since : null;
const home = [where.city, where.country].filter(Boolean).map((s) => s.toLowerCase());

async function questions(u) {
  const gh = u.match(/greenhouse\.io\/(?:embed\/job_app\?for=)?([\w-]+)(?:\/jobs\/|.*token=)(\d+)/) || u.match(/[?&]gh_jid=(\d+)/);
  if (gh && gh[2]) {
    const j = await politeGet(`https://boards-api.greenhouse.io/v1/boards/${gh[1]}/jobs/${gh[2]}?questions=true`);
    return (j.questions || []).map((q) => ({
      label: q.label, required: !!q.required,
      select: (q.fields || []).some((f) => /select|boolean/i.test(f.type)),
      options: (q.fields || []).flatMap((f) => (f.values || []).map((v) => v.label)),
    }));
  }
  const ab = u.match(/jobs\.ashbyhq\.com\/([^/]+)\/([0-9a-f-]{36})/i);
  if (ab) {
    const body = JSON.stringify({
      operationName: 'ApiJobPosting', variables: { organizationHostedJobsPageName: ab[1], jobPostingId: ab[2] },
      query: 'query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) { jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) { applicationForm { sections { fieldEntries { ... on FormFieldEntry { isRequired field } } } } } }',
    });
    const j = await politeGet('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting', { init: { method: 'POST', headers: { 'content-type': 'application/json' }, body } });
    const entries = (j.data?.jobPosting?.applicationForm?.sections || []).flatMap((s) => s.fieldEntries || []);
    return entries.filter((e) => e.field).map((e) => ({
      label: e.field.title, required: !!e.isRequired,
      select: /Boolean|ValueSelect|MultiValueSelect/i.test(e.field.type || ''),
      options: (e.field.selectableValues || []).map((v) => v.label),
    }));
  }
  return null;
}

// What the true answer would be, and whether a rule could reject on it.
function judge(q) {
  const t = q.label.replace(/\s+/g, ' ');
  const names = (re) => (t.match(re) || [])[1];
  const mentionsHome = (s) => home.some((h) => s.toLowerCase().includes(h));
  const hasRight = (s) => rights.some((r) => s.toLowerCase().includes(r)) || /country (?:you|where you) (?:reside|live)|your (?:current )?country/i.test(s);
  if (/citizen|security clearance|U\.?S\.? person|export control|ITAR/i.test(t)) return { answer: 'No', why: 'citizenship or clearance' };
  if (/sponsor/i.test(t)) return hasRight(t) ? null : { answer: 'Yes, needs sponsorship', why: 'sponsorship' };
  const AUTH = /authori[sz]ed to work|right to work|work permit|eligible to work|legally (?:able|permitted|entitled|allowed) to work|permission to work/i;
  if (AUTH.test(t)) return hasRight(t) ? null : { answer: 'No', why: 'work rights' };
  const opts = (q.options || []).join(' / ');
  if (q.select && /sponsor/i.test(opts)) return { answer: 'the option saying he needs sponsorship', why: 'sponsorship, worded in the options' };
  if (q.select && AUTH.test(opts)) return { answer: 'the option saying he lacks work rights', why: 'work rights, worded in the options' };
  if (/relocation (?:support|assistance|package)|support (?:your|my) relocation|help (?:you |with )?relocat/i.test(t)) return { answer: 'Yes, needs relocation support', why: 'relocation support' };
  const place = names(/(?:based|located|living|live|reside|residing|currently in)\s+(?:in|near|within)?\s*([A-Z][\w .,'-]{1,60}?)(?:\s+(?:and|or|area|metro)|[?(]|$)/);
  if (place && !/willing|open to|able to relocate/i.test(t)) return mentionsHome(place) ? null : { answer: 'No', why: `based in ${place.trim()}` };
  if (q.select && /country (?:you are |you're )?(?:currently )?(?:located|live|living|reside|residing)|(?:country|place) of residence/i.test(t))
    return { answer: where.country || 'his country', why: 'country of residence (select)', possible: true };
  // Years of experience only: "Are you at least 18 years of age?" is an age check (once read as
  // 18 years of experience and flagged as a knockout).
  const AGE = /years? (?:of age|old)|\bage\b|legal(?:ly)? (?:age|adult)/i;
  const EXPERIENCE = /experience|professional|working|worked|designing|\bdesign|industry|in (?:a|the|this) (?:role|field)/i;
  const y = !AGE.test(t) && EXPERIENCE.test(t) ? names(/(\d{1,2})\+?\s*(?:or more\s*)?years/i) : null;
  if (y && years != null && +y > years) return { answer: `No (${years} years)`, why: `${y}+ years` };
  return null;
}

const qs = await questions(url).catch((e) => { console.error(`Could not read the form: ${e.message}`); process.exit(2); });
if (!qs) { console.log('form not readable here: check the questions in the browser'); process.exit(0); }
const found = qs.map((q) => ({ ...q, ...judge(q) })).filter((q) => q.answer);
const out = found.map((q) => ({
  question: q.label, true_answer: q.answer, reason: q.why, required: q.required,
  risk: !q.select ? 'read by a person (free text)' : q.possible ? 'possible auto-reject (a rule can filter on the country chosen)' : 'likely auto-reject (a rule can act on this answer)',
}));
const verdict = out.some((o) => o.risk.startsWith('likely')) ? 'likely auto-reject' : out.some((o) => o.risk.startsWith('possible')) ? 'possible auto-reject' : out.length ? 'screening question, read by a person' : 'no knockout question found';
if (asJson) { console.log(JSON.stringify({ url, verdict, questions: qs.length, flags: out }, null, 1)); process.exit(0); }
console.log(`${verdict} (${qs.length} questions read)`);
// Greenhouse's public data can leave out questions the live form adds (work-rights and
// country questions can be missing), so an empty result is not proof. The browser read before filling still applies.
if (!out.some((o) => o.risk.startsWith('likely'))) console.log('  note: the public form data can miss questions the live form adds; read the form in the browser before filling.');
for (const o of out) console.log(`  - ${o.risk}: "${o.question.slice(0, 120)}" -> true answer: ${o.true_answer} [${o.reason}${o.required ? '' : ', optional'}]`);
