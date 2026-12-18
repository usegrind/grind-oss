#!/usr/bin/env node
// Reads a CV or cover letter the way an applicant tracking system does (plain
// text pulled out of the PDF) and reports what a parser would get wrong.
//
//   node ats-check.mjs <cv.pdf> [--job <posting.txt|md>] [--keywords <file>] [--letter] [--json]
//
// --job       the posting; terms it repeats are checked against the CV.
// --keywords  one term per line (# comments). Start a line with ! for a must-have.
//             Better than --job alone: pick the terms by reading the posting.
// --source    the text the PDF was made from (the CV build's .txt). Measures how many
//             of its words survive extraction: the closest thing to a readability percentage.
// --letter    cover-letter rules (no section checks, company and role named).
//
// The scores are this script's own proxy, not what any vendor computes:
//   parse score  share of parsing checks passed (weighted), aim for 95+.
//   match score  share of the posting's terms found in the text, aim for 75+
//                overall and every must-have, but only with terms that are true.
// Needs poppler (pdftotext, pdfinfo, pdffonts). Plain .txt or .md input skips
// the PDF checks.

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = { file: null, job: null, keywords: null, source: null, letter: false, json: false };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--job') opt.job = argv[++i];
  else if (a === '--keywords') opt.keywords = argv[++i];
  else if (a === '--source') opt.source = argv[++i];
  else if (a === '--letter') opt.letter = true;
  else if (a === '--json') opt.json = true;
  else if (!opt.file) opt.file = a;
}
if (!opt.file) {
  console.error('Usage: node ats-check.mjs <file.pdf|.txt> [--job posting] [--keywords file] [--letter] [--json]');
  process.exit(2);
}

const isPdf = /\.pdf$/i.test(opt.file);
const run = (cmd, args) => {
  try { return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 20e6 }); } catch { return null; }
};

let text = '';
let info = '';
let fonts = '';
if (isPdf) {
  text = run('pdftotext', ['-enc', 'UTF-8', opt.file, '-']);
  if (text === null) {
    console.error('pdftotext not found. Install poppler (brew install poppler) or pass a .txt export.');
    process.exit(2);
  }
  info = run('pdfinfo', [opt.file]) ?? '';
  fonts = run('pdffonts', [opt.file]) ?? '';
} else {
  text = readFileSync(opt.file, 'utf8');
}

const lines = text.split(/\r?\n/).map((l) => l.replace(/\f/g, '').trim());
const nonEmpty = lines.filter(Boolean);
const lower = text.toLowerCase();
const checks = [];
const add = (id, weight, pass, detail, fix) => checks.push({ id, weight, pass, detail, fix: pass ? null : fix });

// ---------- PDF-level checks
if (isPdf) {
  const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1] ?? 0);
  const size = statSync(opt.file).size;
  add('text-layer', 10, text.replace(/\s/g, '').length > 600, `${text.replace(/\s/g, '').length} characters of text extracted`, 'The PDF has little or no text layer (scanned or exported as an image). Export it as real text.');
  const fontRows = fonts.split('\n').slice(2).filter((r) => r.trim());
  const notEmbedded = fontRows.filter((r) => /\bno\b/.test(r.split(/\s+/).slice(-5, -3).join(' ')));
  const noUnicode = fontRows.filter((r) => r.split(/\s+/).slice(-3, -2)[0] === 'no');
  add('fonts', 5, fontRows.length > 0 && !notEmbedded.length && !noUnicode.length, `${fontRows.length} fonts, ${notEmbedded.length} not embedded, ${noUnicode.length} without a Unicode map`, 'Embed every font with a Unicode map, or letters may come out as garbage.');
  add('pages', opt.letter ? 2 : 4, opt.letter ? pages === 1 : pages >= 1 && pages <= 2, `${pages} page(s)`, opt.letter ? 'Keep a cover letter to one page.' : 'Keep the CV to two pages.');
  add('file-size', 2, size < 2_000_000, `${Math.round(size / 1024)} KB`, 'Keep the file under 2 MB. Some portals reject larger uploads.');
  const base = path.basename(opt.file);
  add('file-name', 2, /[a-z]+.*[- ].*(cv|resume|cover letter)/i.test(base) && !/final|v\d|copy|untitled/i.test(base), base, 'Name the file "First Last - CV - Company - Role.pdf". No "final", "v2" or "copy".');

  // Links: every hyperlink's address should also be readable as text.
  const raw = readFileSync(opt.file, 'latin1');
  const uris = [...new Set([...raw.matchAll(/\/URI\s*\(([^)]+)\)/g)].map((m) => m[1]))].filter((u) => /^https?:/i.test(u) && !/^mailto:/i.test(u));
  const hidden = uris.filter((u) => {
    const bare = u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '').toLowerCase();
    return !lower.includes(bare.split(/[?#]/)[0]);
  });
  // Profile links (and shorteners) must be readable as text. A company or project
  // name that also happens to link somewhere loses nothing a parser needs.
  const PROFILE = /linkedin\.com\/in\/|github\.com\/[^/]+\/?$|behance\.net|dribbble\.com|contra\.com|figma\.com\/@|adplist\.org|bit\.ly|tinyurl|t\.co\//i;
  const hiddenProfile = hidden.filter((u) => PROFILE.test(u));
  add('links-visible', 8, hiddenProfile.length === 0, `${uris.length} links, ${hiddenProfile.length} profile link(s) only behind a label${hiddenProfile.length ? `: ${hiddenProfile.slice(0, 6).join(', ')}` : ''}${hidden.length > hiddenProfile.length ? `; ${hidden.length - hiddenProfile.length} other link(s) behind names (fine)` : ''}`, 'Show profile URLs as text (for example "behance.net/yourname"), not only behind a word like "Portfolio". Parsers read text, not link targets. Avoid shorteners like bit.ly: they hide where the link goes.');

  // Header and footer text repeated on every page lands in the middle of the content.
  if (pages > 1) {
    const perPage = text.split('\f').filter((p) => p.trim()).map((p) => new Set(p.split('\n').map((l) => l.trim()).filter(Boolean)));
    const repeated = [...perPage[0]].filter((l) => perPage.every((s) => s.has(l)) && l.length < 40);
    const pageMarks = nonEmpty.filter((l) => /^page\s*\d+/i.test(l) || /^\d+\s*(\/|of)\s*\d+$/i.test(l));
    add('header-footer', 4, repeated.length === 0 && pageMarks.length === 0, repeated.length || pageMarks.length ? `repeated on every page: ${[...repeated, ...pageMarks].slice(0, 4).join(' | ')}` : 'none', 'Running headers or footers ("NAME", "PAGE 01") end up mid-content in the text. Drop them or keep them out of the text layer.');
  }
}

// ---------- Fidelity: do the real words come out of the PDF intact?
let fidelity = null;
if (opt.source) {
  const tokens = (t) => t.toLowerCase().replace(/https?:\/\/(www\.)?/g, '').split(/[^\p{L}\p{N}@.+#/-]+/u).map((w) => w.replace(/^[.\-/]+|[.\-/]+$/g, '')).filter((w) => w.length > 1);
  const have = new Map();
  for (const w of tokens(text)) have.set(w, (have.get(w) ?? 0) + 1);
  const want = tokens(readFileSync(opt.source, 'utf8'));
  let ok = 0;
  const lost = new Set();
  for (const w of want) {
    const n = have.get(w) ?? 0;
    if (n > 0) { ok++; have.set(w, n - 1); } else lost.add(w);
  }
  fidelity = Math.round((ok / Math.max(1, want.length)) * 1000) / 10;
  add('fidelity', 12, fidelity >= 98, `${fidelity}% of the source words extracted intact${lost.size ? `; lost or merged: ${[...lost].slice(0, 10).join(', ')}` : ''}`, 'Words are merging or splitting in extraction. Widen word spacing, reduce letter-spacing, avoid text in images or ligature-heavy fonts.');
}

// ---------- Contact details, read as text
const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(text)?.[0];
const phone = /\+?\d[\d\s().-]{8,}\d/.exec(text)?.[0];
add('email', 6, Boolean(email), email ?? 'no email found in the text', 'Put the email address in the body text, not in a header, footer or image.');
if (!opt.letter) {
  add('phone', 3, Boolean(phone), phone ?? 'no phone found', 'Add a phone number with the country code.');
  add('name-first', 4, nonEmpty.length > 0 && nonEmpty[0].split(/\s+/).length <= 4 && /^[\p{L} .'-]+$/u.test(nonEmpty[0]), `first line: "${nonEmpty[0] ?? ''}"`, 'The first line of text should be the name alone.');
  add('location', 2, /\b(kenya|nigeria|australia|united (states|kingdom)|usa|uk|remote|,\s*[A-Z]{2}\b)/i.test(nonEmpty.slice(0, 6).join(' ')), 'checked the first six lines', 'Put city and country near the name. Some systems filter by location.');
  add('portfolio-text', 3, /\b[\w-]+\.(com|io|co|me|dev|design|net|app|xyz)\b/i.test(nonEmpty.slice(0, 6).join(' ').replace(/[\w.+-]+@[\w.-]+/g, '')), 'checked the first six lines for a web address', 'Show the portfolio address as text near the name.');
  add('linkedin', 2, /linkedin\.com\/in\//i.test(text), /linkedin\.com\/in\/[\w-]+/i.exec(text)?.[0] ?? 'not found as text', 'Show the LinkedIn URL as text.');
}

// ---------- Sections
const HEADINGS = {
  summary: /^(summary|profile|about( me)?|professional summary)$/i,
  experience: /^(experience|work experience|professional experience|employment( history)?|work history)$/i,
  skills: /^(skills|technical skills|core skills|key skills|skills (and|&) tools)$/i,
  education: /^(education|education (and|&) (training|certifications?))$/i,
};
const found = {};
for (const l of nonEmpty) for (const [k, re] of Object.entries(HEADINGS)) if (re.test(l)) found[k] = l;
const ODD = /^(selected builds|open-source contributions|arsenal|toolbox|my story|what i do)$/i;
const odd = nonEmpty.filter((l) => ODD.test(l));
if (!opt.letter) {
  add('sections', 8, ['experience', 'skills', 'education'].every((k) => found[k]), `found: ${Object.values(found).join(', ') || 'none'}`, 'Use the standard headings parsers look for: Summary, Experience, Skills, Education (plus Projects, Awards, Certifications).');
  add('section-names', 2, odd.length === 0, odd.length ? `non-standard: ${odd.join(', ')}` : 'all standard', 'Rename non-standard headings (for example "Selected builds" to "Projects").');
}

// ---------- Dates
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE = `(?:${MONTH}\\s+\\d{4}|\\d{1,2}/\\d{4}|\\d{4})`;
const RANGE = new RegExp(`${DATE}\\s*(?:[-–—]|to)\\s*(?:${DATE}|present|current|now)`, 'gi');
const ranges = text.match(RANGE) ?? [];
if (!opt.letter) {
  add('dates', 5, ranges.length >= 3, `${ranges.length} date ranges recognised`, 'Write dates as "Apr 2022 - Apr 2024" or "Apr 2022 to Present", the same way everywhere.');
  // A date range that only appears after the role's bullets has lost its place in the reading order.
  const orphans = [];
  for (let i = 1; i < lines.length; i++) {
    if (!new RegExp(`^${RANGE.source}`, 'i').test(lines[i])) continue;
    let j = i - 1;
    while (j >= 0 && !lines[j]) j--;
    if (j >= 0 && /^[-•▪*]\s/.test(lines[j])) orphans.push(lines[i]);
  }
  // Parsers read PDFs two ways: plain reading order and layout-aware. Score the
  // layout reading fully, and the plain one lightly.
  const layout = isPdf ? (run('pdftotext', ['-layout', '-enc', 'UTF-8', opt.file, '-']) ?? '') : text;
  const layoutLines = layout.split(/\r?\n/).map((l) => l.replace(/\f/g, '').trim());
  const sameLine = (d) => layoutLines.some((l) => l.includes(d) && l.replace(d, '').trim().length > 3 && !/^[-•▪*]\s/.test(l));
  const stillOrphan = orphans.filter((d) => !sameLine(d));
  add('date-order', 6, stillOrphan.length === 0, stillOrphan.length ? `${stillOrphan.length} date(s) not on their role's line: ${stillOrphan.slice(0, 3).join(' | ')}` : 'every date sits on its role\'s line', 'Put each role\'s dates on the same line as the title or company, before the bullets, so a parser ties them to the right job.');
  add('date-order-plain', 1, orphans.length === 0, orphans.length ? `${orphans.length} date(s) read after the bullets in plain reading order: ${orphans.slice(0, 3).join(' | ')}` : 'dates read in order', 'Minor: a simple parser may read this date after the bullets, usually when the role sits at the bottom of a page. Moving the entry to the next page or shortening the page above fixes it.');
  const bullets = nonEmpty.filter((l) => /^[-•▪*]\s/.test(l));
  const withNumbers = bullets.filter((b) => /\d/.test(b));
  add('bullets', 3, bullets.length >= 6, `${bullets.length} bullets, ${withNumbers.length} with a number`, 'Use simple bullets (- or •) for achievements.');
  add('numbers', 3, bullets.length > 0 && withNumbers.length / bullets.length >= 0.3, `${Math.round((withNumbers.length / Math.max(1, bullets.length)) * 100)}% of bullets carry a number`, 'At least a third of the bullets should carry a real number.');
}

// ---------- Characters parsers stumble on
const odds = text.match(/[•▪●-�]/g) ?? [];
add('characters', 3, !odds.some((c) => /[-�]/.test(c)), odds.length ? `${odds.length} special characters` : 'clean', 'Replace icon fonts and private-use characters with plain text.');
const words = text.split(/\s+/).filter((w) => /[a-z]/i.test(w)).length;
add('length', 3, opt.letter ? words >= 150 && words <= 450 : words >= 350 && words <= 1100, `${words} words`, opt.letter ? 'Aim for 150 to 450 words.' : 'Aim for 350 to 1,100 words.');

// ---------- Keyword match
const STOP = new Set('a an and are as at be by for from has have in is it its of on or our that the their this to we will with you your who what can about across all also any as be been both but each into more most other over such than then they through up us very was were which while within work working years year team role experience ability strong excellent including etc'.split(' '));
function termsFromJob(job) {
  const toks = job.toLowerCase().replace(/[^a-z0-9+#./\s-]/g, ' ').split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));
  const count = new Map();
  for (let i = 0; i < toks.length; i++) {
    count.set(toks[i], (count.get(toks[i]) ?? 0) + 1);
    if (i + 1 < toks.length) { const bi = `${toks[i]} ${toks[i + 1]}`; count.set(bi, (count.get(bi) ?? 0) + 1); }
  }
  return [...count].filter(([t, c]) => c >= (t.includes(' ') ? 2 : 3)).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([t]) => ({ term: t, must: false }));
}
let terms = [];
if (opt.keywords) {
  terms = readFileSync(opt.keywords, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => ({ term: l.replace(/^!/, '').trim().toLowerCase(), must: l.startsWith('!') }));
} else if (opt.job) {
  terms = termsFromJob(readFileSync(opt.job, 'utf8'));
}
const flat = lower.replace(/\s+/g, ' ');
const stem = (t) => t.replace(/(ing|ed|es|s)$/i, '');
const hit = (t) => flat.includes(t) || t.split(' ').every((w) => flat.includes(stem(w)));
const matched = terms.filter((t) => hit(t.term));
const missing = terms.filter((t) => !hit(t.term));
const mustMissing = missing.filter((t) => t.must);

// ---------- Scores
const total = checks.reduce((s, c) => s + c.weight, 0);
const parseScore = Math.round((checks.filter((c) => c.pass).reduce((s, c) => s + c.weight, 0) / total) * 100);
const matchScore = terms.length ? Math.round((matched.length / terms.length) * 100) : null;

const report = { file: opt.file, parseScore, matchScore, fidelity, checks, keywords: terms.length ? { matched: matched.map((t) => t.term), missing: missing.map((t) => (t.must ? `!${t.term}` : t.term)) } : null };
if (opt.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Parse score: ${parseScore}/100 (aim for 95+)${matchScore !== null ? `   Match score: ${matchScore}/100 (aim for 75+, every must-have)` : ''}\n`);
  for (const c of checks.filter((c) => !c.pass).sort((a, b) => b.weight - a.weight)) console.log(`FIX   [${c.weight}] ${c.id}: ${c.detail}\n      ${c.fix}`);
  for (const c of checks.filter((c) => c.pass)) console.log(`ok    ${c.id}: ${c.detail}`);
  if (terms.length) {
    console.log(`\nKeywords found (${matched.length}/${terms.length}): ${matched.map((t) => t.term).join(', ') || 'none'}`);
    if (missing.length) console.log(`Missing: ${missing.map((t) => (t.must ? `!${t.term}` : t.term)).join(', ')}`);
    if (mustMissing.length) console.log('Add a must-have only where it is true for the person. Never add a skill the facts do not support.');
  }
}
process.exit(parseScore >= 95 && mustMissing.length === 0 ? 0 : 1);
