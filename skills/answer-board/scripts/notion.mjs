import { createHash } from 'node:crypto';
import { keyStore } from './keys.mjs';

const API = () => process.env.GRIND_NOTION_API || 'https://api.notion.com', VERSION = '2025-09-03';

// The token: in the computer's own password store only (keys.mjs), never sent to the page, cut out of any error text.
export const tokenOk = (t) => typeof t === 'string' && /^(ntn_|secret_)[A-Za-z0-9]{20,200}$/.test(t);
export const { read: tokenRead, write: tokenWrite, drop: tokenDrop } = keyStore(process.env.GRIND_NOTION_SERVICE || 'Grind Source Notion token', 'grind', tokenOk);
const noToken = (s) => String(s || '').replace(/(ntn_|secret_)[A-Za-z0-9]{6,}/g, '$1…').slice(0, 240);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;
/** One API call, about three a second at most (Notion's limit), waiting out a 429 up to three times. */
export async function call(token, method, path, body) {
  for (let tries = 0; ; tries++) {
    const wait = lastCall + 350 - Date.now(); if (wait > 0) await sleep(wait); lastCall = Date.now();
    let r; try { r = await fetch(API() + path, { method, headers: { Authorization: `Bearer ${token}`, 'Notion-Version': VERSION, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) }); }
    catch (err) { return { ok: false, status: 0, error: noToken(`Notion did not answer: ${err.message}`) }; }
    if (r.status === 429 && tries < 3) { await sleep(Math.min(30, Number(r.headers.get('retry-after')) || 2) * 1000); continue; }
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, status: r.status, json: j } : { ok: false, status: r.status, error: noToken(j.message || `Notion said ${r.status}`) };
  }
}

const titleOf = (p) => (Object.values(p?.properties || {}).find((x) => x?.type === 'title')?.title || []).map((t) => t.plain_text || '').join('') || 'Untitled';
/** The pages shared with the integration that sit at the top of a workspace or under another page: [{ id, title }]. */
export async function sharedPages(token) {
  let results = [], cursor;
  for (let n = 0; n < 4; n++) {   // up to 400 pages shared with it
    const r = await call(token, 'POST', '/v1/search', { filter: { property: 'object', value: 'page' }, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    if (!r.ok) return r;
    results = results.concat(r.json.results || []); if (!r.json.has_more || !r.json.next_cursor) break; cursor = r.json.next_cursor;
  }
  const pages = results.filter((p) => p.object === 'page' && !p.in_trash && !p.archived && ['workspace', 'page_id'].includes(p.parent?.type)).map((p) => ({ id: p.id, title: titleOf(p).slice(0, 120) }));
  return { ok: true, status: 200, pages };
}

/** RFC 4180 CSV to rows of objects by header. Pure. */
export function csvRows(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...rest] = rows; if (!head) return [];
  return rest.filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || '').trim()])));
}

const text = (s, n = 1900) => [{ type: 'text', text: { content: String(s || '').slice(0, n) } }];
const isoDay = (s) => (/^\d{4}-\d\d-\d\d/.test(String(s || '')) ? String(s).slice(0, 10) : null);
// "rejected (auto, no reason)" and "Rejected" are one option in Notion: the words before any note, first letter capital.
const statusOf = (s) => { const t = String(s || '').split(/[(:;,]| - /)[0].replace(/\s+/g, ' ').trim().slice(0, 60); return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : ''; };
/** The Applications row for one tracker line: only the plain columns. Null when it was never sent. Pure. */
export function appRow(t) {
  const applied = isoDay(t['Date applied']); if (!applied || !t.Company) return null;
  const link = /^https?:\/\/\S{3,1900}$/.test(t['Link to posting'] || '') ? t['Link to posting'] : null, score = Number(t.Score);
  return { key: `${t.Company}|${t['Role title']}|${t['Link to posting'] || applied}`, properties: {
    Company: { title: text(t.Company, 200) }, Role: { rich_text: text(t['Role title'], 300) }, Status: { select: statusOf(t.Status) ? { name: statusOf(t.Status) } : null },
    Applied: { date: { start: applied } }, 'Last update': { date: isoDay(t['Last update']) ? { start: isoDay(t['Last update']) } : null },
    Score: { number: Number.isFinite(score) && t.Score !== '' ? score : null }, Location: { rich_text: text(t['Location and remote policy'], 300) }, Posting: { url: link } } };
}
export const APP_SCHEMA = { Company: { title: {} }, Role: { rich_text: {} }, Status: { select: {} }, Applied: { date: {} }, 'Last update': { date: {} }, Score: { number: {} }, Location: { rich_text: {} }, Posting: { url: {} } };

/** A daily report's Markdown as Notion blocks: headings, bullets and paragraphs, **bold** kept, the first title dropped. Pure. */
export function mdBlocks(md) {
  const rich = (s) => String(s).split(/(\*\*[^*]+\*\*)/).filter(Boolean).flatMap((p) => /^\*\*[^*]+\*\*$/.test(p) ? chunks(p.slice(2, -2)).map((c) => ({ type: 'text', text: { content: c }, annotations: { bold: true } })) : chunks(p).map((c) => ({ type: 'text', text: { content: c } }))).slice(0, 100);
  const out = []; let first = true;
  for (const line of String(md || '').split('\n')) {
    const l = line.trimEnd(); if (!l.trim()) continue;
    if (/^# /.test(l) && first) { first = false; continue; }
    first = false;
    if (/^#{2,3} /.test(l)) out.push({ object: 'block', type: 'heading_2', heading_2: { rich_text: rich(l.replace(/^#+ /, '')) } });
    else if (/^\s*[-*] /.test(l)) out.push({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: rich(l.replace(/^\s*[-*] /, '')) } });
    else out.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: rich(l) } });
  }
  return out.length > 900 ? [...out.slice(0, 899), MORE] : out;
}
const chunks = (s, n = 1900) => { const out = []; for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n)); return out; };
const MORE = { object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: 'The rest is in Grind.' }, annotations: { italic: true } }] } };
const noteBlocks = (s) => { const b = String(s || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).flatMap((p) => chunks(p)).map((p) => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: text(p) } })); return b.length > 400 ? [...b.slice(0, 399), MORE] : b; };
// Notion takes at most 100 blocks and about 500 KB a request: batches stay under both (300 KB, for headroom).
export const batches = (blocks) => { const out = []; let cur = [], size = 0; for (const b of blocks) { const n = Buffer.byteLength(JSON.stringify(b), 'utf8'); if (cur.length && (cur.length >= 100 || size + n > 300000)) { out.push(cur); cur = []; size = 0; } cur.push(b); size += n; } if (cur.length) out.push(cur); return out; };
const hash = (x) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 16);

/**
 * Bring the chosen page up to date. `map` is what was written before (kept by the caller), `want` says which of the three
 * to keep. Returns { ok, map, done, left, error }. At most `budget` writes per sync; the rest go at the next one.
 */
export async function sync({ token, root, map: m0 = {}, want = {}, apps = [], interviews = [], reports = [], budget = 150 }) {
  const map = m0.root === root ? { rows: {}, notes: {}, reports: {}, ...m0 } : { root, rows: {}, notes: {}, reports: {} };
  let writes = 0, left = 0, done = 0;
  const spend = () => (writes < budget ? (writes++, true) : (left++, false));
  const fail = (r) => ({ ok: false, map, done, left, error: r.status === 401 ? 'Notion did not accept the token. Make a new one and save it again.' : r.status === 404 ? 'Notion cannot see the page you chose. In Notion, open it, then the ... menu, Connections, and add your Grind connection.' : r.error || `Notion did not take it (status ${r.status || 'unknown'}). Nothing was lost; try Sync now again later.` });   // never an empty message
  const page = async (parent, title, children) => call(token, 'POST', '/v1/pages', { parent, properties: { title: { title: text(title, 200) } }, ...(children ? { children: batches(children)[0] || [] } : {}) });
  const replaceContent = async (id, blocks) => {
    for (let guard = 0; guard < 20; guard++) {   // delete what is there, a hundred at a time, until none is left
      const old = await call(token, 'GET', `/v1/blocks/${id}/children?page_size=100`); if (!old.ok) return old;
      const list = old.json.results || []; if (!list.length) break;
      for (const b of list) { const d = await call(token, 'DELETE', `/v1/blocks/${b.id}`); if (!d.ok) return d; }
    }
    return appendAll(id, blocks, false);
  };
  const appendAll = async (id, blocks, fromFirst) => {   // fromFirst: the first batch already went with the page
    for (const b of batches(blocks).slice(fromFirst ? 1 : 0)) { const a = await call(token, 'PATCH', `/v1/blocks/${id}/children`, { children: b }); if (!a.ok) return a; }
    return { ok: true };
  };
  const gone = (r) => r.status === 404 || (r.status === 400 && /archived|trash/i.test(r.error || ''));

  // What Grind made before may have been deleted in Notion since. Each sync first asks whether the database and the two
  // pages are still there (one call each); one that is gone or in the trash is forgotten with everything under it and
  // made again below, whether or not anything in it changed.
  // A 404 can also mean Grind cannot see the page any more (the connection was removed, or a new token is not yet added
  // to the page). So a 404 counts as deleted only when the chosen page itself can still be read; otherwise the sync stops
  // with everything kept, and nothing is made twice when the connection comes back.
  // The chosen page is read first in every sync, and read again before anything is forgotten later in it.
  const TRASHED = 'The page you chose for Grind is in Notion\'s trash. Restore it in Notion, or choose another page in Settings, then sync again.';
  const rootOk = async () => { const r = await call(token, 'GET', `/v1/pages/${root}`); return r.ok ? (r.json.in_trash || r.json.archived ? { ok: false, status: 410, error: TRASHED } : true) : r; };
  { const first = await rootOk(); if (first !== true) return fail(first); }   // in the trash or out of reach: stop, keep everything
  const alive = async (kind, id) => {
    const r = await call(token, 'GET', `/v1/${kind}/${id}`);
    if (r.ok) { if (!(r.json.in_trash || r.json.archived)) return true; const rr = await rootOk(); return rr === true ? false : rr; }
    if (!gone(r)) return r;
    const rr = await rootOk(); return rr === true ? false : rr;
  };
  const checks = [[want.apps && map.db, 'databases', map.db, () => { delete map.db; delete map.ds; map.rows = {}; }], [want.notes && map.notesPage, 'pages', map.notesPage, () => { delete map.notesPage; map.notes = {}; }], [want.reports && map.reportPage, 'pages', map.reportPage, () => { delete map.reportPage; map.reports = {}; }]];
  for (const [on, kind, id, forget] of checks) { if (!on) continue; const a = await alive(kind, id); if (a === false) forget(); else if (a !== true) return fail(a); }
  const makeDb = async () => {
    const r = await call(token, 'POST', '/v1/databases', { parent: { type: 'page_id', page_id: root }, title: text('Applications'), initial_data_source: { properties: APP_SCHEMA } }); writes++;
    if (!r.ok) return r;
    map.db = r.json.id; map.ds = r.json.data_sources?.[0]?.id; map.rows = {};
    return map.ds ? { ok: true } : { ok: false, error: 'Notion made the database but gave no data source; try again.' };
  };
  if (want.apps) {
    if (!map.ds) { const m = await makeDb(); if (!m.ok) return fail(m); }
    let remade = false;
    for (const row of apps.map(appRow).filter(Boolean)) {
      const h = hash(row.properties), had = map.rows[row.key]; if (had?.h === h) continue;
      if (!spend()) continue;
      let r = had?.id ? await call(token, 'PATCH', `/v1/pages/${had.id}`, { properties: row.properties }) : null;
      if (!r || gone(r)) r = await call(token, 'POST', '/v1/pages', { parent: { data_source_id: map.ds }, properties: row.properties });
      if (!r.ok && gone(r) && !remade) {   // the database went while this sync ran: make it once more and go on
        remade = true; const m = await makeDb(); if (!m.ok) return fail(m);
        r = await call(token, 'POST', '/v1/pages', { parent: { data_source_id: map.ds }, properties: row.properties });
      }
      if (!r.ok) return fail(r);
      map.rows[row.key] = { id: r.json.id, h }; done++;
    }
  }
  const under = async (key, title) => {
    if (map[key]) return { ok: true, id: map[key] };
    const r = await page({ page_id: root }, title); writes++; if (!r.ok) return r;
    map[key] = r.json.id; return { ok: true, id: r.json.id };
  };
  const items = async (key, parentKey, parentTitle, list) => {
    if (!list.length) return { ok: true };
    const p = await under(parentKey, parentTitle); if (!p.ok) return p;
    for (const it of list) {
      const h = hash([it.title, it.blocks]), had = map[key][it.id]; if (had?.h === h) continue;
      if (!spend()) continue;
      let r = had?.id ? await replaceContent(had.id, it.blocks) : null, id = had?.id;
      if (!r || gone(r)) {
        let c = await page({ page_id: map[parentKey] }, it.title, it.blocks);
        if (!c.ok && gone(c)) {   // the parent page went while this sync ran: make it once more and go on, but only when the chosen page can still be read
          const rr = await rootOk(); if (rr !== true) return rr;
          delete map[parentKey]; map[key] = {}; const p2 = await under(parentKey, parentTitle); if (!p2.ok) return p2;
          c = await page({ page_id: map[parentKey] }, it.title, it.blocks);
        }
        if (!c.ok) return c;
        id = c.json.id; r = await appendAll(id, it.blocks, true);
      }
      if (!r.ok) return r;
      map[key][it.id] = { id, h }; done++;
    }
    return { ok: true };
  };
  if (want.notes) {
    const r = await items('notes', 'notesPage', 'Interview notes', interviews.filter((x) => String(x.notes || '').trim()).map((x) => ({ id: x.id, title: `${x.company}${x.role ? `, ${x.role}` : ''}`, blocks: noteBlocks(x.notes) })));
    if (!r.ok) return fail(r);
  }
  if (want.reports) {
    const r = await items('reports', 'reportPage', 'Daily report', reports.map((x) => ({ id: x.date, title: `Daily report, ${x.date}`, blocks: mdBlocks(x.md) })));
    if (!r.ok) return fail(r);
  }
  return { ok: true, map, done, left };
}
