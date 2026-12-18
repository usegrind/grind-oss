// Two choices on the Settings page, Browsers (#290): the browser links open in, and the browser the runs work in.
//   readBrowsers(age, dir)     what is on this Mac now: the browsers, the Mac's default, where Claude is connected
//   noteBrowsers(dir)          writes that down in the board's folder, for a board that may not read every drive
//   linksIn(settings, b)       { id, name, gone }: id is '' for the Mac's default
//   openUrl(url, settings, b)  opens one http or https page there; { browser, gone }, or throws
//   runsIn(settings, b, app)   the browsers to look for a run's tab in, the likeliest first
//   runsChoice(settings, b)    the browser chosen for the runs, or none: the one rule the page and the runner share
//   pageState(settings, b)     what the Settings page shows
//   isLinkedIn(url)            a page of LinkedIn's, or one of its short links
// From a runner:  node browsers.mjs --runs --dir <board data>
//   nothing when the person made no choice; else one line, tab-separated: go, stop or gone, the browser's name, and
//   where else Claude is connected (for stop, why)
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OSASCRIPT = process.env.GRIND_OSASCRIPT || '/usr/bin/osascript', OPEN = process.env.GRIND_OPEN || '/usr/bin/open', PS = process.env.GRIND_PS || '/bin/ps';   // the checks use stand-ins
export const run = (bin, args, timeout = 15000) => new Promise((ok, no) => execFile(bin, args, { timeout, maxBuffer: 16e6 }, (e, out, err) => (e ? no(Object.assign(new Error(String(err || e.code || e.signal)), { late: e.killed === true })) : ok(String(out)))));   // late: it was still going when its time was up

export const KNOWN = {
  'com.google.Chrome': { name: 'Google Chrome', data: 'Google/Chrome', docs: true, words: 'chrome' },
  'com.google.Chrome.beta': { name: 'Google Chrome Beta', data: 'Google/Chrome Beta', words: 'chrome' },
  'org.chromium.Chromium': { name: 'Chromium', data: 'Chromium', words: 'chrome' },
  'com.microsoft.edgemac': { name: 'Microsoft Edge', data: 'Microsoft Edge', docs: true, words: 'chrome' },
  'com.brave.Browser': { name: 'Brave Browser', data: 'BraveSoftware/Brave-Browser', docs: true, words: 'chrome' },
  'com.vivaldi.Vivaldi': { name: 'Vivaldi', data: 'Vivaldi', docs: true, words: 'chrome' },
  'com.operasoftware.Opera': { name: 'Opera', data: 'com.operasoftware.Opera', docs: true, words: 'chrome' },
  'company.thebrowser.Browser': { name: 'Arc', data: 'Arc/User Data', docs: true },
  'company.thebrowser.dia': { name: 'Dia', data: 'Dia/User Data', words: 'dia' },
  'com.apple.Safari': { name: 'Safari' },
  'org.mozilla.firefox': { name: 'Firefox' },
};
export const isLinkedIn = (u) => { try { return /(^|\.)(linkedin\.com|lnkd\.in)$/i.test(new URL(u).hostname.replace(/\.+$/, '')); } catch { return false; } };   // a name may end in a dot, and lnkd.in is LinkedIn's own
const EXTENSION = 'fcoeoabgfenejglbffodgkkbkcdhcgfn';   // Claude's browser extension
export const BUNDLE = /^[A-Za-z0-9][A-Za-z0-9-]*(\.[A-Za-z0-9-]+){1,9}$/;

// macOS says which apps open web pages and which of them is the default; nothing is opened and no permission is needed.
const ASK = `ObjC.import('AppKit');
const ws = $.NSWorkspace.sharedWorkspace, u = $.NSURL.URLWithString('https://example.com'), said = (x) => { const v = ObjC.unwrap(x); return v == null ? '' : String(v); };
const app = (x, noted) => { if (noted && said(x.path).split('/')[1] === 'Volumes') return { path: said(x.path) }; const b = $.NSBundle.bundleWithURL(x), k = (n) => said(b.objectForInfoDictionaryKey(n)); return { path: said(x.path), id: said(b.bundleIdentifier), name: k('CFBundleDisplayName') || k('CFBundleName'), html: /public\\.html|"x?html"/i.test(JSON.stringify(ObjC.deepUnwrap(b.objectForInfoDictionaryKey('CFBundleDocumentTypes')) || [])) }; };
function run(argv) {
  const noted = argv.length > 0, d = ws.URLForApplicationToOpenURL(u);
  return JSON.stringify({ at: d.isNil() ? '' : said(d.path), def: d.isNil() ? '' : app(d, noted).id, apps: ObjC.unwrap(ws.URLsForApplicationsToOpenURL(u)).map((x) => app(x, noted)) });
}`;

// A program macOS starts in the background may not read another drive, and asking makes macOS put a question on the
// screen. A browser kept there would be missing from the board's list. The sync, which may
// read that drive, writes down what is there (noteBrowsers) each time it runs; the board reads the note and leaves the drive alone.
const NOTE = 'browsers.json', elsewhere = (p) => String(p).split('/')[1] === 'Volumes', closed = (e) => /^(EPERM|EACCES)$/.test(e.code);
const readNote = (dir) => { try { const n = JSON.parse(readFileSync(path.join(dir, NOTE), 'utf8')); return { def: String(n.def || ''), apps: n.apps.filter((a) => elsewhere(a.path)), ext: n.ext && typeof n.ext === 'object' ? n.ext : {} }; } catch { return { def: '', apps: [], ext: {} }; } };
export function withNote(said, note) {
  if (!note.apps.length) return said;
  const own = said.apps.filter((a) => a.id), at = note.apps.find((a) => a.path === said.at), listed = said.apps.some((a) => note.apps.some((n) => n.path === a.path));
  // macOS named the default itself, or it left that drive out of its answer and the note knows better.
  return { def: at ? at.id : listed ? said.def : note.def || said.def, apps: [...own, ...note.apps] };
}

// Download managers and web-page wrappers also take web addresses, and tools keep browsers of their own in hidden and
// Library folders. A browser a person can choose opens web pages as files too, and sits where apps are kept.
const clean = (s) => String(s || '').replace(/["\\\p{Cc}]/gu, '').trim().slice(0, 40);   // a name is put in notices and in a line of tab-separated words
export function realBrowsers(apps) {
  const seen = new Map(), out = [];
  for (const a of Array.isArray(apps) ? apps : []) {
    const p = String(a?.path || ''), id = String(a?.id || '');
    if (!a?.html || !BUNDLE.test(id) || /for\.testing$/i.test(id)) continue;
    if (!p.startsWith('/System/') && /\/(Library|node_modules|DerivedData)\/|\/\.[^/]+\/|^\/private\/(tmp|var)\//.test(p)) continue;
    if (seen.has(id)) { seen.get(id).paths.push(p); continue; }   // two copies of one browser are one choice
    const b = { id, name: KNOWN[id]?.name || clean(a.name) || clean(path.basename(p, '.app')) || id, paths: [p] }; seen.set(id, b); out.push(b);
  }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}
const extensionIn = (id, home) => {
  const at = KNOWN[id]?.data && path.join(home, 'Library', 'Application Support', KNOWN[id].data); if (!at) return false;
  let shut = false; const ls = (d) => { try { return readdirSync(d); } catch (e) { if (closed(e)) shut = true; return []; } }, inside = (d) => ls(path.join(d, 'Extensions')).includes(EXTENSION);
  return inside(at) || ls(at).filter((d) => d === 'Default' || /^Profile \d+$/.test(d)).some((d) => inside(path.join(at, d))) || (shut ? null : false);
};
export const hasExtension = (id, noted = {}, home = os.homedir()) => extensionIn(id, home) ?? noted[id] !== false;
// The browser Claude is connected in: a browser starts an extension's helper as its own child, so the parent of Claude's
// helper (chrome-native-host) is that browser.
export function processes(text, list) {
  const procs = String(text).split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean), cmd = new Map(procs.map(([, pid, , c]) => [pid, c]));
  const within = (c, b) => b.paths.some((p) => String(c || '').startsWith(`${p}/Contents/`));
  const parents = procs.filter(([, , , c]) => /claude.*chrome-native-host(\s|$)/i.test(c)).map(([, , ppid]) => cmd.get(ppid));
  return { running: list.filter((b) => procs.some(([, , , c]) => within(c, b))).map((b) => b.id), connected: list.filter((b) => parents.some((c) => within(c, b))).map((b) => b.id) };
}
let kept = null, asking = null;
export async function readBrowsers(maxAge = 60000, dir = '') {
  if (kept && Date.now() - kept.at < maxAge) return kept;
  asking ||= (async () => {
    const note = dir ? readNote(dir) : { def: '', apps: [], ext: {} };
    const [said, ps] = await Promise.all([run(OSASCRIPT, ['-l', 'JavaScript', '-e', ASK, ...(note.apps.length ? ['noted'] : [])], 8000).then((t) => withNote(JSON.parse(t), note)).catch(() => null), run(PS, ['-axo', 'pid=,ppid=,command='], 8000).catch(() => '')]);
    const here = realBrowsers(said?.apps), seen = processes(ps, here), def = here.find((b) => b.id === said?.def);
    const all = here.map((b) => ({ ...b, extension: seen.connected.includes(b.id) || hasExtension(b.id, note.ext) }));   // connected now is proof enough, whatever its folders say
    const b = { ok: all.length > 0, all, def: def ? def.id : '', ...seen, at: Date.now() };
    if (b.ok) kept = b;
    return b;
  })().finally(() => { asking = null; });
  return asking;
}

// The browsers on another drive, the default, and which browsers have Claude's extension. What this program may not see
// keeps its last answer, and a Mac that did not answer changes nothing: a run's sync may read less than a chat session's.
export async function noteBrowsers(dir) {
  const said = await run(OSASCRIPT, ['-l', 'JavaScript', '-e', ASK], 8000).then((t) => JSON.parse(t)).catch(() => null), f = path.join(dir, NOTE); if (!said?.apps?.length) return;
  const was = readNote(dir), hidden = was.apps.some((a) => { try { statSync(a.path); return false; } catch (e) { return closed(e); } });
  const { def, apps } = hidden ? was : { def: said.def, apps: said.apps.filter((a) => a.id && elsewhere(a.path) && realBrowsers([a]).length) }, ext = {};
  for (const b of realBrowsers([...said.apps, ...apps])) { const is = extensionIn(b.id, os.homedir()) ?? was.ext[b.id]; if (typeof is === 'boolean') ext[b.id] = is; }
  const next = `${JSON.stringify({ def, apps, ext }, null, 1)}\n`; let old = ''; try { old = readFileSync(f, 'utf8'); } catch {}
  if (next !== old) { writeFileSync(`${f}.tmp`, next, { mode: 0o600 }); renameSync(`${f}.tmp`, f); }
}

const nameOf = (b, id) => b.all.find((x) => x.id === id)?.name || KNOWN[id]?.name || '';
export function linksIn(settings, b) {
  const s = settings?.browser || {}, want = BUNDLE.test(String(s.links || '')) ? s.links : '', normal = { id: '', name: nameOf(b, b.def), gone: '' };
  if (!want) return normal;
  // When macOS did not answer, the choice is tried as it stands: openUrl falls back if it is not there.
  return !b.ok || b.all.some((x) => x.id === want) ? { id: want, name: nameOf(b, want) || s.linksName || '', gone: '' } : { ...normal, gone: nameOf(b, want) || s.linksName || 'The browser you chose' };
}
// One press opens a page once. A browser that is slow to start is not a missing one: after `slow` the press is answered
// and the Mac goes on with it. Only a plain no from the Mac (that browser is not there) sends the page to the default.
export async function openUrl(url, settings, b, slow = 6000, most = 120000) {
  let x; try { x = new URL(String(url)); } catch { throw new Error('That is not a web address.'); }
  if (!/^https?:$/.test(x.protocol) || x.href.length > 8000) throw new Error('Only web pages open from here.');
  const to = linksIn(settings, b);   // the address is an argument of its own and begins with http, so it is never read as an option or a command
  const ask = async (args) => { try { await run(OPEN, args, most); } catch (e) { if (!e.late) throw e; } }, asked = { browser: to.name, gone: to.gone };
  const opening = (async () => {
    if (to.id) { try { await ask(['-b', to.id, x.href]); return asked; } catch { Object.assign(to, { gone: to.name || 'The browser you chose', name: nameOf(b, b.def) }); } }
    await ask([x.href]); return { browser: to.name, gone: to.gone };
  })();
  let timer; const waited = new Promise((r) => { timer = setTimeout(r, slow, asked); });
  return Promise.race([opening, waited]).finally(() => { clearTimeout(timer); opening.catch(() => {}); });
}
export function runsIn(settings, b, app = '') {
  const ids = [settings?.browser?.runs, ...b.connected, b.all.find((x) => x.name === app)?.id, ...(b.connected.length ? [] : ['com.google.Chrome']), ...b.all.filter((x) => x.extension).map((x) => x.id)];
  // One that is open now; when that could not be read, any that is here, since asking a closed browser does not open it.
  return [...new Set(ids)].filter((id) => KNOWN[id]?.words && b.all.some((x) => x.id === id) && (!b.running.length || b.running.includes(id))).map((id) => ({ id, name: nameOf(b, id), words: KNOWN[id].words }));
}
// The browser chosen for the runs: { id, name, gone }. With no choice, and with one that cannot be kept (the browser is no
// longer on the Mac, or Claude's extension was taken out of it), id is '' and runs work where Claude is connected. `gone`
// names the one that could not be kept.
export function runsChoice(settings, b) {
  const s = settings?.browser || {}, want = BUNDLE.test(String(s.runs || '')) ? s.runs : '', hit = want && b.all.find((x) => x.id === want && x.extension);
  return hit ? { id: hit.id, name: hit.name, gone: '' } : { id: '', name: '', gone: want && b.ok ? nameOf(b, want) || s.runsName || 'The browser you chose' : '' };
}
export function pageState(settings, b) {
  const can = b.all.filter((x) => x.extension), pub = ({ id, name }) => ({ id, name }), mine = runsChoice(settings, b);
  const to = linksIn(settings, b), connected = b.connected.map((id) => nameOf(b, id));
  return { ok: b.ok, all: b.all.map(pub), def: b.def ? { id: b.def, name: nameOf(b, b.def) } : null, links: { id: to.id, gone: to.gone },
    runs: { id: mine.id, gone: mine.gone, can: can.map(pub), connected,
      unnamed: can.filter((x) => !KNOWN[x.id]?.docs).map((x) => x.name), add: b.all.filter((x) => !x.extension && KNOWN[x.id]?.docs).map((x) => x.name), not: b.all.filter((x) => !x.extension && !KNOWN[x.id]?.docs).map((x) => x.name) } };
}
export function runsVerdict(settings, b) {
  const me = runsChoice(settings, b); if (!me.id) return null;
  const others = b.connected.filter((id) => id !== me.id).map((id) => nameOf(b, id));
  if (b.connected.includes(me.id) || !others.length) return { go: true, name: me.name, others };
  return { go: false, name: me.name, why: `runs are set to ${me.name}, but Claude is connected in ${others.join(' and ')}. Open ${me.name} with Claude's extension signed in, or change it in Settings, Browsers` };
}
const main = process.argv[1] && (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (main) {
  const at = process.argv.indexOf('--dir'); let settings = {}; try { settings = JSON.parse(readFileSync(path.join(process.argv[at + 1], 'settings.json'), 'utf8')); } catch {}
  if (process.argv.includes('--runs') && at > 0 && BUNDLE.test(String(settings.browser?.runs || ''))) {
    const b = await readBrowsers(60000, process.argv[at + 1]), v = runsVerdict(settings, b), { gone } = runsChoice(settings, b);
    if (v) console.log([v.go ? 'go' : 'stop', v.name, v.go ? v.others.join(', ') : v.why].join('\t'));
    else if (gone) console.log(['gone', gone, b.connected.map((id) => nameOf(b, id)).join(', ')].join('\t'));   // it stops nothing; a run is told, since its folder may still name that browser
  }
}
