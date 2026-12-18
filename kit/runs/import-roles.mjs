import { readFileSync, renameSync, writeFileSync, mkdirSync, appendFileSync, lstatSync, openSync, readSync, closeSync, constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : undefined; };
const FROM = arg('from'), WS = arg('workspace'), DRY = process.argv.includes('--dry');

const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const MODES = new Set(['remote', 'hybrid', 'onsite']);
const keyOf = (company, title) => `${company}\u0000${title}`.toLowerCase().replace(/[^a-z0-9\u0000]+/g, ' ').trim();
const urlKey = (u) => { try { const x = new URL(u); x.hash = ''; return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/$/, '')}${x.search}`.toLowerCase(); } catch { return ''; } };

/** The entries that may be queued, and why the others were refused. Pure, for the tests. */
export function checkRoles(raw, { queued = [], applied = [] } = {}) {
  const ok = [], refused = [];
  if (!Array.isArray(raw)) return { ok, refused: [{ why: 'roles.json is not a list' }] };
  const seenUrl = new Set([...queued, ...applied].map((r) => urlKey(r.posting_url || r.url || '')).filter(Boolean));
  const seenKey = new Set([...queued, ...applied].map((r) => keyOf(r.company || '', r.title || r.role || '')));
  for (const e of raw.slice(0, 30)) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) { refused.push({ why: 'not an entry' }); continue; }
    const r = { company: clean(e.company, 120), title: clean(e.title, 160), posting_url: clean(e.posting_url, 500), location: clean(e.location, 160), work_mode: clean(e.work_mode, 10).toLowerCase(), pay: clean(e.pay, 120) || 'not shown', posted_at: clean(e.posted_at, 10), score: Number(e.score), score_note: clean(e.score_note, 200), source: clean(e.source, 120) };
    let u; try { u = new URL(r.posting_url); } catch { u = null; }
    const why = !r.company || !r.title ? 'no company or title'
      : /^[=+\-@]/.test(r.company) || /^[=+\-@]/.test(r.title) ? 'starts like a spreadsheet formula'
      : e.score === null || e.score === '' || typeof e.score === 'boolean' ? 'no score'
      : !u || u.protocol !== 'https:' || u.username || u.password || !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(u.hostname) ? 'not a plain https posting address'
      : !MODES.has(r.work_mode) ? 'work mode is not remote, hybrid or onsite'
      : r.posted_at && !/^\d{4}-\d{2}-\d{2}$/.test(r.posted_at) ? 'posted date is not YYYY-MM-DD'
      : !Number.isFinite(r.score) || r.score < 0 || r.score > 100 ? 'score is not 0 to 100'
      : seenUrl.has(urlKey(r.posting_url)) || seenKey.has(keyOf(r.company, r.title)) ? 'already queued or applied' : '';
    if (why) { refused.push({ company: r.company, title: r.title, why }); continue; }
    r.score = Math.round(r.score); seenUrl.add(urlKey(r.posting_url)); seenKey.add(keyOf(r.company, r.title)); ok.push(r);
  }
  return { ok, refused };
}

// A file in Codex's folder: only a regular file of at most 1 MB, opened without following a link (a pipe or a link is
// refused, so nothing can make the import wait or read a file elsewhere). null when absent or refused.
function codexFile(f) {
  let st; try { st = lstatSync(f); } catch { return null; }
  if (!st.isFile() || st.size > 1 << 20) { console.log(`import-roles: ${path.basename(f)} is not a plain file under 1 MB; ignored`); return null; }
  const fd = openSync(f, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try { const b = Buffer.alloc(st.size); readSync(fd, b, 0, st.size, 0); return b.toString('utf8'); } finally { closeSync(fd); }
}
// The tracker's rows, read as CSV (quoted fields may hold commas).
function csvRows(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function main() {
  if (!FROM || !WS) { console.error('usage: import-roles.mjs --from <folder> --workspace <workspace> [--dry]'); process.exit(2); }
  const text = codexFile(path.join(FROM, 'roles.json'));
  if (text === null) { console.log('import-roles: Codex wrote no usable roles.json; nothing queued'); return; }
  let raw; try { raw = JSON.parse(text); } catch { console.log('import-roles: roles.json is not valid JSON; nothing queued'); process.exitCode = 1; return; }
  // The queue: only a queue that does not exist yet starts empty. Any other problem reading it (half written, unreadable,
  // a slow drive) stops here and writes nothing, so the person's queue is never replaced.
  const qFile = path.join(WS, 'applications', '_search', 'x-queue.json');
  let q;
  try { q = JSON.parse(readFileSync(qFile, 'utf8')); }
  catch (e) { if (e && e.code === 'ENOENT') q = { roles: [] }; else { console.log(`import-roles: the queue could not be read (${e && (e.code || e.name)}); nothing queued, the queue left as it is`); process.exitCode = 1; return; } }
  if (!q || typeof q !== 'object' || !Array.isArray(q.roles)) { console.log('import-roles: the queue is not in the expected shape; nothing queued, the queue left as it is'); process.exitCode = 1; return; }
  const applied = [];
  try { const [head = [], ...rows] = csvRows(readFileSync(path.join(WS, 'tracker.csv'), 'utf8')); const h = head.map((x) => x.toLowerCase().trim()); const ci = h.indexOf('company'), ri = h.findIndex((x) => /role|title/.test(x)), ui = h.findIndex((x) => /url|link/.test(x)); for (const c of rows) applied.push({ company: c[ci] || '', title: c[ri] || '', posting_url: c[ui] || '' }); } catch { /* no tracker yet */ }
  const { ok, refused } = checkRoles(raw, { queued: q.roles, applied });
  const now = new Date(), stamp = now.toISOString().slice(0, 16), day = now.toLocaleDateString('en-CA');
  for (const r of ok) q.roles.push({ ...r, source: `Codex Scout: ${r.source || 'web'}`, status: 'new', updated: stamp });
  console.log(`import-roles: ${ok.length} queued${ok.length ? ` (${ok.map((r) => `${r.company}, ${r.title}`).join('; ').slice(0, 400)})` : ''}; ${refused.length} refused${refused.length ? ` (${refused.map((r) => `${r.company || '?'}: ${r.why}`).join('; ').slice(0, 400)})` : ''}`);
  if (DRY) return;
  if (ok.length) { mkdirSync(path.dirname(qFile), { recursive: true }); writeFileSync(`${qFile}.tmp`, JSON.stringify(q, null, 2) + '\n'); renameSync(`${qFile}.tmp`, qFile); }
  const report = clean(codexFile(path.join(FROM, 'report.md')) || '', 600);
  const daily = path.join(WS, 'applications', '_search', `${day}-daily-report.md`);
  mkdirSync(path.dirname(daily), { recursive: true });
  appendFileSync(daily, `\n- ${now.toTimeString().slice(0, 5)} Scout on Codex: ${ok.length} queued, ${refused.length} refused.${report ? ` Codex's report: ${report}` : ''}\n`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
