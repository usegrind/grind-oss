// node scripts/notion.test.mjs : what goes to Notion and how a sync behaves, against a stand-in Notion on this Mac.
import { createServer } from 'node:http';

let n = 0; const ok = (c, w) => { if (!c) throw new Error(`FAIL: ${w}`); n++; };
const TOKEN = 'ntn_' + 'a1'.repeat(20);
const db = { pages: {}, kids: {}, schema: null, calls: [], next: 1, fail: {}, dbs: 0, dbGone: false, goneOnce: false, noAccess: false, rootTrashed: false };
const server = createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c; const j = body ? JSON.parse(body) : {};
  const send = (code, o, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
  db.calls.push(`${req.method} ${req.url}`);
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { message: `API token is invalid: ${req.headers.authorization}` });
  if (req.headers['notion-version'] !== '2025-09-03') return send(400, { message: 'wrong version' });
  if (db.noAccess && req.url !== '/v1/search') return send(404, { message: 'Could not find page. Make sure the relevant pages and databases are shared with your integration.' });   // the connection was removed: everything looks missing
  if (db.fail.rate) { db.fail.rate--; return send(429, { message: 'slow down' }, { 'Retry-After': '0' }); }
  const id = () => `id${db.next++}`, m = req.url.match(/^\/v1\/(pages|blocks)\/([^/?]+)(\/children)?/);
  if (req.method === 'POST' && req.url === '/v1/search') return send(200, { results: [{ object: 'page', id: 'root1', parent: { type: 'workspace' }, properties: { title: { type: 'title', title: [{ plain_text: 'Job hunt' }] } } }, { object: 'page', id: 'row9', parent: { type: 'data_source_id' }, properties: {} }] });
  if (req.method === 'POST' && req.url === '/v1/databases') { db.schema = j; db.dbs++; db.dbGone = false; return send(200, { object: 'database', id: `db${db.dbs}`, data_sources: [{ id: `ds${db.dbs}` }] }); }
  const dm = req.url.match(/^\/v1\/databases\/(db\d+)$/);
  if (dm && req.method === 'GET') return dm[1] === `db${db.dbs}` && !db.dbGone ? send(200, { object: 'database', id: dm[1], in_trash: false }) : send(404, { message: 'Could not find database' });
  if (req.method === 'POST' && req.url === '/v1/pages') {
    const ds = j.parent?.data_source_id;
    if (ds && (ds !== `ds${db.dbs}` || db.dbGone || db.goneOnce)) { db.goneOnce = false; return send(404, { message: 'Could not find data source' }); }
    if (j.parent?.page_id && !/^root[12]$/.test(j.parent.page_id) && !db.pages[j.parent.page_id]) return send(404, { message: 'Could not find page' });
    const p = id(); db.pages[p] = { parent: j.parent, properties: j.properties }; db.kids[p] = j.children || []; return send(200, { object: 'page', id: p });
  }
  if (req.method === 'GET' && /^\/v1\/pages\/root[12]$/.test(req.url)) { const reply = send(200, { object: 'page', id: req.url.slice(10), in_trash: db.rootTrashed }); if (db.trashAfterFirstRoot) { db.trashAfterFirstRoot = 0; db.rootTrashed = true; } return reply; }   // the two pages shared with Grind
  if (db.rootTrashed && req.method === 'GET' && /^\/v1\/(pages|databases)\//.test(req.url)) return send(200, { object: 'page', id: req.url.split('/').pop(), in_trash: true });   // everything under a trashed page reads as trashed
  if (db.rootTrashed && req.method !== 'GET') return send(400, { message: "Can't edit block that is archived." });
  const pm = req.url.match(/^\/v1\/pages\/([^/?]+)$/);
  if (pm && req.method === 'GET') return db.pages[pm[1]] ? send(200, { object: 'page', id: pm[1], in_trash: false }) : send(404, { message: 'Could not find page' });
  if (m && m[1] === 'pages' && req.method === 'PATCH') { if (!db.pages[m[2]]) return send(404, { message: 'Could not find page' }); db.pages[m[2]].properties = j.properties; return send(200, { id: m[2] }); }
  if (m && m[3] && req.method === 'GET') { if (!db.kids[m[2]]) return send(404, { message: 'Could not find block' }); return send(200, { results: db.kids[m[2]].map((b, i) => ({ id: `${m[2]}-b${i}`, ...b })) }); }
  if (m && m[3] && req.method === 'PATCH') { if (!db.kids[m[2]]) return send(404, { message: 'Could not find block' }); db.kids[m[2]].push(...j.children); return send(200, {}); }
  if (m && m[1] === 'blocks' && req.method === 'DELETE') { const [pid, bi] = m[2].split('-b'); db.kids[pid]?.splice(0, 1); return send(200, {}); }
  send(404, { message: `no route ${req.method} ${req.url}` });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.GRIND_NOTION_API = `http://127.0.0.1:${server.address().port}`;
const { appRow, csvRows, mdBlocks, sharedPages, sync, tokenOk } = await import('./notion.mjs');
try {
  ok(tokenOk(TOKEN) && tokenOk('secret_' + 'x'.repeat(30)) && !tokenOk('ntn_ short') && !tokenOk('xai-' + 'a'.repeat(30)), 'a Notion token is ntn_ or secret_ and letters and digits');
  const csv = 'Company,Role title,Link to posting,Location and remote policy,Score,Why it fits,Risks,Status,Date applied,Last update,Notes\n"Acme, Inc.",Senior Product Designer,https://jobs.example/1,"remote, EMEA",82,"Private reason","Private risk",Applied,2026-11-10,2026-11-12,"Private ""note"""\nFoundCo,Designer,https://jobs.example/2,remote,70,x,y,Found,,,\n';
  const rows = csvRows(csv);
  ok(rows.length === 2 && rows[0].Company === 'Acme, Inc.' && rows[0].Notes === 'Private "note"', 'the tracker is read as CSV, quotes and commas kept');
  const a = appRow(rows[0]), sent = JSON.stringify(a);
  ok(a && !/Private/.test(sent) && a.properties.Score.number === 82 && a.properties.Applied.date.start === '2026-11-10' && a.properties.Posting.url === 'https://jobs.example/1', 'an application row has only the plain columns, never notes, reasons or risks');
  ok(appRow(rows[1]) === null, 'a role never sent is not an application');
  const blocks = mdBlocks('# Daily report, 2026-11-18\n\n## Sent\n\n- **Acme**, Senior Product Designer\nA plain line.');
  ok(blocks.length === 3 && blocks[0].type === 'heading_2' && blocks[1].type === 'bulleted_list_item' && blocks[1].bulleted_list_item.rich_text[0].annotations?.bold && blocks[2].type === 'paragraph', 'a daily report becomes headings, bullets and paragraphs, bold kept, its title dropped');

  const pages = await sharedPages(TOKEN);
  ok(pages.ok && pages.pages.length === 1 && pages.pages[0].title === 'Job hunt', 'only pages under the workspace or another page are offered, never database rows');
  const bad = await sharedPages('ntn_' + 'z9'.repeat(20)); ok(!bad.ok && bad.status === 401 && !/z9z9z9/.test(bad.error), 'a refused token is never echoed back in the error');

  const want = { apps: true, notes: true, reports: true };
  const data = { apps: rows, interviews: [{ id: 'iv1', company: 'Northwind', role: 'Senior Product Designer', notes: 'First thought.\n\nSecond thought.' }, { id: 'iv2', company: 'Quiet', notes: '' }], reports: [{ date: '2026-11-18', md: '# Daily report\n\n- one' }] };
  let r = await sync({ token: TOKEN, root: 'root1', want, ...data });
  ok(r.ok && r.done === 3 && db.schema?.parent?.page_id === 'root1' && Object.keys(db.schema.initial_data_source.properties).join() === 'Company,Role,Status,Applied,Last update,Score,Location,Posting', 'the first sync makes the Applications database in the chosen page, then one row, one note and one report');
  const row = Object.values(db.pages).find((p) => p.parent.data_source_id === 'ds1'); ok(row && row.properties.Company.title[0].text.content === 'Acme, Inc.', 'the row goes into the database\'s data source');
  ok(!Object.values(db.pages).some((p) => JSON.stringify(p).includes('Quiet')), 'an interview with no notes gets no page');
  const writesSoFar = () => db.calls.filter((c) => !c.startsWith('GET ')).length, before = writesSoFar(); r = await sync({ token: TOKEN, root: 'root1', map: r.map, want, ...data });
  ok(r.ok && r.done === 0 && writesSoFar() === before, 'nothing changed: nothing is written (only the three checks that what Grind made is still there)');
  rows[0].Status = 'Rejected'; data.interviews[0].notes = 'Changed my mind.';
  r = await sync({ token: TOKEN, root: 'root1', map: r.map, want, ...data });
  const noteId = r.map.notes.iv1.id;
  ok(r.ok && r.done === 2 && row.properties.Status.select.name === 'Rejected' && db.kids[noteId].length === 1 && db.kids[noteId][0].paragraph.rich_text[0].text.content === 'Changed my mind.', 'a changed status updates its row; changed notes replace the page\'s text');
  delete db.pages[r.map.rows[Object.keys(r.map.rows)[0]].id]; rows[0].Status = 'Interview';
  r = await sync({ token: TOKEN, root: 'root1', map: r.map, want, ...data }); ok(r.ok && r.done === 1, 'a row deleted in Notion is made again');
  db.fail.rate = 2; rows[0].Status = 'Offer'; r = await sync({ token: TOKEN, root: 'root1', map: r.map, want, ...data }); ok(r.ok && r.done === 1, 'Notion asking to slow down is waited out');
  const many = Array.from({ length: 5 }, (_, i) => ({ ...rows[0], Company: `Co${i}` }));
  r = await sync({ token: TOKEN, root: 'root1', map: r.map, want: { apps: true }, apps: many, budget: 3 }); ok(r.ok && r.done === 3 && r.left === 2, 'a sync writes at most its budget and says how many are left');
  r = await sync({ token: TOKEN, root: 'root2', map: r.map, want: { apps: true }, apps: [] }); ok(r.ok && r.map.root === 'root2' && !r.map.rows['Acme, Inc.|Senior Product Designer|https://jobs.example/1'], 'a new page starts a new record');
  r = await sync({ token: 'ntn_' + 'q8'.repeat(20), root: 'root1', map: {}, want: { apps: true }, apps: rows }); ok(!r.ok && /did not accept the token/.test(r.error), 'a refused token says so in plain words');

  const keep = { token: TOKEN, root: 'root1', want: { apps: true, notes: true, reports: true } };
  let m = await sync({ ...keep, map: {}, apps: rows, interviews: data.interviews, reports: data.reports });
  db.dbGone = true;
  m = await sync({ ...keep, map: m.map, apps: rows, interviews: data.interviews, reports: data.reports });
  ok(m.ok && m.map.ds === `ds${db.dbs}` && m.done >= 1 && Object.values(db.pages).some((p) => p.parent.data_source_id === m.map.ds), 'a deleted database is noticed at the next sync and made again with its rows, though no row changed');
  const again = await sync({ ...keep, map: m.map, apps: rows, interviews: data.interviews, reports: data.reports }); ok(again.ok && again.done === 0, 'and the sync after that has nothing to do');
  db.goneOnce = true; rows[0].Status = 'Withdrawn';   // the database goes while a sync runs
  m = await sync({ ...keep, map: again.map, apps: rows, interviews: data.interviews, reports: data.reports }); ok(m.ok && m.done >= 1, 'a database that goes during a sync is made once more and the sync carries on');
  delete db.pages[m.map.notesPage]; m = await sync({ ...keep, map: m.map, apps: rows, interviews: data.interviews, reports: data.reports });
  ok(m.ok && db.pages[m.map.notesPage] && m.map.notes.iv1 && db.pages[m.map.notes.iv1.id], 'a deleted Interview notes page is made again with its notes');
  // Round 2: Grind loses access to the page (the connection removed, or a new token not yet added to it).
  const kept = JSON.stringify(m.map), dbsBefore = db.dbs; db.noAccess = true;
  const lost = await sync({ ...keep, map: m.map, apps: rows, interviews: data.interviews, reports: data.reports });
  ok(!lost.ok && /cannot see the page you chose/.test(lost.error) && JSON.stringify(lost.map) === kept, 'without access, the sync stops with the reconnect message and keeps everything it knew');
  db.noAccess = false; const back = await sync({ ...keep, map: lost.map, apps: rows, interviews: data.interviews, reports: data.reports });
  ok(back.ok && db.dbs === dbsBefore && back.done === 0, 'when access comes back nothing is made twice');
  const keptT = JSON.stringify(back.map), dbsT = db.dbs; db.rootTrashed = true;
  const trashed = await sync({ ...keep, map: back.map, apps: rows, interviews: data.interviews, reports: data.reports });
  ok(!trashed.ok && /in Notion's trash/.test(trashed.error) && JSON.stringify(trashed.map) === keptT, 'the chosen page in the trash: the sync stops with a plain message and keeps everything');
  db.rootTrashed = false; const restored = await sync({ ...keep, map: trashed.map, apps: rows, interviews: data.interviews, reports: data.reports });
  ok(restored.ok && db.dbs === dbsT && restored.done === 0, 'restored from the trash: nothing is made twice');
  // Follow-up: the chosen page goes to the trash between the first read and the checks; nothing is forgotten.
  const keptR = JSON.stringify(restored.map); const origGet = db.trashAfterFirstRoot; db.trashAfterFirstRoot = 1;
  const raced = await sync({ ...keep, map: restored.map, apps: rows, interviews: data.interviews, reports: data.reports });
  db.trashAfterFirstRoot = 0; db.rootTrashed = false;
  ok(!raced.ok && /in Notion's trash/.test(raced.error) && JSON.stringify(raced.map) === keptR, 'the page going to the trash as a sync starts loses nothing');
  const { batches } = await import('./notion.mjs'), big = Array.from({ length: 5 }, () => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: 'z'.repeat(140000) } }] } }));
  ok(batches(big).every((b) => JSON.stringify(b).length <= 300000 + 150000 && b.length <= 100) && batches(big).flat().length === 5 && batches(Array.from({ length: 150 }, () => ({ t: '字'.repeat(1900) }))).every((b) => Buffer.byteLength(JSON.stringify(b)) <= 450000) && batches(Array(250).fill({ a: 1 })).length === 3, 'requests stay under Notion\'s size and block limits, nothing dropped');
  const st = (x) => appRow({ ...rows[0], Status: x }).properties.Status.select?.name;
  ok(st('rejected (auto, no reason)') === 'Rejected' && st('Rejected') === 'Rejected' && st('applied: via Easy Apply') === 'Applied' && st('') === undefined, 'a status with a note is one tidy option');
  const longNote = 'x'.repeat(4500); const nb = (await import('./notion.mjs')).mdBlocks('## H\n' + 'y'.repeat(4000));
  ok(nb[1].paragraph.rich_text.map((t) => t.text.content).join('').length === 4000 && nb[1].paragraph.rich_text.every((t) => t.text.content.length <= 1900), 'a long line is split into pieces Notion takes, never cut');
} finally { server.close(); }
console.log(`${n} checks pass`);
