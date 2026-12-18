import { readFileSync, writeFileSync, readdirSync, existsSync, renameSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const WS = path.resolve(arg('workspace', '.')), DIR = path.resolve(arg('dir', path.join(WS, 'answer-board')));
const APPS = path.join(WS, 'applications'), TALKS = path.join(WS, 'outreach', 'speaking');
const IV_TALKING = new Set(['interview', 'live', 'recorded', 'call', 'phone', 'video', 'panel', 'onsite', 'ai-interview']);
const INBOX = path.resolve(arg('inbox', path.join(os.homedir(), 'Library/Application Support/Grind/inbox')));
const CAIRO = ['/opt/homebrew/bin/pdftocairo', '/usr/local/bin/pdftocairo'].find((p) => existsSync(p)), PDFINFO = ['/opt/homebrew/bin/pdfinfo', '/usr/local/bin/pdfinfo'].find((p) => existsSync(p));
const str = (v, n = 4000) => String(v ?? '').replace(/\u2014/g, ',').slice(0, n);
const list = (v, n = 40) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => str(x, 1200));

const out = [], problems = [];
const sources = [...(existsSync(APPS) ? readdirSync(APPS).map((d) => [d, path.join(APPS, d, 'interview.json')]) : []),
  ...(existsSync(TALKS) ? readdirSync(TALKS).map((d) => [d, path.join(TALKS, d, 'talk.json')]) : [])];
// a talk's brief: its pages as SVG and the PDF itself, in <dir>/talks, redrawn when the source is newer
function briefPages(id, rel) {
  const src = rel ? path.resolve(INBOX, rel) : ''; if (!src || !src.startsWith(INBOX + path.sep) || !existsSync(src) || !/\.pdf$/i.test(src)) return { pages: [], pdf: '' };
  const T = path.join(DIR, 'talks'), base = path.join(T, id), pdf = `${base}.pdf`;
  if (!process.argv.includes('--write') || !CAIRO) return { pages: [], pdf: '' };
  mkdirSync(T, { recursive: true });
  if (!existsSync(pdf) || statSync(pdf).mtimeMs < statSync(src).mtimeMs) {
    copyFileSync(src, pdf);
    let n = 1; try { n = Number((execFileSync(PDFINFO, [pdf], { timeout: 30000 }).toString().match(/Pages:\s+(\d+)/) || [])[1]) || 1; } catch {}
    for (let i = 1; i <= Math.min(n, 8); i++) { try { execFileSync(CAIRO, ['-svg', '-f', String(i), '-l', String(i), pdf, `${base}-p${i}.svg`], { timeout: 60000 }); } catch {} }
  }
  return { pages: readdirSync(T).filter((f) => new RegExp(`^${id}-p\\d+\\.svg$`).test(f)).sort((a, b) => Number(a.match(/-p(\d+)/)[1]) - Number(b.match(/-p(\d+)/)[1])), pdf: path.basename(pdf), name: path.basename(src) };
}
// Results: what came back after a step, recorded by a run in interview.json "results", with its screenshots in
// applications/<role>/results/. The images are copied to <dir>/results/<id>/ for the board (the server cannot read this drive).
const RID = /^r[a-z0-9]{4,20}$/;
function results(j, d, id) {
  const src = path.join(APPS, d, 'results'), dest = path.join(DIR, 'results', id.replace(/[^a-z0-9-]/gi, '-'));
  return (Array.isArray(j.results) ? j.results : []).slice(0, 30).filter((r) => r && RID.test(String(r.id))).map((r) => {
    const files = list(r.files, 8).filter((f) => new RegExp(`^${r.id}-[a-z0-9]{1,16}\\.(png|jpg)$`).test(f) && existsSync(path.join(src, f)));
    if (process.argv.includes('--write')) for (const f of files) { const to = path.join(dest, f); if (!existsSync(to)) { mkdirSync(dest, { recursive: true }); copyFileSync(path.join(src, f), to); } }
    const read = r.read && typeof r.read === 'object' ? { fits: list(r.read.fits, 6), gaps: list(r.read.gaps, 6), next: list(r.read.next, 6), at: str(r.read.at, 40) } : null;
    return { id: str(r.id, 24), at: str(r.at, 40), title: str(r.title, 140), note: str(r.note, 8000), link: /^https?:\/\//.test(str(r.link, 600)) ? str(r.link, 600) : '', files, read };
  });
}
function csvRows(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f || row.length) { row.push(f.replace(/\r$/, '')); rows.push(row); }
  const [h, ...b] = rows.filter((r) => r.some(Boolean));
  return h ? b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))) : [];
}
let logged = new Map();
try { logged = new Map(csvRows(readFileSync(path.join(WS, 'profile', 'outcomes.csv'), 'utf8').replace(/^﻿/, '')).map((r) => [r.id, r])); } catch { /* no outcome log: nothing to close */ }
const ckey = (s) => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const dayOf = (s) => (String(s || '').match(/^\d{4}-\d\d-\d\d/) || [])[0] || '';
const dayNum = (d) => Date.parse(`${d}T00:00:00Z`) / 864e5;
let saidCache = null;
function rejectionMails() {
  if (saidCache) return saidCache;
  saidCache = [];
  let files = []; try { files = readdirSync(INBOX).filter((n) => /^\d{4}-\d\d-\d\d\.md$/.test(n)); } catch { /* no inbox log: the date alone */ }
  for (const f of files) {
    let text; try { text = readFileSync(path.join(INBOX, f), 'utf8'); } catch { continue; }   // one unreadable day never stops the rest
    for (const block of text.split(/\n(?=## )/)) {
      const co = (block.match(/^- Company in tracker: (.+)$/m) || [])[1];
      const said = (block.match(/^- Read by Claude: (?:held: *)?reject(?:ed|ion)(?: \([^)]*\))?: "((?:[^"\\]|\\.){1,600})"/m) || [])[1];
      if (co && said) saidCache.push({ co: ckey(co), day: dayOf((block.match(/^- Date: (\S+)/m) || [])[1]) || f.slice(0, 10), said: said.replace(/\\(.)/g, '$1') });
    }
  }
  return saidCache;
}
function rejectionSaid(company, day, id) {
  if (!day) return '';
  // Another application at this company closed within a day of this one: the mail cannot be told apart.
  const near = (r) => r.id !== id && /^(rejected|withdrawn)/i.test(r.outcome || '') && ckey(r.company) === ckey(company) && dayOf(r.outcome_date) && Math.abs(dayNum(dayOf(r.outcome_date)) - dayNum(day)) <= 1;
  if ([...logged.values()].some(near)) return '';
  const hits = rejectionMails().filter((x) => x.co === ckey(company) && Math.abs(dayNum(x.day) - dayNum(day)) <= 1);
  if (hits.length !== 1) return '';
  const s = hits[0].said.trim();
  return s.length <= 150 ? s : `${s.slice(0, 150).replace(/\s+\S*$/, '')}...`;
}
function closedBy(d, j) {
  const r = logged.get(d);
  const kind = /^rejected/i.test(r?.outcome || '') ? 'Rejected' : /^withdrawn/i.test(r?.outcome || '') ? 'Withdrawn' : /^(closed|expired|undeliver)/i.test(r?.outcome || '') ? 'Closed' : '';
  if (!kind) return '';
  const day = dayOf(r.outcome_date);   // the logged day itself, never shifted by a time zone
  const when = day ? ` on ${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : '';
  const said = kind === 'Rejected' ? rejectionSaid(r.company || j.company, day, d) : '';
  return `${kind}${when}${said ? `: "${said}"` : ''}`;
}
for (const [d, f] of sources) {
  if (!existsSync(f)) continue;
  let j; try { j = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { problems.push(`${d}: ${e.message}`); continue; }
  if (!j.company || !j.stage) { problems.push(`${d}: company and stage are required`); continue; }
  const setup = {}; for (const k of ['home', 'cowork', 'other']) setup[k] = list(j.setup?.[k]);
  out.push({
    id: str(j.id || d, 120), folder: d, company: str(j.company, 120), domain: str(j.domain, 120), role: str(j.role, 200), stage: str(j.stage, 200), kind: str(j.kind, 40), group: j.kind === 'talk' ? 'talk' : IV_TALKING.has(j.kind) ? 'interview' : 'step',
    closes: str(j.closes, 40), at: str(j.at, 40), applied: str(j.applied, 40), received: str(j.received, 40), from: str(j.from, 200), email: str(j.email, 200),
    location: str(j.location, 200), fit: Number.isFinite(j.fit) ? j.fit : null, cv: str(j.cv, 120), where: ['home', 'cowork', 'other'].includes(j.where) ? j.where : 'home',
    ...(j.kind === 'talk' ? { lead: str(j.lead, 120), topic: str(j.topic, 300), brief_doc: briefPages(str(j.id || d, 120).replace(/[^a-z0-9-]/gi, '-'), str(j.brief_file, 300)) } : {}),
    format: list(j.format, 12), setup, brief: list(j.brief, 20), risks: list(j.risks, 20), outcome: str(j.outcome, 200) || (j.kind === 'talk' ? '' : str(closedBy(d, j), 220)), taken: Number.isFinite(Date.parse(str(j.taken, 40))) ? str(j.taken, 40) : '',   // a date or nothing: a template placeholder never marks a step taken
    results: results(j, d, str(j.id || d, 120)),
    steps: (Array.isArray(j.steps) ? j.steps : []).slice(0, 30).map((s, i) => ({ id: str(s.id || `s${i + 1}`, 40), text: str(s.text, 300), due: str(s.due, 20) })),
    questions: (Array.isArray(j.questions) ? j.questions : []).slice(0, 20).map((q, i) => ({ id: str(q.id || `q${i + 1}`, 40), topic: str(q.topic, 200), ask: str(q.ask, 1200), listen: str(q.listen, 800), material: list(q.material, 20), gaps: list(q.gaps, 10) })),
  });
}
out.sort((a, b) => String(a.closes || a.at).localeCompare(String(b.closes || b.at)));
const doc = { built: new Date().toISOString(), interviews: out };
if (process.argv.includes('--write')) { const p = path.join(DIR, 'interviews.json'), tmp = `${p}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n'); renameSync(tmp, p); }
console.log(`interviews: ${out.length}${problems.length ? `; skipped: ${problems.join('; ')}` : ''}`);
