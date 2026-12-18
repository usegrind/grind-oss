#!/usr/bin/env node
// Pre-flight: check a deliverable against everything the user has corrected
// before, so the same mistake is caught by Claude and not by them.
//
//   node preflight.mjs <role-folder> --profile <workspace>/profile [--json]
//   node preflight.mjs --file <draft.md> --as message|letter|answers --profile <dir>
//
// Options: --cv <file.txt>, --letter <file>, --answers <file> override what the
// script finds on its own. --no-rules skips the stale-rule scan of the profile.
//
// Everything person-specific lives in the workspace, not here:
//   <profile>/preflight-checks.json   the checks (data; see checks.example.json)
//   <profile>/corrections.md          the ledger; each entry names its check
// A new correction becomes a check by adding an entry to the JSON, using one
// of the kinds below. No code change is needed unless a new kind is.
//
// Exit 1 when there are errors, 0 otherwise, 2 on bad usage.

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

// ---------- arguments ----------
const args = process.argv.slice(2);
const opt = { role: null, profile: null, json: false, file: null, as: null, cv: null, letter: null, answers: null, rules: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--profile') opt.profile = args[++i];
  else if (a === '--json') opt.json = true;
  else if (a === '--file') opt.file = args[++i];
  else if (a === '--as') opt.as = args[++i];
  else if (a === '--cv') opt.cv = args[++i];
  else if (a === '--letter') opt.letter = args[++i];
  else if (a === '--answers') opt.answers = args[++i];
  else if (a === '--no-rules') opt.rules = false;
  else if (!opt.role) opt.role = a;
}
if ((!opt.role && !opt.file) || !opt.profile) {
  console.error('Usage: node preflight.mjs <role-folder> --profile <dir> [--json]\n       node preflight.mjs --file <draft> --as message|letter|answers --profile <dir>');
  process.exit(2);
}
const profileDir = path.resolve(opt.profile);
const root = path.dirname(profileDir);
const read = (f) => (f && existsSync(f) ? readFileSync(f, 'utf8') : null);
const configFile = path.join(profileDir, 'preflight-checks.json');
if (!existsSync(configFile)) {
  console.error(`No checks file at ${configFile}. Copy checks.example.json from the skill and fill it in.`);
  process.exit(2);
}
const config = JSON.parse(readFileSync(configFile, 'utf8'));
const expandHome = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const fromRoot = (p) => path.resolve(root, expandHome(p));
const fromProfile = (p) => path.resolve(profileDir, expandHome(p));

// ---------- text helpers ----------
const toRegex = (spec, extra = '') => {
  if (spec instanceof RegExp) return spec;
  const m = /^\/(.+)\/([a-z]*)$/s.exec(spec);
  if (m) return new RegExp(m[1], [...new Set((m[2] + extra).split(''))].join(''));
  return new RegExp(spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), [...new Set(('i' + extra).split(''))].join(''));
};
const norm = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9$%+'\s]/g, ' ').replace(/\s+/g, ' ').trim();
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const sentencesOf = (t) => t.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z"“(])/).map((s) => s.trim()).filter(Boolean);
const isBlank = (a) => !a || !a.trim() || /^\s*\(?\s*(?:blank|empty|none|n\/a|na|not recorded|left blank|see (?:the )?cv)\b|^\s*[-—–]+\s*$/i.test(a);
const short = (s, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ---------- geography (generic knowledge, not about the person) ----------
const EUROPE = ['United Kingdom', 'Ireland', 'Germany', 'France', 'Netherlands', 'Belgium', 'Switzerland', 'Poland', 'Portugal', 'Spain', 'Italy', 'Denmark', 'Sweden', 'Norway', 'Finland', 'Austria', 'Czechia', 'Estonia', 'Lithuania', 'Latvia', 'Romania', 'Greece', 'Hungary', 'Luxembourg'];
const COUNTRIES = {
  'United States': ['united states', 'usa', 'u.s.', 'us', 'america', 'san francisco', 'new york', 'nyc', 'seattle', 'los angeles', 'austin', 'boston', 'chicago', 'denver', 'remote us', 'bay area'],
  Canada: ['canada', 'toronto', 'vancouver', 'montreal', 'ottawa', 'calgary'],
  'United Kingdom': ['united kingdom', 'uk', 'england', 'great britain', 'britain', 'london', 'manchester', 'edinburgh'],
  Ireland: ['ireland', 'dublin'],
  Germany: ['germany', 'berlin', 'munich', 'hamburg'],
  France: ['france', 'paris'],
  Netherlands: ['netherlands', 'the netherlands', 'amsterdam', 'holland'],
  Belgium: ['belgium', 'brussels'],
  Switzerland: ['switzerland', 'zurich', 'zürich', 'geneva'],
  Denmark: ['denmark', 'copenhagen'],
  Sweden: ['sweden', 'stockholm'],
  Spain: ['spain', 'madrid', 'barcelona'],
  Portugal: ['portugal', 'lisbon'],
  Poland: ['poland', 'warsaw', 'krakow'],
  Italy: ['italy', 'milan', 'rome'],
  Australia: ['australia', 'sydney', 'melbourne', 'brisbane', 'queensland', 'perth'],
  'New Zealand': ['new zealand', 'auckland', 'wellington'],
  Japan: ['japan', 'tokyo'],
  Singapore: ['singapore'],
  Thailand: ['thailand', 'bangkok'],
  'United Arab Emirates': ['uae', 'united arab emirates', 'dubai', 'abu dhabi'],
  India: ['india', 'bangalore', 'bengaluru', 'mumbai'],
  Brazil: ['brazil', 'são paulo', 'sao paulo'],
  Colombia: ['colombia', 'bogota', 'bogotá'],
  Mexico: ['mexico', 'mexico city'],
  Kenya: ['kenya'],
  Nigeria: ['nigeria', 'lagos'],
  'South Africa': ['south africa', 'cape town', 'johannesburg'],
};
const REGIONS = { europe: EUROPE, emea: [...EUROPE, 'United Arab Emirates', 'Kenya', 'Nigeria', 'South Africa'], eu: EUROPE, americas: ['United States', 'Canada', 'Brazil', 'Colombia', 'Mexico'], 'north america': ['United States', 'Canada'] };
function countriesIn(text) {
  const found = new Set();
  const t = ` ${text.toLowerCase().replace(/[^a-zà-ÿ.\s]/g, ' ').replace(/\s+/g, ' ')} `;
  for (const [name, aliases] of Object.entries(COUNTRIES)) {
    for (const a of aliases) {
      if (t.includes(` ${a} `) || t.includes(` ${a}.`)) { found.add(name); break; }
    }
  }
  return found;
}

// ---------- the posting ----------
function readPosting(dir) {
  const file = path.join(dir, 'job-description.md');
  const text = read(file);
  if (!text) return null;
  const lines = text.split(/\r?\n/);
  const title = (lines.find((l) => /^#\s+/.test(l)) || '').replace(/^#\s+/, '').trim();
  let location = '';
  const locLine = lines.find((l) => /^\s*-?\s*\**location\**\s*:/i.test(l));
  if (locLine) location = locLine.replace(/^\s*-?\s*\**location\**\s*:\s*/i, '').trim();
  else {
    const pipe = lines.slice(0, 8).find((l) => / \| /.test(l) && !/^https?:/.test(l));
    if (pipe) location = pipe.split(' | ')[0].trim();
  }
  const basedLines = lines.filter((l) => /\b(?:based (?:in|out of)|located in|this role is (?:remote|based)|remote (?:in|within|from))\b/i.test(l)).join(' ');
  const scope = `${location} ${basedLines}`;
  const countries = countriesIn(scope);
  for (const [region, list] of Object.entries(REGIONS)) {
    if (new RegExp(`\\b${region}\\b`, 'i').test(location)) list.forEach((c) => countries.add(c));
  }
  const open = /\b(?:anywhere|worldwide|global(?:ly)?|remote[- ]first|work from anywhere)\b/i.test(scope);
  const body = text;
  let mode = 'not stated';
  if (/\bfully remote\b|\bremote[- ](?:first|friendly|ok)\b|\bremote\b/i.test(location) || /\b(?:fully remote|remote[- ](?:first|friendly)|(?<!\bif )this role is remote|work from anywhere|remote within)\b/i.test(body)) mode = 'remote';
  if (/\bhybrid\b/i.test(location) || /\bhybrid\b/i.test(basedLines) || /\bhybrid (?:work|role|model|schedule)\b/i.test(body)) mode = mode === 'remote' ? 'remote or hybrid' : 'hybrid';
  if (mode === 'not stated' && (/\b(?:on-?site|in[- ]office|in the office)\b/i.test(scope) || /\bbased in our [^.\n]*\b(?:hq|office|headquarters)\b/i.test(body))) mode = 'office';
  return { file, text, title, location, countries, open, mode };
}

// ---------- form answers ----------
function parseAnswers(text) {
  const out = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|/.test(l)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue; // separator
      if (/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) continue; // header row
      const cells = l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (cells.length >= 2) out.push({ field: cells[0].replace(/\*\*/g, ''), answer: cells[1].replace(/\*\*/g, ''), source: (cells[2] || '').replace(/\*\*/g, ''), line: i + 1 });
      continue;
    }
    const kv = /^\s*-\s+\**([^:*]{2,80})\**:\s*(.*)$/.exec(l);
    if (kv) out.push({ field: kv[1].trim(), answer: kv[2].trim(), line: i + 1 });
  }
  return out;
}

// ---------- the ledger ----------
function parseLedger(text) {
  if (!text) return [];
  const entries = [];
  const blocks = text.split(/^###\s+/m).slice(1);
  for (const b of blocks) {
    const head = b.split('\n')[0];
    const id = (/^(C-\d+)/.exec(head) || [])[1];
    if (!id) continue;
    const field = (name) => {
      const m = new RegExp(`^-\\s+\\*\\*${name}:?\\*\\*:?\\s*(.+)$`, 'mi').exec(b);
      return m ? m[1].trim() : '';
    };
    const check = field('Check');
    const ids = [...check.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);
    entries.push({
      id,
      title: head.replace(/^C-\d+\s*·?\s*/, '').trim(),
      check,
      checkIds: ids,
      manual: /\bmanual\b/i.test(check),
      question: (/manual[^:]*:\s*(.+)$/i.exec(check) || [])[1] || '',
      applies: field('Applies to').toLowerCase(),
      status: field('Status').toLowerCase() || 'active',
      cls: field('Class'),
    });
  }
  return entries;
}

// ---------- locate files for a role ----------
function bestMatch(files, hint, company = '') {
  // A file must share a role word with the hint, not just the company or generic words.
  const generic = new Set(['cv', 'resume', 'cover', 'letter', 'txt', 'pdf', 'the', 'and', 'for', ...norm(company).split(' ')]);
  const all = new Set(norm(hint).split(' ').filter((w) => w.length > 2 && !generic.has(w)));
  const ROLE = new Set(['product', 'designer', 'design', 'senior', 'staff', 'lead', 'principal', 'engineer', 'role', 'application', 'applications']);
  const distinct = [...all].filter((w) => !ROLE.has(w) && !/^\d+$/.test(w));
  const want = new Set(distinct.length ? distinct : [...all]);
  let best = null; let score = 0;
  for (const f of files) {
    const have = new Set(norm(path.basename(f).replace(/\.[a-z]+$/, '')).split(' '));
    const s = [...want].filter((w) => have.has(w)).length;
    if (s > score) { best = f; score = s; }
  }
  return best;
}
function companyDir(base, roleName) {
  if (!existsSync(base)) return null;
  const first = roleName.split('-')[0].toLowerCase();
  const dir = readdirSync(base).find((d) => d.toLowerCase().replace(/[^a-z0-9]/g, '') === first && statSync(path.join(base, d)).isDirectory());
  return dir ? path.join(base, dir) : null;
}

// ---------- gather the deliverable ----------
const docs = { answers: null, answersFile: null, cv: null, cvFile: null, letter: null, letterFile: null, message: null };
let posting = null;
let roleName = '';
let runKind = 'application';
if (opt.file) {
  runKind = opt.as || 'message';
  const t = read(path.resolve(opt.file));
  if (t == null) { console.error(`Cannot read ${opt.file}`); process.exit(2); }
  if (runKind === 'answers') { docs.answers = parseAnswers(t); docs.answersFile = opt.file; }
  else if (runKind === 'letter') { docs.letter = t; docs.letterFile = opt.file; }
  else { docs.message = t; docs.messageFile = opt.file; }
} else {
  const roleDir = path.resolve(opt.role);
  roleName = path.basename(roleDir);
  posting = readPosting(roleDir);
  const hint = `${roleName} ${posting ? posting.title : ''}`;
  const answerNames = opt.answers ? [opt.answers] : (config.answers_files || ['form-answers-submitted.md', 'form-answers-draft.md']).map((n) => path.join(roleDir, n));
  const af = answerNames.find((f) => existsSync(f));
  if (af) { docs.answersFile = af; docs.answers = parseAnswers(readFileSync(af, 'utf8')); }
  const cvBase = companyDir(fromRoot(config.paths?.cv_dir || '../Resume/CV'), roleName);
  const cvFile = opt.cv || (cvBase && bestMatch(readdirSync(cvBase).filter((f) => f.endsWith('.txt')).map((f) => path.join(cvBase, f)), hint, path.basename(cvBase)));
  if (cvFile) { docs.cvFile = cvFile; docs.cv = read(cvFile); }
  let lf = opt.letter || (existsSync(path.join(roleDir, 'cover-letter.md')) ? path.join(roleDir, 'cover-letter.md') : null);
  if (!lf) {
    const lb = companyDir(fromRoot(config.paths?.letters_dir || '../Resume/Cover Letters'), roleName);
    if (lb) lf = bestMatch(readdirSync(lb).filter((f) => f.endsWith('.txt')).map((f) => path.join(lb, f)), hint, path.basename(lb));
  }
  if (lf) { docs.letterFile = lf; docs.letter = read(lf); }
}

// Texts by target name.
function textsFor(targets) {
  const out = [];
  for (const t of targets || ['answers', 'letter', 'cv', 'message']) {
    if (t === 'answers' && docs.answers) out.push({ target: 'answers', text: docs.answers.map((a) => a.answer).join('\n'), file: docs.answersFile });
    if (t === 'letter' && docs.letter) out.push({ target: 'letter', text: docs.letter, file: docs.letterFile });
    if (t === 'cv' && docs.cv) out.push({ target: 'cv', text: docs.cv, file: docs.cvFile });
    if (t === 'message' && docs.message) out.push({ target: 'message', text: docs.message, file: docs.messageFile });
    if (t === 'posting' && posting) out.push({ target: 'posting', text: posting.text, file: posting.file });
    if (t === 'posting_location' && posting) out.push({ target: 'posting location', text: posting.location, file: posting.file });
  }
  return out;
}
const fieldsMatching = (spec) => (docs.answers || []).filter((a) => toRegex(spec).test(a.field));
const cvHeadline = () => {
  if (!docs.cv) return '';
  const ls = docs.cv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return ls[1] || '';
};

// ---------- findings ----------
const findings = [];
const touched = new Set(); // answer fields some check looked at
const ledger = parseLedger(read(fromProfile(config.ledger || 'corrections.md')));
const ledgerFor = (checkId) => ledger.filter((e) => e.checkIds.includes(checkId) && !/superseded|retired/.test(e.status)).map((e) => e.id);
function add(check, level, where, message) {
  findings.push({ level: level || check.severity || 'error', check: check.id, ledger: ledgerFor(check.id), where, message });
}

// ---------- check kinds ----------
const KINDS = {
  answers_saved(c) {
    if (opt.file) return;
    if (!docs.answers) add(c, null, 'role folder', c.message || 'No saved form answers. Save them to form-answers-submitted.md (field, answer, as typed) before submitting.');
  },

  pattern(c) {
    const re = toRegex(c.regex, 'g');
    for (const { target, text, file } of textsFor(c.targets)) {
      let scopeText = text;
      if (c.first_chars) scopeText = text.slice(0, c.first_chars);
      if (c.field && target === 'answers') {
        for (const a of fieldsMatching(c.field)) {
          touched.add(a.field);
          re.lastIndex = 0;
          if (re.test(a.answer)) add(c, null, `answers: "${a.field}"`, `${c.message} [${short(a.answer, 60)}]`);
        }
        continue;
      }
      re.lastIndex = 0;
      for (const m of scopeText.matchAll(re)) {
        const line = text.slice(0, m.index).split('\n').length;
        add(c, null, `${target} line ${line}`, `${c.message} [${short(m[0].trim(), 60)}]`);
      }
    }
  },

  require_pattern(c) {
    const re = toRegex(c.regex);
    for (const { target, text } of textsFor(c.targets)) if (!re.test(text)) add(c, null, target, c.message);
  },

  field_required(c) {
    const hits = fieldsMatching(c.field);
    hits.forEach((a) => touched.add(a.field));
    for (const a of hits) if (isBlank(a.answer)) add(c, null, `answers: "${a.field}"`, `${c.message} [answer: ${a.answer || 'blank'}]`);
  },

  field_expect(c) {
    const postingHit = c.unless_posting && posting && toRegex(c.unless_posting).test(posting.text);
    const expect = postingHit ? c.else_expect : c.expect;
    for (const a of fieldsMatching(c.field)) {
      touched.add(a.field);
      if (isBlank(a.answer)) continue;
      if (c.unless_field && toRegex(c.unless_field).test(a.field)) continue;
      if (expect && !toRegex(expect).test(a.answer)) add(c, null, `answers: "${a.field}"`, `${postingHit && c.else_message ? c.else_message : c.message} [answer: ${short(a.answer, 60)}]`);
      if (c.forbid && !postingHit && toRegex(c.forbid).test(a.answer)) add(c, null, `answers: "${a.field}"`, `${c.message} [answer: ${short(a.answer, 60)}]`);
    }
  },

  field_number_min(c) {
    for (const a of fieldsMatching(c.field)) {
      touched.add(a.field);
      if (c.unless_field && toRegex(c.unless_field).test(`${a.field} ${a.answer}`)) continue;
      const nums = [...a.answer.replace(/,/g, '').matchAll(/\$?\s?(\d+(?:\.\d+)?)\s?(k\b)?/gi)].map((m) => +m[1] * (m[2] ? 1000 : 1)).filter((n) => n >= 1000);
      if (nums.length && Math.min(...nums) < c.min) add(c, null, `answers: "${a.field}"`, `${c.message} [answer: ${a.answer}]`);
    }
  },

  countries_match_posting(c) {
    if (!posting) return;
    for (const a of fieldsMatching(c.field)) {
      touched.add(a.field);
      const ticked = countriesIn(a.answer.replace(/,|;|\band\b/g, ' , '));
      if (!ticked.size) continue;
      const max = c.max_extra_when_open ?? 2;
      if (posting.countries.size && !posting.open) {
        const extra = [...ticked].filter((x) => !posting.countries.has(x));
        if (extra.length) add(c, null, `answers: "${a.field}"`, `${extra.length} of ${ticked.size} countries are not in the posting (${posting.location}): ${extra.join(', ')}. Tick only ${[...posting.countries].filter((x) => !REGIONS.europe.includes(x) || posting.countries.size < 6).join(', ')}.${c.message ? ` ${c.message}` : ''}`);
      } else if (ticked.size > max + (posting.countries.size || 0)) {
        add(c, null, `answers: "${a.field}"`, `${ticked.size} countries ticked; the posting names ${posting.countries.size ? [...posting.countries].join(', ') : 'none'}. Keep to the role's own plus at most ${max}.${c.message ? ` ${c.message}` : ''}`);
      }
    }
  },

  work_mode_match_posting(c) {
    if (!posting) return;
    for (const a of fieldsMatching(c.field)) {
      touched.add(a.field);
      const f = a.field.toLowerCase(); const ans = a.answer.toLowerCase();
      let said = 'unclear';
      if (/\bremote\b/.test(f) && /^\s*yes\b/.test(ans)) said = 'remote';
      else if (/\bremote\b/.test(f) && /^\s*no\b/.test(ans)) said = 'office';
      else if (/\b(?:office|on-?site|in person)\b/.test(f) && /^\s*yes\b/.test(ans)) said = 'office';
      if (/\bboth\b|\beither\b|\bopen to\b|\bremote or (?:office|hybrid)\b|\b(?:office|hybrid) or remote\b/.test(ans)) said = 'flexible';
      else if (said === 'unclear') said = /\b(?:office|on-?site|in person)\b/.test(ans) ? 'office' : /\bremote\b/.test(ans) ? 'remote' : 'unclear';
      const m = posting.mode;
      if (said === 'flexible') continue;
      if (m === 'not stated') add(c, 'warning', `answers: "${a.field}"`, `The posting does not say remote or office, and the answer commits to "${said}". Give what the company wants; when it is not stated, say he is open to either. ${c.message || ''}`.trim());
      else if ((m === 'remote' && said === 'office') || (/hybrid|office/.test(m) && !/remote/.test(m) && said === 'remote')) add(c, null, `answers: "${a.field}"`, `Answer says "${said}" but the posting is ${m}. ${c.message || ''}`.trim());
    }
  },

  title_for_role(c) {
    const titleText = posting ? `${posting.title}\n${posting.text}` : '';
    const wantsBuilder = posting && c.builder_signals && toRegex(c.builder_signals).test(titleText);
    const wantsLead = posting && c.lead_signals && toRegex(c.lead_signals).test(posting.title);
    const judge = (value, where) => {
      for (const n of c.never || []) if (toRegex(n).test(value.trim())) { add(c, null, where, `"${value.trim()}" is a title he has said never to use. Default: ${c.default}.`); return; }
      if (c.builder_title && toRegex(c.builder_title).test(value) && posting && !wantsBuilder) add(c, value.toLowerCase().includes(String(c.default).toLowerCase()) ? 'warning' : null, where, `"${short(value.trim(), 50)}" for "${posting.title}", which does not ask for a builder. Default: ${c.default}.`);
      if (c.lead_title && wantsLead && !toRegex(c.lead_title).test(value)) add(c, 'warning', where, `"${posting.title}" is a lead or executive role; "${short(value.trim(), 50)}" undersells the team he directed.`);
    };
    for (const a of fieldsMatching(c.field)) { touched.add(a.field); if (!isBlank(a.answer)) judge(a.answer, `answers: "${a.field}"`); }
    for (const { target, text } of textsFor(['letter', 'message'])) {
      for (const m of text.matchAll(/\b(?:i am|i'm|as) an? ((?:[a-z-]+ ){0,2}designer|design engineer)\b/gi)) judge(m[1], `${target}: "${m[0]}"`);
    }
    if (c.check_cv_headline && docs.cv) {
      const h = cvHeadline().split(/[·|]/)[0].trim();
      if (h) judge(h, 'cv headline');
      for (const a of fieldsMatching(c.field)) {
        if (isBlank(a.answer) || !h) continue;
        const core = (s) => norm(s).replace(/\b(?:senior|staff|lead|principal)\b/g, '').trim();
        if (!core(h).includes(core(a.answer)) && !core(a.answer).includes(core(h))) add(c, null, `answers: "${a.field}"`, `Title "${a.answer}" does not match the CV headline "${h}". The recruiter sees both.`);
      }
    }
  },

  cover_letter(c) {
    if (opt.file) return;
    const field = fieldsMatching(c.field)[0];
    if (field) touched.add(field.field);
    const said = field ? field.answer : null;
    const noneSent = said != null && (isBlank(said) || /^(?:no|none|not attached|skipped)\b/i.test(said.trim()));
    if (noneSent && !/no (?:letter )?field|form has no/i.test(said)) add(c, null, `answers: "${field.field}"`, c.message || 'No cover letter, though the form had a field for one.');
    else if (!docs.letter && !noneSent && !(said && /no (?:letter )?field|form has no/i.test(said))) add(c, 'warning', 'role folder', 'No cover letter found and the answers do not say whether the form had a field. Record "Cover letter: none (no field)" or write one.');
  },

  numbers_sourced(c) {
    const srcText = (c.sources || ['facts.md']).map((f) => read(fromProfile(f)) || '').join('\n');
    const canon = (raw) => {
      let s = raw.replace(/[,\s]|US/g, '');
      const mult = /k$/i.test(s) ? 1e3 : /m$/i.test(s) ? 1e6 : 1;
      s = s.replace(/[^\d.]/g, '');
      return s ? String(+s * mult) : null;
    };
    const NUM = /(?:US)?[$₦£€]?\s?\d[\d,]*(?:\.\d+)?\s?(?:%|[kKmM]\b|\+)?\+?/g;
    const known = new Set([...srcText.matchAll(NUM)].map((m) => canon(m[0])).filter(Boolean));
    const ignore = c.ignore ? toRegex(c.ignore) : null;
    // A pay figure may come from the posting itself (its posted range), but only on a line that is about pay.
    const payLine = c.posting_ok_on && posting ? toRegex(c.posting_ok_on) : null;
    const fromPosting = payLine ? new Set([...(posting.text || '').matchAll(NUM)].map((m) => canon(m[0])).filter(Boolean)) : new Set();
    for (const { target, text } of textsFor(c.targets)) {
      const clean = text.replace(/https?:\/\/\S+/g, ' ').replace(/\+\d[\d\s]{7,}/g, ' ');
      const missing = new Set();
      const payNums = new Set();
      const payTexts = !payLine ? [] : target === 'answers'
        ? (docs.answers || []).filter((x) => payLine.test(x.field)).map((x) => x.answer)
        : clean.split('\n').filter((line) => payLine.test(line));
      for (const line of payTexts) for (const m of String(line).matchAll(NUM)) { const v = canon(m[0]); if (v && fromPosting.has(v)) payNums.add(v); }
      if (c.rule_ok_on && target === 'answers' && payLine) {
        const rule = toRegex(c.rule_ok_on);
        for (const x of docs.answers || []) if (payLine.test(x.field) && rule.test(x.source || '')) for (const m of String(x.answer).matchAll(NUM)) { const v = canon(m[0]); if (v) payNums.add(v); }
      }
      for (const m of clean.matchAll(NUM)) {
        const raw = m[0].trim();
        const v = canon(raw);
        if (!v) continue;
        const n = +v;
        if (/^(19|20)\d\d$/.test(raw)) continue; // a year
        if (n < 13 && !/[%$+]/.test(raw)) continue; // small counts are usually words or list numbers
        if (ignore && ignore.test(raw)) continue;
        if (!known.has(v) && !payNums.has(v)) missing.add(raw);
      }
      if (missing.size) add(c, null, target, `${c.message || 'Numbers not found in the facts files'}: ${[...missing].slice(0, 12).join(', ')}${missing.size > 12 ? ` and ${missing.size - 12} more` : ''}.`);
    }
  },

  years_claim(c) {
    const expected = new Date().getFullYear() - c.since;
    const W = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
    const re = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\+?\s+years?\b(?:\s+of)?\s+(?:experience\b|designing\b|in (?:product )?design\b|as an? (?:senior )?(?:product )?designer\b|of (?:product )?design\b)/gi;
    const judge = (n, where, raw) => {
      if (n > expected) add(c, null, where, `"${raw}" claims more than the ${expected} years since ${c.since}.`);
      else if (n < expected) add(c, 'warning', where, `"${raw}" undersells: it has been ${expected} years since ${c.since}.`);
    };
    for (const { target, text } of textsFor(c.targets)) {
      for (const m of text.matchAll(re)) judge(W[m[1].toLowerCase()] || +m[1], target, m[0]);
    }
    if (c.field) for (const a of fieldsMatching(c.field)) {
      touched.add(a.field);
      const n = /^\s*(\d{1,2})\b/.exec(a.answer);
      if (n) judge(+n[1], `answers: "${a.field}"`, a.answer);
    }
  },

  from_bank(c) {
    const bank = norm((c.sources || ['answer-bank.md']).map((f) => read(fromProfile(f)) || '').join('\n'));
    const allow = c.allow ? toRegex(c.allow) : null;
    const minWords = c.min_words || 6;
    const check = (text, where) => {
      const fresh = sentencesOf(text).filter((s) => words(s) >= minWords && !(allow && allow.test(s)) && !bank.includes(norm(s)));
      if (fresh.length) add(c, null, where, `${fresh.length} sentence(s) not in his own words on file: ${fresh.slice(0, 3).map((s) => `"${short(s, 70)}"`).join(' / ')}${fresh.length > 3 ? ' ...' : ''}. ${c.message || ''}`.trim());
    };
    for (const t of c.targets || ['answers']) {
      if (t === 'answers') for (const a of docs.answers || []) { const isList = !/[.!?]\s*$/.test(a.answer.trim()) && (a.answer.match(/,/g) || []).length >= 3; if (!isList && words(a.answer) >= (c.free_text_words || 20)) { touched.add(a.field); check(a.answer, `answers: "${a.field}"`); } }
      else for (const { target, text } of textsFor([t])) check(text.replace(/^(?:hi|hello|dear)\b.*$/gim, '').replace(/^thanks for your time\.[\s\S]*$/im, ''), target);
    }
  },

  max_options(c) {
    for (const a of docs.answers || []) {
      if (c.field && !toRegex(c.field).test(a.field)) continue;
      if (c.exclude_field && toRegex(c.exclude_field).test(a.field)) continue;
      if (words(a.answer) > 40) continue;
      const items = a.answer.split(/\s*[,;]\s*/).filter((x) => x.trim());
      if (items.length > c.max) { touched.add(a.field); add(c, null, `answers: "${a.field}"`, `${items.length} options ticked. ${c.message}`); }
    }
  },

  posting_forbid(c) {
    if (!posting) return;
    const where = c.where === 'title' ? posting.title : c.where === 'body' ? posting.text : posting.location;
    if (toRegex(c.regex).test(where)) add(c, null, `posting ${c.where || 'location'}`, `${c.message} [${short(where, 60)}]`);
  },

  external(c) {
    for (const { target, file } of textsFor(c.targets)) {
      if (!file) continue;
      const argv = c.command.map((x) => expandHome(x.replace('{file}', file).replace('{profile}', profileDir)));
      try {
        execFileSync(argv[0], argv.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        const out = `${e.stdout || ''}`.split('\n').filter((l) => /^ERROR/.test(l)).slice(0, 5).map((l) => l.replace(/^ERROR\s+/, '')).join(' | ');
        add(c, null, target, `${c.message || 'External check failed'}: ${out || short(String(e.message), 120)}`);
      }
    }
  },

  banned_list(c) {
    const t = read(fromProfile(c.file || 'banned.txt'));
    if (!t) return;
    const rules = t.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    for (const r of rules) KINDS.pattern({ ...c, regex: r, message: `On the banned list ("${r}").` });
  },

  superseded() {}, // handled in the rule scan below
};

for (const c of config.checks || []) {
  if (c.disabled) continue;
  if (c.applies && !c.applies.includes(runKind) && !(runKind !== 'application' && c.applies.includes('any'))) continue;
  const fn = KINDS[c.kind];
  if (!fn) { findings.push({ level: 'warning', check: c.id, ledger: [], where: 'checks file', message: `Unknown check kind "${c.kind}".` }); continue; }
  try { fn(c); } catch (e) { findings.push({ level: 'warning', check: c.id, ledger: [], where: 'checks file', message: `Check crashed: ${e.message}` }); }
}

// ---------- stale rules: old wording still live in the rule files ----------
const ruleFindings = [];
if (opt.rules) {
  for (const c of (config.checks || []).filter((x) => x.kind === 'superseded' && !x.disabled)) {
    const re = toRegex(c.regex, 'g');
    const files = (c.files || []).flatMap((f) => {
      const p = fromRoot(f);
      if (f.endsWith('/') && existsSync(p)) return readdirSync(p).filter((x) => x.endsWith('.md')).map((x) => path.join(f, x));
      return [f];
    });
    for (const f of files) {
      const file = fromRoot(f); const t = read(file);
      if (!t) continue;
      re.lastIndex = 0;
      for (const m of t.matchAll(re)) {
        const line = t.slice(0, m.index).split('\n').length;
        ruleFindings.push({ level: c.severity || 'error', check: c.id, ledger: ledgerFor(c.id), where: `${f}:${line}`, message: `${c.message} [${short(m[0].trim(), 70)}]` });
      }
    }
  }
}

// ---------- ledger health: every correction must have a check ----------
const checkIds = new Set((config.checks || []).map((c) => c.id));
const ledgerIssues = [];
for (const e of ledger) {
  if (/superseded|retired/.test(e.status)) continue;
  if (!e.manual && !e.checkIds.length) ledgerIssues.push(`${e.id} has no check. Add one (a check id, or "manual: <question>").`);
  for (const id of e.checkIds) if (!checkIds.has(id)) ledgerIssues.push(`${e.id} names check \`${id}\`, which is not in preflight-checks.json.`);
}
const manualQs = ledger.filter((e) => e.manual && e.question && !/superseded|retired/.test(e.status) && (!e.applies || e.applies.split(/[,\s]+/).some((a) => a === runKind || (runKind === 'application' && /^(?:form|letter|cv)$/.test(a)) || a === 'any')));

// ---------- report ----------
const all = [...findings, ...ruleFindings];
const errors = all.filter((f) => f.level === 'error').length;
const warnings = all.length - errors;
const untouched = (docs.answers || []).filter((a) => !touched.has(a.field)).map((a) => a.field);
const rel = (f) => (f ? path.relative(process.cwd(), f) : 'none');

if (opt.json) {
  console.log(JSON.stringify({ role: roleName || opt.file, posting: posting && { title: posting.title, location: posting.location, countries: [...posting.countries], mode: posting.mode }, files: { answers: rel(docs.answersFile), cv: rel(docs.cvFile), letter: rel(docs.letterFile) }, errors, warnings, findings: all, untouchedFields: untouched, manual: manualQs.map((e) => ({ id: e.id, question: e.question })), ledgerIssues }, null, 2));
  process.exit(errors ? 1 : 0);
}

const out = [];
out.push(`Pre-flight: ${roleName || opt.file} (${runKind})`);
if (posting) out.push(`Posting: "${posting.title}" · location "${posting.location || '?'}" → ${posting.open ? 'open (anywhere)' : posting.countries.size ? [...posting.countries].join(', ') : 'no country found'} · work mode: ${posting.mode}`);
else if (!opt.file) out.push('Posting: no job-description.md in the folder. Save the posting first.');
out.push(`Read: answers ${rel(docs.answersFile)}${docs.answers ? ` (${docs.answers.length} fields)` : ''} · CV ${rel(docs.cvFile)} · letter ${rel(docs.letterFile)}`);
out.push(`Ledger: ${ledger.length} entries (${ledger.filter((e) => e.checkIds.length).length} with automated checks, ${ledger.filter((e) => e.manual).length} manual) · ${(config.checks || []).length} checks`);
const fmt = (f) => `  ${f.level === 'error' ? 'ERROR  ' : 'warning'} ${f.where}: ${f.message}  (${f.check}${f.ledger.length ? ` · ${f.ledger.join(', ')}` : ''})`;
if (findings.length) { out.push('', 'Deliverable'); findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1)).forEach((f) => out.push(fmt(f))); }
if (ruleFindings.length) { out.push('', 'Rule files (old wording a newer correction replaced; retire it)'); ruleFindings.forEach((f) => out.push(fmt(f))); }
if (untouched.length) out.push('', `Fields no check covered (read each as the recruiter would): ${untouched.join(' · ')}`);
if (manualQs.length) { out.push('', 'Manual checks from the ledger (answer each before showing the user)'); manualQs.forEach((e) => out.push(`  [ ] ${e.id}: ${e.question}`)); }
if (ledgerIssues.length) { out.push('', 'Ledger health'); ledgerIssues.forEach((l) => out.push(`  warning ${l}`)); }
out.push('', errors ? `${errors} error(s), ${warnings} warning(s). Fix the errors before the user sees this.` : `No errors, ${warnings} warning(s). Read the warnings and the manual checks, then show the user.`);
console.log(out.join('\n'));
process.exit(errors ? 1 : 0);
