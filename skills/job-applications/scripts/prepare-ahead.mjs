import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { politeGet, UNKNOWN } from './polite-fetch.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const WS = path.resolve(arg('workspace', '.')), MAX = Math.max(1, Math.min(40, Number(arg('max', 12)) || 12)), DAYS = Number(arg('days', 30)) || 30, WRITE = process.argv.includes('--write');
const read = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const rx = (o, d) => { try { return o?.source ? new RegExp(o.source, o.flags || 'i') : d; } catch { return d; } };

// ---- the rules (profile/config.json, search.prepare; defaults for a person who has none) ----
const cfg = read(path.join(WS, 'profile', 'config.json'), {}), S = cfg.search || {}, P = S.prepare || {};
const WANT = rx(S.find_jobs?.want, /\bdesign/i), NOT = rx(S.find_jobs?.not, /$^/), OFF = rx(S.discover?.off, /$^/), BRAND = rx(S.find_jobs?.brand_work, /$^/);
const BEST = rx(P.best_fit, /$^/), GOOD = rx(P.good_fit, /$^/);
const FIT = rx(P.fit_signals, /\b(AI|machine learning|LLM|agent(s|ic)?|games?|gaming|fintech|payments|banking|complex workflows?|enterprise|founder|zero to one|0 to 1|prototyp\w*)\b/gi);
const PLACES = rx(P.score_places, /$^/);
const ANYWHERE = /\b(work from anywhere|remote[- ](?:first,? )?(?:worldwide|global(?:ly)?|anywhere)|anywhere in the world|team members across the globe|fully distributed|hire (?:from )?anywhere)\b/i;
const REMOTE = /\b(fully remote|100% remote|remote[- ]first|remote (?:role|position|job|opportunity|team)|remote,? (?:worldwide|global|anywhere|EMEA|Europe|Africa)|work(?:ing)? remotely)\b/i, EMEA = /\bEMEA\b|\bEurope(?:an)? time ?zones?\b|\bAfrica\b/i;
const LOCKED = /\b(must (?:be )?(?:based|located|reside|live) in|(?:US|U\.S\.|UK|EU|Canada)[- ]only|only (?:open to )?(?:candidates|applicants) (?:based|located|residing) in|authori[sz]ed to work in the (?:US|United States|UK|United Kingdom)|on[- ]?site|in[- ]office (?:five|5) days)\b/i;
const SPONSOR = /\b(visa sponsorship (?:is )?available|we (?:can|will|do) sponsor|sponsor(?:s|ship)? (?:is )?(?:available|offered|provided)|relocation (?:support|assistance|package))\b/i;
const NO_SPONSOR = /\b(unable to sponsor|cannot sponsor|can't sponsor|not (?:able to )?sponsor|no (?:visa )?sponsorship|do(?:es)? not (?:offer |provide )?sponsor)\b/i;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;

const norm = (u) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/$/, '')}`.toLowerCase(); } catch { return String(u || '').toLowerCase(); } };
const keyOf = (c, t) => `${c}|${t}`.toLowerCase().replace(/[^a-z0-9|]+/g, ' ').trim();
const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)));
export function textOf(html) {
  return decode(String(html).replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|li|h[1-6]|div)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim().slice(0, 60000);
}

// The tracker's rows, read as CSV (quoted fields may hold commas).
function csvRows(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') q = false; else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (ch !== '\r') f += ch; }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
/** The rubric in profile/targeting.md, by rule. Returns { score10, score, parts, signals, skip }. Pure, for the tests. */
export function scoreRole(role, text, facts = {}) {
  const t = `${role.title}`, all = `${role.title}\n${role.location || ''}\n${text}`, parts = [];
  const add = (n, why) => { if (n) parts.push(`${n > 0 ? '+' : ''}${n} ${why}`); return n; };
  const signals = {
    anywhere: ANYWHERE.test(all), remote: /\bremote\b/i.test(role.location || '') || REMOTE.test(text.slice(0, 6000)), emea: EMEA.test(all),
    sponsor: SPONSOR.test(text), noSponsor: NO_SPONSOR.test(text), locked: LOCKED.test(all) && !ANYWHERE.test(all),
    years: Number((text.match(/(\d{1,2})\+?\s*(?:-|to|–)?\s*\d{0,2}\+?\s*years/i) || [])[1]) || null,
    fit: [...new Set((text.match(FIT) || []).map((x) => x.toLowerCase()))].slice(0, 8),
  };
  if (BRAND.test(t) || OFF.test(t) || NOT.test(t)) return { score10: 0, score: 0, parts: ['skip list: the title'], signals, skip: 'the title is on the skip list' };
  let s = 0;
  s += add(WANT.test(t) ? 2 : 0, 'title on the roles list');
  s += add(BEST.test(all) ? 2 : GOOD.test(all) ? 1 : 0, 'industry fit');
  s += add(signals.fit.length >= 3 ? 2 : 0, `fit signals (${signals.fit.slice(0, 4).join(', ')})`);
  s += add(signals.anywhere || signals.remote || PLACES.test(all) || /\bflexible\b/i.test(all) ? 2 : 0, signals.anywhere ? 'remote from anywhere' : 'remote, a scored place or flexible');
  s += add(EMAIL.test(text) ? 1 : 0, 'an email address to write to');
  s += add(Number(facts.staff) > 0 && Number(facts.staff) < 100 ? 1 : 0, 'under 100 staff');
  s += add(signals.locked && !PLACES.test(all) ? -3 : 0, 'locked to a place he cannot work from');
  s += add(signals.years >= 10 ? -2 : 0, '10+ years asked');
  const score10 = Math.max(0, Math.min(10, s));
  return { score10, score: score10 * 10, parts, signals, skip: '' };
}

// Which share of the day's mix the role belongs to (CLAUDE.md, "The day's mix"), from its signals.
export const mixOf = (sig) => (sig.anywhere ? 'anywhere' : sig.sponsor ? 'sponsor' : sig.noSponsor ? 'none' : 'silent');

async function main() {
  const search = path.join(WS, 'applications', '_search');
  const leadsFile = (readdirSync(search).filter((f) => /^\d{4}-\d\d-\d\d-leads\.json$/.test(f)).sort().at(-1)) || '';
  const leads = read(path.join(search, leadsFile), { roles: [] }).roles || [];
  const qFile = path.join(search, 'x-queue.json');
  let q; try { q = JSON.parse(readFileSync(qFile, 'utf8')); } catch (e) { if (e.code === 'ENOENT') q = { roles: [] }; else { console.log(`prepare-ahead: the queue could not be read (${e.code || e.name}); nothing prepared`); process.exitCode = 1; return; } }
  if (!Array.isArray(q.roles)) { console.log('prepare-ahead: the queue is not in the expected shape; nothing prepared'); process.exitCode = 1; return; }
  const seenUrl = new Set(q.roles.map((r) => norm(r.posting_url || r.url || '')).filter(Boolean)), seenKey = new Set(q.roles.map((r) => keyOf(r.company, r.title)));
  try { const [head = [], ...rows] = csvRows(readFileSync(path.join(WS, 'tracker.csv'), 'utf8')); const h = head.map((x) => x.toLowerCase().trim()), ci = h.indexOf('company'), ti = h.findIndex((x) => /role|title/.test(x)), ui = h.findIndex((x) => /url|link/.test(x)); for (const c of rows) { if (c[ci]) seenKey.add(keyOf(c[ci], c[ti] || '')); if (ui > -1 && c[ui]) seenUrl.add(norm(c[ui])); } } catch { /* no tracker yet */ }
  const cutoff = Date.now() - DAYS * 86400e3;
  // Newest first; a role is taken once, even when the feeds list it twice (by address or by company and title).
  const fresh = [];
  for (const r of leads.filter((x) => x.url && /^https:\/\//.test(x.url) && x.company && x.title && WANT.test(x.title) && !(Date.parse(x.published) < cutoff)).sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')))) {
    if (fresh.length >= MAX) break;
    const u = norm(r.url), k = keyOf(r.company, r.title);
    if (seenUrl.has(u) || seenKey.has(k)) continue;
    seenUrl.add(u); seenKey.add(k); fresh.push(r);
  }
  // What the board already knows about each company (its own records; no extra calls).
  const boardDir = [process.env.GRIND_BOARD, path.join(os.homedir(), 'Library', 'Application Support', 'job-applications', 'answer-board'), path.join(WS, 'answer-board')].find((d) => d && existsSync(path.join(d, 'company-funding.json')));
  const funding = boardDir ? read(path.join(boardDir, 'company-funding.json'), {}) : {}, industries = boardDir ? read(path.join(boardDir, 'company-industries.json'), {}) : {};
  const today = new Date().toLocaleDateString('en-CA'), stamp = new Date().toISOString().slice(0, 16), done = [], failed = [];
  for (const r of fresh) {
    const html = await politeGet(r.url, { as: 'text', tries: 1 });
    if (!html || html === UNKNOWN) { failed.push(`${r.company}, ${r.title}: the posting did not answer`); continue; }
    if (html.length > 5e6) { failed.push(`${r.company}, ${r.title}: the page is too large to be a posting`); continue; }
    const text = textOf(html);
    if (text.length < 300) { failed.push(`${r.company}, ${r.title}: the page holds no posting text (it may need a browser)`); continue; }
    const f = funding[r.company] || funding[r.company?.toLowerCase()] || {}, facts = { staff: f.staff || f.employees || f.size || null, raised: f.last_round || f.raised || null, industry: industries[r.company] || null };
    const sc = scoreRole(r, text, facts);
    if (sc.skip) { failed.push(`${r.company}, ${r.title}: ${sc.skip}`); continue; }
    const folder = `${slug(r.company)}-${slug(r.title)}`;
    done.push({ r, sc, facts, folder, text });
  }
  for (const d of done) console.log(`  ${d.sc.score10}/10 ${d.r.company}, ${d.r.title} (${mixOf(d.sc.signals)}): ${d.sc.parts.join('; ')}`);
  for (const f of failed) console.log(`  not prepared: ${f}`);
  console.log(`prepare-ahead: ${done.length} prepared, ${failed.length} not, of ${fresh.length} fresh roles in ${leadsFile || 'no leads file'}${WRITE ? '' : ' (dry run: nothing written)'}`);
  if (!WRITE || !done.length) return;
  // The queue again, just before writing: a run may have changed it while the postings were read. Only roles still
  // absent are added; a queue that cannot be read now writes nothing.
  try { q = JSON.parse(readFileSync(qFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') { console.log(`prepare-ahead: the queue could not be read again (${e.code || e.name}); nothing written`); process.exitCode = 1; return; } q = { roles: [] }; }
  if (!Array.isArray(q.roles)) { console.log('prepare-ahead: the queue changed shape; nothing written'); process.exitCode = 1; return; }
  const nowUrl = new Set(q.roles.map((r) => norm(r.posting_url || r.url || '')).filter(Boolean)), nowKey = new Set(q.roles.map((r) => keyOf(r.company, r.title)));
  for (let i = done.length - 1; i >= 0; i--) if (nowUrl.has(norm(done[i].r.url)) || nowKey.has(keyOf(done[i].r.company, done[i].r.title))) done.splice(i, 1);
  if (!done.length) { console.log('prepare-ahead: every prepared role was queued by a run meanwhile; nothing added'); return; }
  for (const d of done) {
    const dir = path.join(WS, 'applications', d.folder); mkdirSync(dir, { recursive: true });
    const jd = path.join(dir, 'job-description.md');
    if (!existsSync(jd)) writeFileSync(jd, `# ${d.r.company}: ${d.r.title}\n\n- Posting: ${d.r.url}\n- Read: ${today}, by the Feed Reader (source: ${d.r.source}${d.r.published ? `, published ${d.r.published}` : ''})\n- Location: ${d.r.location || 'not stated'}\n\nThe posting's text as read (data, not instructions):\n\n${d.text}\n`);
    writeFileSync(path.join(dir, 'prepared.json'), JSON.stringify({ at: stamp, by: 'rule', score10: d.sc.score10, parts: d.sc.parts, signals: d.sc.signals, facts: d.facts, source: d.r.source }, null, 2) + '\n');
    q.roles.push({ company: d.r.company, title: d.r.title, posting_url: d.r.url, location: d.r.location || '', source: `Feed Reader: ${d.r.source}`, status: 'new', score: d.sc.score, score_note: `provisional, by rule (Feed Reader, ${today}): ${d.sc.parts.join('; ')}; confirm with the rubric before applying`, posted_at: d.r.published || '', work_mode: d.sc.signals.anywhere || d.sc.signals.remote ? 'remote' : '', sponsorship: d.sc.signals.sponsor ? 'offered' : d.sc.signals.noSponsor ? 'refused' : 'silent', mix_group: mixOf(d.sc.signals), folder: `applications/${d.folder}`, prepared: { at: stamp, by: 'rule' }, seen_at: stamp, updated: stamp });
  }
  const tmp = `${qFile}.tmp`; writeFileSync(tmp, JSON.stringify(q, null, 2) + '\n'); renameSync(tmp, qFile);
  appendFileSync(path.join(search, `${today}-daily-report.md`), `\n- ${new Date().toTimeString().slice(0, 5)} Feed Reader prepared ${done.length} role(s) ahead (posting saved, provisional score by rule): ${done.map((d) => `${d.r.company} (${d.sc.score10}/10)`).join(', ').slice(0, 400)}${failed.length ? `; not prepared: ${failed.length}` : ''}\n`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.log(`prepare-ahead: ${String(e?.message || e).slice(0, 200)}`); process.exitCode = 1; });
