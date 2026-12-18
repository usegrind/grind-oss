#!/usr/bin/env node
// Builds the board's Resume tab: every CV version (families, A one-page, B impact, C standard, D design-first),
// how each did (sent, replies, next steps, rejections), the russian-roulette deck, ATS scores per CV sent, and a log of sends.
// Previews are each version's latest tailored PDF, rendered page by page as SVG with pdftocairo into <dir>/resume (vectors only,
// the board can't read the drive).
//
//   node resume.mjs --workspace <job applications folder> --dir <board data dir> [--write]
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, statSync, renameSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const WS = path.resolve(arg('workspace', '.')), DIR = path.resolve(arg('dir', path.join(WS, 'answer-board'))), OUT = path.join(DIR, 'resume');
const CAIRO = ['/opt/homebrew/bin/pdftocairo', '/usr/local/bin/pdftocairo'].find((p) => existsSync(p)), PDFINFO = ['/opt/homebrew/bin/pdfinfo', '/usr/local/bin/pdfinfo'].find((p) => existsSync(p));
const VARIANTS = path.join(WS, 'resume/content/variants.mjs');
if (!existsSync(VARIANTS)) {
  if (process.argv.includes('--write')) { const p = path.join(DIR, 'resume.json'), tmp = `${p}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify({ noCv: true, built: new Date().toISOString() }) + '\n'); renameSync(tmp, p); }
  console.log('resume: no CV content yet (resume/content/variants.mjs); the tab says how to set it up.');
  process.exit(0);
}
const V = await import(pathToFileURL(VARIANTS).href);
const all = Array.isArray(V.variants) ? V.variants : Object.entries(V.variants).map(([id, v]) => ({ id, ...v }));

// version letter and family from the id, as the deck uses them (A -1p, B -impact, C the family id, D -design)
const VERSION = { A: 'One page', B: 'Impact first', C: 'Standard', D: 'Design first' };
const famOf = (id) => id.replace(/-(1p|impact|design)$/, ''), verOf = (id) => (/-1p$/.test(id) ? 'A' : /-impact$/.test(id) ? 'B' : /-design$/.test(id) ? 'D' : 'C');

// CSV, quotes allowed
function csv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...rest] = rows; return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}
const outcomes = csv(readFileSync(path.join(WS, 'profile/outcomes.csv'), 'utf8'));
const REPLY = new Set(['rejected', 'interview', 'assessment', 'offer', 'hired']), NEXT = new Set(['interview', 'assessment', 'offer', 'hired']);
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };

const sends = outcomes.filter((r) => r.cv_variant && r.date_sent).map((r) => {
  const notes = read(path.join(WS, 'applications', r.id, 'notes.md'));
  const ats = [...notes.matchAll(/ATS parse (\d+), fidelity ([\d.]+)%/g)].pop();
  const up = read(path.join(WS, 'applications', r.id, 'upload-check.md')).match(/`(\.\.\/Resume\/CV\/[^`]+?\.pdf)`/);
  return { id: r.id, company: r.company.replace(/\s*\(.*$/, '').slice(0, 80), role: r.role.slice(0, 160), date: r.date_sent, variant: r.cv_variant, family: famOf(r.cv_variant), version: verOf(r.cv_variant),
    outcome: r.outcome || 'applied', outcomeDate: r.outcome_date || '', parse: ats ? Number(ats[1]) : null, fidelity: ats ? Number(ats[2]) : null, pdf: up ? path.resolve(WS, up[1]) : '' };
}).sort((a, b) => b.date.localeCompare(a.date));

// previews: the newest real PDF of each version, first page small for the card, every page larger for the detail
if (process.argv.includes('--write')) mkdirSync(OUT, { recursive: true });
const preview = {};
for (const v of all) {
  const s = sends.find((x) => x.variant === v.id && x.pdf && existsSync(x.pdf)); if (!s) continue;
  const pages = [];
  if (process.argv.includes('--write') && CAIRO) {
    const base = path.join(OUT, v.id), pdf = `${base}.pdf`;
    const fresh = !existsSync(pdf) || statSync(pdf).mtimeMs < statSync(s.pdf).mtimeMs || read(`${base}.src`) !== s.pdf;
    if (fresh) {
      copyFileSync(s.pdf, pdf); writeFileSync(`${base}.src`, s.pdf);
      for (const f of readdirSync(OUT).filter((f) => f.startsWith(`${v.id}-p`))) rmSync(path.join(OUT, f));
      let n = 1; try { n = Number((execFileSync(PDFINFO, [pdf], { timeout: 30000 }).toString().match(/Pages:\s+(\d+)/) || [])[1]) || 1; } catch {}
      for (let i = 1; i <= Math.min(n, 4); i++) { try { execFileSync(CAIRO, ['-svg', '-f', String(i), '-l', String(i), pdf, `${base}-p${i}.svg`], { timeout: 60000 }); } catch {} }
    }
    for (const f of readdirSync(OUT).filter((f) => new RegExp(`^${v.id}-p\\d+\\.svg$`).test(f)).sort()) pages.push(f);
  }
  preview[v.id] = { from: s.id, company: s.company, pages };
}

const stat = (list) => { const sent = list.length, replies = list.filter((x) => REPLY.has(x.outcome)).length, next = list.filter((x) => NEXT.has(x.outcome)).length, rejected = list.filter((x) => x.outcome === 'rejected').length;
  const parsed = list.filter((x) => x.parse != null); return { sent, replies, next, rejected, rate: sent ? Math.round((replies / sent) * 1000) / 10 : 0, parse: parsed.length ? Math.round((parsed.reduce((n, x) => n + x.parse, 0) / parsed.length) * 10) / 10 : null, last: list[0]?.date || '' }; };
const fams = [...new Set(all.map((v) => famOf(v.id)))];
const families = fams.map((f) => {
  const versions = all.filter((v) => famOf(v.id) === f).map((v) => ({ id: v.id, version: verOf(v.id), name: VERSION[verOf(v.id)], label: v.label || v.headline || v.id, headline: v.headline || '', tagline: v.tagline || '',
    pages: verOf(v.id) === 'A' ? 1 : (preview[v.id]?.pages.length || 2), ...stat(sends.filter((x) => x.variant === v.id)), preview: preview[v.id] || null })).sort((a, b) => a.version.localeCompare(b.version));
  return { id: f, label: String(all.find((v) => v.id === f)?.label || f).replace(/;\s*the person,[^)]*(?=\))/, ''), group: (V.GROUP_1 || []).includes(f) ? 1 : 2, versions, ...stat(sends.filter((x) => x.family === f)) };
}).sort((a, b) => b.sent - a.sent || a.label.localeCompare(b.label));

const rr = (() => { try { return JSON.parse(read(path.join(WS, 'data/russian-roulette.json'))); } catch { return {}; } })();
const deck = { mix: V.DECK || [], remaining: rr.deck || [], dealt: (rr.dealt || []).slice(-12).reverse().map((d) => ({ role: d.role, version: d.version, variant: d.variant, at: d.at })) };
const parsed = sends.filter((x) => x.parse != null);
const ats = { n: parsed.length, avg: parsed.length ? Math.round((parsed.reduce((n, x) => n + x.parse, 0) / parsed.length) * 10) / 10 : null,
  parse100: parsed.filter((x) => x.parse >= 100).length, parse95: parsed.filter((x) => x.parse >= 95).length, fid98: parsed.filter((x) => x.fidelity >= 98).length, minFid: parsed.length ? Math.min(...parsed.map((x) => x.fidelity)) : null };

const doc = { built: new Date().toISOString(), versions: VERSION, families, deck, ats, sends: sends.map(({ pdf, ...s }) => s), total: stat(sends) };
if (process.argv.includes('--write')) { const p = path.join(DIR, 'resume.json'), tmp = `${p}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(doc) + '\n'); renameSync(tmp, p); }
console.log(`resume: ${families.length} families, ${all.length} versions, ${sends.length} sends, ${Object.keys(preview).length} previews, ${ats.n} ATS scores`);
