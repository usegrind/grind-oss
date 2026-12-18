import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, readdirSync, copyFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const WS = path.resolve(arg('workspace', '.'));
const DIR = path.resolve(arg('dir', path.join(WS, 'answer-board')));
const LOGOS = path.join(DIR, 'logos');
const BACKUP = path.resolve(arg('backup', path.join(DIR, 'logos-png-backup')));
const REPORT = path.resolve(arg('report', path.join(LOGOS, 'report.csv')));
const RETRY = process.argv.includes('--retry-missing');
const ONLY = new Set(String(arg('only', '')).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
const SI_VERSION = '16.37.0';   // pinned: never @latest
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const UA_WIKI = `grind-board-fetch-logos/2.0 (personal job board${process.env.GRIND_CONTACT ? `; +${process.env.GRIND_CONTACT}` : ''})`;
const MAX_HTML = 2_000_000, MAX_SVG = 400_000, MAX_SAVED = 60_000;
const SQUARE = 1.6, WIDE_MAX = 4;   // width to height: up to 1.6 reads as a mark in the square tile; past 4 it is unreadable
const read = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
// Old domain -> new site, for logos only.
const ALIASES = Object.fromEntries(Object.entries(read(path.join(path.dirname(fileURLToPath(import.meta.url)), 'logo-aliases.json'), {}).domains || {})
  .filter(([a, b]) => [a, b].every((x) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x))));
mkdirSync(LOGOS, { recursive: true });

// Domains and the names the board knows them by (the names are evidence for Simple Icons, Wikimedia and header logos).
const status = read(path.join(DIR, 'status.json'), { roles: {} });
const names = new Map();
const addName = (d, n) => { if (!d) return; if (!names.has(d)) names.set(d, new Set()); if (n && String(n).trim()) names.get(d).add(String(n).trim()); };
for (const a of status.applications || []) { addName(a.domain, a.company); if (a.source?.domain) addName(a.source.domain, a.source.label); }
for (const r of Object.values(status.roles || {})) { addName(r.domain); if (r.source?.domain) addName(r.source.domain, r.source.label); }
const roleByLink = new Map(Object.entries(status.roles || {}).map(([k, v]) => [k.toLowerCase(), v]));
for (const q of read(path.join(DIR, 'questions.json'), { questions: [] }).questions || []) for (const r of q.roles || []) { const s = roleByLink.get(String(r.url || r.link || '').toLowerCase()); if (s?.domain) addName(s.domain, r.company); }
for (const [n, v] of Object.entries(read(path.join(DIR, 'company-domains.json'), {}))) if (v?.domain && names.has(v.domain)) addName(v.domain, n);

const indexFile = path.join(LOGOS, 'index.json');
const index = read(indexFile, {});
for (const [d, f] of Object.entries(index)) if (typeof f === 'string' && f.endsWith('.png') && !names.has(d)) addName(d);   // old PNGs are replaced too
const reportRows = new Map();
if (existsSync(REPORT)) for (const line of readFileSync(REPORT, 'utf8').split('\n').slice(1)) { const d = line.split(',')[0]; if (d) reportRows.set(d, line); }

// ---- helpers
const norm = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const bare = (h) => String(h || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
const hostOf = (u) => { try { return bare(new URL(u).hostname); } catch { return ''; } };
const regDomain = (h) => { h = bare(h); return h.split('.').slice(/\.(co|com|org|net|ac|gov|edu|ltd|plc|or|ne|go)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.'); };
// Hosts that carry many unrelated sites: a shared parent never proves two sites are one company.
const SHARED = /^(github\.io|gitlab\.io|webflow\.io|vercel\.app|netlify\.app|pages\.dev|web\.app|firebaseapp\.com|herokuapp\.com|wixsite\.com|notion\.site|framer\.(website|app|ai)|carrd\.co|myshopify\.com|squarespace\.com|blogspot\.com|wordpress\.com|substack\.com|azurewebsites\.net)$/;
function sameSite(host, d) {
  host = bare(host); d = bare(d);
  if (!host) return false;
  if (host === d || host.endsWith('.' + d)) return true;
  return regDomain(host) === regDomain(d) && !SHARED.test(regDomain(d));
}
const label = (d) => norm(bare(d).split('.')[0]);
const tokensFor = (d) => [...new Set([...[...(names.get(d) || [])].map(norm), label(d), norm(regDomain(d).split('.')[0])])].filter((t) => t.length >= 3);
// Names this company: a name of 5 letters or more anywhere in the text, a shorter one only as a whole word ("Arc", "ACM").
const words = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const namesCompany = (s, d) => { const w = words(s), all = norm(s); return tokensFor(d).some((t) => (t.length >= 5 ? all.includes(t) : w.includes(t))); };
const fileOf = (u) => { try { return decodeURIComponent(new URL(u).pathname.split('/').pop() || ''); } catch { return ''; } };
// Interface glyphs (menus, arrows, language globes, feature icons) are never a company's logo.
// Badges of other platforms that careers headers often carry next to (or instead of) the company's own logo.
const THIRD_PARTY = /glassdoor|trustpilot|capterra|\bg2\b|indeed|great ?place ?to ?work|builtin|google|linkedin|facebook|instagram|youtube|tiktok|twitter|app ?store|play ?store/gi;
const otherBrand = (s, d) => [...String(s).matchAll(THIRD_PARTY)].some((m) => !tokensFor(d).includes(norm(m[0])));   // a company's own name never counts
const ICONISH = /(^|[\W_])(icons?|ic|chevron|arrow|caret|menu|search|close|globe|language|hamburger|burger|toggle|flag|social|badge|award)([\W_]|$)/i;
const safeUrl = (u, base) => { try { const x = new URL(u, base); return x.protocol === 'https:' && !/^(localhost|0\.|10\.|127\.|169\.254\.|192\.168\.|\[)/i.test(x.hostname) && !/^\d+(\.\d+){3}$/.test(x.hostname) ? x.href : ''; } catch { return ''; } };
const decode = (s) => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&#x2F;/gi, '/').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const attrs = (tag) => { const o = {}; for (const m of tag.replace(/^<\s*[\w:-]+/, '').matchAll(/([^\s=/>"']+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) o[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? ''); return o; };

async function get(url, opts = {}) { try { return await get1(url, opts); } catch { await new Promise((r) => setTimeout(r, 1500)); return get1(url, opts); } }
async function get1(url, { ua = UA, limit = MAX_HTML, accept = '*/*' } = {}) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': ua, Accept: accept, 'Accept-Language': 'en' } });
  const chunks = []; let size = 0;
  if (res.body) { const reader = res.body.getReader(); for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel().catch(() => {}); break; } chunks.push(value); } }
  return { ok: res.ok, status: res.status, url: res.url || url, type: res.headers.get('content-type') || '', body: Buffer.concat(chunks), over: size > limit };
}

// ---- SVG cleaning and checks
function lum(c) {
  c = c.trim().toLowerCase();
  if (c === 'white') return 1; if (c === 'black') return 0;
  let r, g, b, m;
  if ((m = c.match(/^#([0-9a-f]{3,8})$/))) { let h = m[1]; if (h.length <= 4) h = [...h].map((x) => x + x).join(''); [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
  else if ((m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/))) [r, g, b] = m.slice(1, 4).map(Number);
  else return null;
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
// Removes @media (prefers-color-scheme: dark) blocks and unwraps light ones: on the board the logo always sits on a white plate.
function lightOnly(css) {
  let out = '', i = 0; const re = /@media[^{]*prefers-color-scheme\s*:\s*(dark|light)[^{]*\{/gi; let m;
  while ((m = re.exec(css))) {
    let depth = 1, j = re.lastIndex; while (j < css.length && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    out += css.slice(i, m.index) + (m[1].toLowerCase() === 'light' ? css.slice(re.lastIndex, j - 1) : ''); i = j; re.lastIndex = j;
  }
  return out + css.slice(i);
}
function clean(raw, { fill = '', pad = 0, solid = '' } = {}) {
  let s = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
  if (s.length > MAX_SVG) return { error: `too large (${Math.round(s.length / 1024)} KB)` };
  if (/<!ENTITY/i.test(s)) return { error: 'entity declarations' };
  s = s.replace(/^\uFEFF/, '').replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>[]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<metadata\b[\s\S]*?<\/metadata>/gi, '').replace(/<(title|desc)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(sodipodi|inkscape):([\w-]+)\b[^>]*?\/>/gi, '').replace(/<(sodipodi|inkscape):([\w-]+)\b[\s\S]*?<\/\1:\2>/gi, '')
    .replace(/\s(sodipodi|inkscape):[\w-]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_, a, css) => `<style${a}>${lightOnly(css)}</style>`)
    .replace(/>\s*\n\s*</g, '><').trim();
  for (const m of [...s.matchAll(/\sxmlns:([\w-]+)\s*=\s*("[^"]*"|'[^']*')/g)]) if (!new RegExp(`[<\\s]${m[1]}:`).test(s.replace(m[0], ''))) s = s.replace(m[0], '');
  if (!/^<svg\b[^>]*>[\s\S]*<\/svg>$/i.test(s)) return { error: 'not an SVG document' };
  const BAD = [[/<script\b/i, 'script'], [/\son[a-z]+\s*=/i, 'event handler attribute'], [/<foreignObject\b/i, 'foreignObject'],
    [/<(image|img|iframe|embed|object|video|audio|canvas|html|body|link|meta|base)\b/i, 'embedded raster or document'],
    [/data:image\/(png|jpe?g|webp|gif|avif|bmp)/i, 'embedded raster'], [/data:/i, 'data: reference'], [/javascript:/i, 'javascript: URL'],
    [/@import\b/i, 'CSS import'], [/\bhref\s*=\s*(?!["']#)/i, 'external href'], [/url\(\s*(?!["']?#)/i, 'external url()'],
    [/attributeName\s*=\s*["'](?:xlink:)?href/i, 'animated href']];
  for (const [re, why] of BAD) if (re.test(s)) return { error: `refused: ${why}` };
  if (!/<(path|rect|circle|ellipse|polygon|polyline|line|text|use)\b/i.test(s)) return { error: 'nothing drawn' };
  for (const m of s.matchAll(/\bhref\s*=\s*["']#([^"']+)["']/g)) if (!new RegExp(`\\sid\\s*=\\s*["']${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(s)) return { error: 'uses a symbol from the page' };
  if (/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(s.replace(/<style\b[\s\S]*?<\/style>/gi, ''))) return { error: 'not XML (HTML entity)' };
  // Light XML check: every attribute quoted and unique, every tag closed, so the browser can draw it as an image.
  const stack = [];
  for (const m of s.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)(\s*[^>]*?)(\/?)>/g)) {
    if (m[4].trim()) return { error: 'not XML (unquoted or empty attribute)' };
    const seen = new Set(); for (const a of m[3].matchAll(/([^\s=]+)\s*=/g)) { if (seen.has(a[1])) return { error: 'not XML (duplicate attribute)' }; seen.add(a[1]); }
    if (m[1]) { if (stack.pop() !== m[2]) return { error: 'not XML (unbalanced tags)' }; } else if (!m[5]) stack.push(m[2]);
  }
  if (stack.length) return { error: 'not XML (unclosed tags)' };
  let root = s.match(/^<svg\b[^>]*>/i)[0]; const ra = attrs(root);
  let vb = (ra.viewbox || '').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) {
    const w = parseFloat(ra.width), h = parseFloat(ra.height);
    if (!(w > 0 && h > 0) || /%/.test(ra.width + ra.height)) return { error: 'no viewBox or size' };
    vb = [0, 0, w, h]; root = root.replace(/^<svg\b/i, `<svg viewBox="0 0 ${w} ${h}"`);
  }
  const vb0 = [...vb];   // the drawing's own canvas, before any margin
  if (pad) { const [x, y, w, h] = vb, px = w * pad, py = h * pad; vb = [x - px, y - py, w + 2 * px, h + 2 * py].map((n) => +n.toFixed(3)); root = root.replace(/\sviewBox\s*=\s*("[^"]*"|'[^']*')/i, ` viewBox="${vb.join(' ')}"`); }
  if (!/\sxmlns\s*=/.test(root)) root = root.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (/\sxlink:/.test(s) && !/\sxmlns:xlink\s*=/.test(root)) root = root.replace(/^<svg\b/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  if (fill && !/\sfill\s*=/.test(root)) root = root.replace(/^<svg\b/i, `<svg fill="${fill}"`);
  // A Safari mask-icon is a silhouette the site asks to be shown in one colour (its color=""), whatever fills it carries.
  if (solid) root += `<style>${['path', 'rect', 'circle', 'ellipse', 'polygon'].map((e) => `${e}:not(mask *)`).join(',')}{fill:${solid}}</style>`;   // a mask's own white stays white
  s = root + s.slice(s.match(/^<svg\b[^>]*>/i)[0].length);
  // A mark drawn only in white or near-white was made for a dark background and vanishes on the board's white plate.
  // Paints that show: clip paths and masks are geometry, their white means "keep", not a colour.
  const visible = s.replace(/<(clipPath|mask)\b[\s\S]*?<\/\1>/gi, '');
  const colours = [...visible.matchAll(/(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|white|black)/gi)].map((m) => m[1]);
  const paints = colours.map(lum).filter((v) => v != null);
  if (paints.length && paints.every((v) => v > 0.85) && !/currentColor/i.test(s)) return { error: 'white mark, made for a dark background' };
  // fill="none" on the root with no colour of its own anywhere: the page's CSS drew it, and on its own it is invisible
  if (/^<svg\b[^>]*\sfill\s*=\s*["']none["']/i.test(s) && !/<style\b/i.test(s) && !/\s(fill|stroke)\s*=\s*["'](?!none)[^"']+["']/i.test(s.replace(/^<svg\b[^>]*>/i, '')) && !/(fill|stroke)\s*:/i.test(s)) return { error: 'drawn by the page\'s CSS, invisible on its own' };
  if (s.length > MAX_SAVED) return { error: `too large after cleaning (${Math.round(s.length / 1024)} KB)` };
  const ratio = vb[2] / vb[3];
  return { svg: s + '\n', aspect: Math.max(ratio, 1 / ratio), size: Math.max(vb[2], vb[3]),
    lightShare: paints.length ? paints.filter((v) => v > 0.85).length / paints.length : 0, colour: colours.some(chroma), backed: backed(visible, vb0) };
}
function readable(c) { const v = lum(c); return v != null && v <= 0.65; }
// A colour with a hue (not black, white or grey).
function chroma(c) {
  let m, r, g, b; c = c.trim().toLowerCase();
  if ((m = c.match(/^#([0-9a-f]{3,8})$/))) { let h = m[1]; if (h.length <= 4) h = [...h].map((x) => x + x).join(''); [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
  else if ((m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/))) [r, g, b] = m.slice(1, 4).map(Number);
  else return false;
  return Math.max(r, g, b) - Math.min(r, g, b) > 40;
}
// The outline's bounding box from its path data (end and control points; arcs by their end points).
function pathBox(d) {
  const t = String(d).match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  const P = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 }, xs = [], ys = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0;
  while (i < t.length) {
    if (/^[a-z]$/i.test(t[i])) cmd = t[i++];
    const C = cmd.toUpperCase(), rel = cmd !== C;
    if (C === 'Z') { x = sx; y = sy; if (i < t.length && !/^[a-z]$/i.test(t[i])) return null; continue; }
    if (!P[C] || i + P[C] > t.length) return null;
    const v = t.slice(i, i + P[C]).map(Number); i += P[C];
    if (v.some((n) => !Number.isFinite(n))) return null;
    const pt = (px, py) => { xs.push(px); ys.push(py); };
    if (C === 'H') x = rel ? x + v[0] : v[0];
    else if (C === 'V') y = rel ? y + v[0] : v[0];
    else if (C === 'A') { x = rel ? x + v[5] : v[5]; y = rel ? y + v[6] : v[6]; }
    else { for (let k = 0; k < v.length - 2; k += 2) pt(rel ? x + v[k] : v[k], rel ? y + v[k + 1] : v[k + 1]); x = rel ? x + v[v.length - 2] : v[v.length - 2]; y = rel ? y + v[v.length - 1] : v[v.length - 1]; }
    pt(x, y);
    if (C === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; }
  }
  return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null;
}
// A box through an element's own transform (matrix, translate, scale, rotate); null when the transform can't be read.
function transformBox(box, t) {
  let M = [1, 0, 0, 1, 0, 0];
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  for (const m of String(t).matchAll(/(matrix|translate|scale|rotate)\s*\(([^)]*)\)/gi)) {
    const v = m[2].trim().split(/[\s,]+/).map(Number); if (v.some((x) => !Number.isFinite(x))) return null;
    const f = m[1].toLowerCase(), r = ((v[0] || 0) * Math.PI) / 180;
    const T = f === 'matrix' ? (v.length === 6 ? v : null) : f === 'translate' ? [1, 0, 0, 1, v[0], v[1] || 0] : f === 'scale' ? [v[0], 0, 0, v[1] ?? v[0], 0, 0]
      : v.length === 3 ? mul(mul([1, 0, 0, 1, v[1], v[2]], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -v[1], -v[2]]) : [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
    if (!T) return null; M = mul(M, T);
  }
  const pts = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]]);
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}
// True when every white part sits on a darker shape drawn before it (the letters "in" inside a black pill, another mark's
// white glyph on its purple square), so the mark reads on the white plate. White drawn straight onto the page (a wordmark
// for a dark header) is not backed. Only untransformed shapes with their own fill count; anything the check can't place
// (a white stroke, white set on a group, a transformed group) means not backed. Fills may come from the attribute, the
// style attribute, a simple class rule (.st1{fill:#fff}) or a gradient (judged by its lightest stop).
function backed(svg, vb) {
  if (/<g\b[^>]*\stransform\s*=/i.test(svg)) return false;
  const rules = {}; for (const st of svg.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) for (const r of st[1].matchAll(/\.([\w-]+)\s*\{[^}]*?\bfill\s*:\s*([^;}]+)/g)) rules[r[1]] = r[2].trim();
  const grads = {}; for (const g of svg.matchAll(/<(linearGradient|radialGradient)\b[^>]*\sid\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/\1>/gi)) grads[g[2]] = [...g[3].matchAll(/stop-color\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|white|black)/gi)].map((m) => lum(m[1])).filter((v) => v != null);
  const lumOf = (c) => { const u = String(c || '').match(/url\(\s*["']?#([^"')]+)/); if (u) return grads[u[1]]?.length ? Math.max(...grads[u[1]]) : null; return lum(String(c || '')); };
  const light = (c) => { const v = lumOf(c); return v != null && v > 0.85; };
  const lightPaints = [...svg.matchAll(/(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|white)/gi)].filter((m) => light(m[1])).length;
  const shapes = [];
  for (const m of svg.matchAll(/<(path|rect|circle|ellipse|polygon)\b[^>]*>/gi)) {
    const a = attrs(m[0]), n = (k) => parseFloat(a[k] || '0');
    const fill = a.fill || ((a.style || '').match(/fill\s*:\s*([^;]+)/) || [])[1] || (a.class || '').split(/\s+/).map((c) => rules[c]).filter(Boolean).pop() || '';
    let box = null;
    if (m[1] === 'path') box = pathBox(a.d || '');
    else if (m[1] === 'rect') box = [n('x'), n('y'), n('x') + n('width'), n('y') + n('height')];
    else if (m[1] === 'circle') box = [n('cx') - n('r'), n('cy') - n('r'), n('cx') + n('r'), n('cy') + n('r')];
    else if (m[1] === 'ellipse') box = [n('cx') - n('rx'), n('cy') - n('ry'), n('cx') + n('rx'), n('cy') + n('ry')];
    else { const v = (a.points || '').trim().split(/[\s,]+/).map(Number); if (v.length >= 4 && v.every(Number.isFinite)) { const xs = v.filter((_, i) => !(i % 2)), ys = v.filter((_, i) => i % 2); box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; } }
    if (box && a.transform) box = transformBox(box, a.transform);
    shapes.push({ fill, box, light: light(fill), dark: lumOf(fill) != null && !light(fill) });
  }
  const whites = shapes.filter((x) => x.light);
  const lightRules = Object.values(rules).filter(light).length;   // a white class rule is one paint shared by its shapes
  if (!whites.length || whites.length < lightPaints - lightRules) return false;
  const tol = Math.max(vb[2], vb[3]) * 0.01;
  return whites.every((w) => w.box && shapes.slice(0, shapes.indexOf(w)).some((b) => b.dark && b.box
    && b.box[0] - tol <= w.box[0] && b.box[1] - tol <= w.box[1] && b.box[2] + tol >= w.box[2] && b.box[3] + tol >= w.box[3]));
}

// ---- sources
function siteCandidates(html, base, d) {
  const out = [], toks = tokensFor(d);
  const named = (s) => /logo/i.test(s) || toks.some((t) => norm(s).includes(t));
  const baseTag = html.match(/<base\b[^>]*>/i); if (baseTag) base = safeUrl(attrs(baseTag[0]).href || '', base) || base;
  const head = html.slice(0, Math.max(html.search(/<body\b/i), 0) || 200000);
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]), rel = (a.rel || '').toLowerCase().split(/\s+/), u = a.href && safeUrl(a.href, base);
    if (!u) continue;
    if (rel.includes('icon') && (/svg/i.test(a.type || '') || /\.svg([?#]|$)/i.test(a.href))) out.push({ source: 'site-favicon', url: u });
    else if (rel.includes('mask-icon')) out.push({ source: 'site-mask-icon', url: u, solid: /^#[0-9a-f]{3,8}$/i.test(a.color || '') && readable(a.color) ? a.color : '' });
  }
  const bodyStart = Math.max(html.search(/<body\b/i), 0), body = html.slice(bodyStart);
  const region = (body.match(/<header\b[\s\S]*?<\/header>/i) || body.match(/<nav\b[\s\S]*?<\/nav>/i) || [body.slice(0, 80000)])[0];
  const inlineAt = (src, i) => { const re = /<(\/?)svg\b[^>]*>/gi; re.lastIndex = i; let depth = 0, m; while ((m = re.exec(src))) { if (m[1]) { if (--depth === 0) return src.slice(i, re.lastIndex); } else if (!m[0].endsWith('/>')) depth++; } return ''; };
  // Every .svg <img> and inline <svg> in a chunk, in page order, with the text that names it.
  const elements = (chunk) => {
    const found = [];
    for (const m of chunk.matchAll(/<img\b[^>]*>/gi)) { const a = attrs(m[0]), u = /\.svg([?#]|$)/i.test(a.src || '') && safeUrl(a.src, base);
      if (u) found.push({ at: m.index, url: u, ctx: chunk.slice(Math.max(0, m.index - 300), m.index + m[0].length), text: `${a.alt || ''} ${a.class || ''} ${a.id || ''} ${fileOf(u)}`, path: (() => { try { return new URL(u).pathname; } catch { return ''; } })() }); }
    for (const m of chunk.matchAll(/<svg\b[^>]*>/gi)) { const a = attrs(m[0]), svg = inlineAt(chunk, m.index); if (!svg) continue;
      const parent = (chunk.slice(Math.max(0, m.index - 300), m.index).match(/class\s*=\s*["']([^"']*)["'][^<]*$/i) || [])[1] || '';
      found.push({ at: m.index, inline: svg, ctx: chunk.slice(Math.max(0, m.index - 300), m.index + 400), text: `${a.class || ''} ${a.id || ''} ${a['aria-label'] || ''} ${(svg.match(/<title\b[^>]*>([^<]*)<\/title>/i) || [])[1] || ''} ${parent}`, path: '' }); }
    return found.sort((x, y) => x.at - y.at).filter((e) => !otherBrand(`${e.text} ${e.ctx}`, d) && (/logo/i.test(e.text) || !(ICONISH.test(e.text) || ICONISH.test(e.path))));
  };
  // A: the first image inside the header's home link. B: the first element in the header named as the logo, or one
  // that says logo and names this company. C: a .svg anywhere whose alt or file name says logo and names this company.
  // Only the first of these that passes the checks is used (see take()), so a customer logo further down never wins.
  const home = new RegExp(`<a\\b[^>]*href\\s*=\\s*["'](?:/|\\./|/[a-z]{2}(?:-[a-z]{2})?/?|https?://(?:www\\.)?${bare(d).replace(/\./g, '\\.')}/?)["'][^>]*>([\\s\\S]*?)</a>`, 'gi');
  for (const hm of region.matchAll(home)) { const first = elements(hm[1])[0]; if (first) { out.push({ source: 'site-header', how: 'home link', ...first }); break; } }
  const inHeader = elements(region).filter((e) => /logo/i.test(e.text));
  if (inHeader[0]) out.push({ source: 'site-header', how: 'first element named logo in the header', ...inHeader[0] });
  for (const e of inHeader.slice(1)) if (namesCompany(e.text, d)) out.push({ source: 'site-header', how: 'header element named for the company', ...e });
  for (const m of body.slice(0, 400000).matchAll(/<img\b[^>]*>/gi)) {
    const a = attrs(m[0]), u = /\.svg([?#]|$)/i.test(a.src || '') && safeUrl(a.src, base), text = `${a.alt || ''} ${u ? fileOf(u) : ''}`;
    if (u && /logo/i.test(text) && namesCompany(text, d)) out.push({ source: 'site-header', how: 'image named as this company\'s logo', url: u });
  }
  const seen = new Set();
  return out.filter((c) => { const k = c.url || c.inline; if (seen.has(k)) return false; seen.add(k); return true; });
}

let SI = null;   // one download per run, shared by the workers; a failed download is tried again, never cached as empty
const simpleIconsData = () => (SI ||= get(`https://cdn.jsdelivr.net/npm/simple-icons@${SI_VERSION}/data/simple-icons.json`, { limit: 5_000_000 })
  .then((r) => { if (!r.ok || r.over) throw new Error(`HTTP ${r.status}`); return JSON.parse(r.body.toString('utf8')); })
  .catch((e) => { SI = null; throw e; }));
async function simpleIcon(d) {
  const wanted = new Set([...(names.get(d) || [])].map(norm).concat(label(d)).filter(Boolean));
  for (const ic of await simpleIconsData()) {
    if (![ic.source, ic.guidelines, ic.license?.url].some((u) => u && sameSite(hostOf(u), d))) continue;
    if (![ic.title, ...(ic.aliases?.aka || [])].some((t) => wanted.has(norm(t)))) continue;
    const hex = /^[0-9a-f]{6}$/i.test(ic.hex || '') && readable(`#${ic.hex}`) ? `#${ic.hex}` : '';   // the brand's own colour; too pale for white stays black
    return { source: 'simple-icons', url: `https://cdn.jsdelivr.net/npm/simple-icons@${SI_VERSION}/icons/${ic.slug}.svg`, fill: hex, pad: 0.14, detail: ic.title };
  }
  return null;
}
async function wikimedia(d) {
  const toks = tokensFor(d), queries = [...new Set([...(names.get(d) || []), bare(d).split('.')[0]])].slice(0, 2);
  const getJson = async (u) => { const r = await get(u, { ua: UA_WIKI, limit: 3_000_000, accept: 'application/json' }); return r.ok ? JSON.parse(r.body.toString('utf8')) : {}; };
  for (const q of queries) {
    const s = await getJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=7&search=${encodeURIComponent(q)}`);
    const ids = (s.search || []).map((x) => x.id).filter((x) => /^Q\d+$/.test(x)); if (!ids.length) continue;
    const e = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('|')}`);
    for (const id of ids) {
      const c = e.entities?.[id]?.claims || {}, val = (p) => (c[p] || []).filter((x) => x.rank !== 'deprecated').sort((a, b) => (b.rank === 'preferred') - (a.rank === 'preferred')).map((x) => x.mainsnak?.datavalue?.value).filter((v) => typeof v === 'string');
      if (!val('P856').some((u) => sameSite(hostOf(u), d))) continue;   // the item's official website must be this domain
      for (const f of [...val('P2910'), ...val('P8972'), ...val('P154')]) {   // icon, small logo, then logo image
        if (/\.svg$/i.test(f) && namesCompany(f.replace(/\.svg$/i, ''), d)) return { source: 'wikimedia', url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f.replace(/ /g, '_'))}`, detail: `${id} ${f}`, ua: UA_WIKI };
      }
    }
  }
  return null;
}

async function find(d) {
  const notes = [], ok = []; let missed = false;
  let headerTried = false;
  const take = async (c) => {
    if (c.source === 'site-header') { if (headerTried) return false; }
    let raw = c.inline || '';
    if (!raw) {
      try { const r = await get(c.url, { ua: c.ua || UA, limit: MAX_SVG + 1, accept: 'image/svg+xml,*/*' });
        if (!r.ok) { notes.push(`${c.source}: HTTP ${r.status}`); return false; }
        if (r.over) { notes.push(`${c.source}: too large`); return false; }
        const head = r.body.subarray(0, 600).toString('utf8').replace(/^\uFEFF/, '').trimStart();
        if (!/svg/i.test(r.type) && !/^(<\?xml|<svg|<!--)/i.test(head)) { notes.push(`${c.source}: not SVG (${r.type.split(';')[0] || 'no type'})`); return false; }
        raw = r.body;
      } catch (e) { missed = true; notes.push(`${c.source}: ${e.name === 'TimeoutError' ? 'timed out' : 'unreachable'}`); return false; }
    }
    let x = clean(raw, { fill: c.fill, pad: c.pad, solid: c.solid });
    if (x.error) { notes.push(`${c.source}: ${x.error}`); return false; }
    // A wordmark runs edge to edge; a margin keeps its first and last letters clear of the tile's rounded corners.
    if (x.aspect > SQUARE && !c.pad) x = clean(raw, { fill: c.fill, pad: 0.08, solid: c.solid });
    // A small outline glyph (arrows, globes, chevrons) is an interface icon, not a logo.
    if (c.source === 'site-header' && x.size <= 32 && /stroke\s*[:=]\s*["']?(?!none)[#a-z]/i.test(x.svg) && !/fill\s*[:=]\s*["']?#/i.test(x.svg)) { notes.push(`${c.source}: an outline interface icon`); return false; }
    // A wordmark with much of it drawn in white was made for a dark header: on the white plate only part of it shows.
    if (c.source === 'site-header' && x.aspect > SQUARE && x.lightShare >= 0.3 && !x.backed) { notes.push(`${c.source}: partly white, made for a dark header`); return false; }
    if (c.source === 'site-header') headerTried = true;
    ok.push({ ...c, svg: x.svg, aspect: x.aspect, colour: x.colour, detail: c.detail || (c.url ? `${c.how ? c.how + ': ' : ''}${c.url}` : `${c.how || 'header'}: inline <svg>`) });
    return x.aspect <= SQUARE && x.colour;   // a one-colour mark is kept, but a coloured one is looked for first
  };
  // 1 and 2: the company's own site, only while it stays on the company's domain
  let site = null, answered = false;
  for (const u of [`https://${d}/`, `https://www.${bare(d)}/`]) {
    try { const r = await get(u, { accept: 'text/html,application/xhtml+xml' }); answered = true;
      if (!sameSite(hostOf(r.url), d)) { notes.push(`site: redirects to ${hostOf(r.url)}, another domain`); site = null; break; }
      if (r.ok && /html/i.test(r.type)) { site = r; break; }
      notes.push(`site: HTTP ${r.status}`);
    } catch (e) { notes.push(`site: ${e.name === 'TimeoutError' ? 'timed out' : 'unreachable'}`); }
  }
  if (!answered) missed = true;
  if (site) {
    const cands = siteCandidates(site.body.toString('utf8'), site.url, d);
    if (!cands.length) notes.push('site: no SVG favicon or header logo');
    for (const c of cands) if (await take(c)) return pick(ok, notes, missed);
  }
  // 3: Simple Icons
  try { const c = await simpleIcon(d); if (c && await take(c)) return pick(ok, notes, missed); if (!c) notes.push('simple-icons: no icon for this domain and name'); } catch { missed = true; notes.push('simple-icons: unreachable'); }
  // 4: Wikimedia Commons via Wikidata
  try { const c = await wikimedia(d); if (c && await take(c)) return pick(ok, notes, missed); if (!c) notes.push('wikimedia: no logo file for this domain and name'); } catch { missed = true; notes.push('wikimedia: unreachable'); }
  return pick(ok, notes, missed);
}
function pick(ok, notes, missed) {
  const best = ok.find((c) => c.aspect <= SQUARE && c.colour) || ok.find((c) => c.aspect <= SQUARE)
    || ok.find((c) => c.aspect <= WIDE_MAX && c.colour) || ok.find((c) => c.aspect <= WIDE_MAX);
  if (!best && ok.length) notes.push(`wordmark wider than ${WIDE_MAX}:1, refused`);
  return { best, notes, missed };
}

// ---- run
const todo = ONLY.size ? [...names.keys()].filter((d) => ONLY.has(d)) : [...names.keys()].filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d) && (
  !(d in index) || (typeof index[d] === 'string' && (index[d].endsWith('.png') || !existsSync(path.join(LOGOS, index[d])))) ||
  (index[d] === null && (RETRY || !reportRows.has(d)))));
let saved = 0, none = 0, failed = 0, kept = 0;
const csv = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
const today = new Date().toISOString().slice(0, 10);
const queue = [...todo];
async function worker() {
  for (let d = queue.shift(); d; d = queue.shift()) {
    const company = [...(names.get(d) || [])][0] || '';
    const site = ALIASES[d] || d;   // a company that moved: look on its new site, file the logo under the old domain
    if (site !== d) names.set(site, new Set([...(names.get(d) || []), ...(names.get(site) || [])]));
    const { best, notes, missed } = await find(site);
    if (site !== d) { notes.unshift(`via ${site}`); if (best) best.detail = `via ${site}: ${best.detail}`; }
    if (best) {
      const f = path.join(LOGOS, `${d}.svg`); writeFileSync(`${f}.tmp`, best.svg); renameSync(`${f}.tmp`, f); index[d] = `${d}.svg`; saved++;
      reportRows.set(d, [d, company, best.source, 'saved', best.detail, Buffer.byteLength(best.svg), today].map(csv).join(','));
    } else if (typeof index[d] === 'string' && index[d].endsWith('.svg') && existsSync(path.join(LOGOS, index[d]))) {
      kept++;
    } else if (!missed) {
      index[d] = null; none++;
      reportRows.set(d, [d, company, 'none', 'industry glyph', notes.join('; ').slice(0, 400), 0, today].map(csv).join(','));
    } else {
      delete index[d]; failed++;
      reportRows.set(d, [d, company, 'none', 'not reached, retry next run', notes.join('; ').slice(0, 400), 0, today].map(csv).join(','));
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
for (const [d, f] of Object.entries(index)) if (typeof f === 'string' && !f.endsWith('.svg')) delete index[d];   // never point the board at a raster
// Old PNG logos move to the backup folder; nothing is deleted.
let moved = 0;
for (const f of readdirSync(LOGOS).filter((x) => /\.png$/i.test(x))) {
  mkdirSync(BACKUP, { recursive: true });
  const to = existsSync(path.join(BACKUP, f)) ? path.join(BACKUP, `${f.slice(0, -4)}.${Date.now()}.png`) : path.join(BACKUP, f);
  try { renameSync(path.join(LOGOS, f), to); } catch { copyFileSync(path.join(LOGOS, f), to); unlinkSync(path.join(LOGOS, f)); }
  moved++;
}
writeFileSync(indexFile, JSON.stringify(index, null, 2) + '\n');
writeFileSync(REPORT, ['domain,company,source,result,detail,bytes,checked', ...[...reportRows.keys()].sort().map((d) => reportRows.get(d))].join('\n') + '\n');
console.log(`Logos: ${saved} new SVG, ${kept} kept as they were, ${none} with no clean SVG (industry glyph), ${failed} not reached, ${Object.values(index).filter(Boolean).length} on file (${LOGOS}).${moved ? ` ${moved} old PNGs moved to ${BACKUP}.` : ''}`);
if (!existsSync(indexFile)) process.exit(1);
