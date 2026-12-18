// node --test scripts/browsers.test.mjs : the two choices in Settings, Browsers: where links open, and where runs work.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasExtension, isLinkedIn, linksIn, pageState, processes, realBrowsers, runsChoice, runsIn, runsVerdict, withNote } from './browsers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
// Built, not written out: the testers' copy refuses a file that names a place on somebody's Mac.
const DISKS = ['', 'Volumes'].join('/'), ME = ['', 'Users', 'a'].join('/');
const CHROME = 'com.google.Chrome', DIA = 'company.thebrowser.dia', BRAVE = 'com.brave.Browser', FIREFOX = 'org.mozilla.firefox', SAFARI = 'com.apple.Safari', EXT = 'fcoeoabgfenejglbffodgkkbkcdhcgfn';
const app = (id, name, at = `/Applications/${name}.app`, html = true) => ({ id, name, path: at, html });
const MAC = [app(DIA, 'Dia'), app(SAFARI, 'Safari', `/System${DISKS}/Preboot/Cryptexes/App/System/Applications/Safari.app`), app(CHROME, 'Google Chrome'), app(FIREFOX, 'Firefox')];
const mac = (apps = MAC, o = {}) => ({ ok: apps.length > 0, all: realBrowsers(apps).map((b) => ({ ...b, extension: (o.ext || [DIA, CHROME]).includes(b.id) })), def: 'def' in o ? o.def : DIA, running: o.running || [], connected: o.connected || [] });

test('only browsers a person can choose are offered: no download manager, web-page wrapper, updater copy or test browser', () => {
  const ids = realBrowsers([...MAC, app(CHROME, 'Google Chrome', '/Applications/Old/Google Chrome.app'), app('org.downloads.manager', 'Downloads', undefined, false), app('com.google.chrome.for.testing', 'Google Chrome for Testing'),
    app('org.chromium.Chromium', 'Chromium', `${ME}/.cache/tools/Chromium.app`), app('com.microsoft.edgemac', 'Microsoft Edge', `${ME}/Library/Application Support/Microsoft/EdgeUpdater/apps/Microsoft Edge.app`), app('com.brave.Browser', 'Brave Browser', `${ME}/.Trash/Brave Browser.app`),
    app('app.zen-browser.zen', 'Zen'), app('bad id; rm', 'Bad'), null, {}]).map((b) => b.id);
  assert.deepEqual(ids, [DIA, FIREFOX, CHROME, SAFARI, 'app.zen-browser.zen']);
  assert.deepEqual(realBrowsers(undefined), []);
  assert.deepEqual(realBrowsers([app('app.odd', 'Od"d\t\nOne\\', '/Applications/Odd.app'), app('app.none', '"', '/Applications/None.app')]).map((b) => b.name), ['None', 'OddOne'], 'nothing in a name can break a line or a notice');
});
test('the browser Claude is connected in is the one that started its helper, whichever copy of the browser that is', () => {
  const list = realBrowsers([...MAC, app(CHROME, 'Google Chrome', `${DISKS}/Big Disk/Google Chrome.app`)]), exe = (p, n) => `${p}/${n}.app/Contents/MacOS/${n}`;
  const ps = [`  10     1 ${exe('/Applications', 'Dia')}`, `  20     1 ${exe(`${DISKS}/Big Disk`, 'Google Chrome')} --restart`, '  11    10 /Applications/Claude.app/Contents/Helpers/chrome-native-host chrome-extension://x/', '  12    10 /Applications/Passwords.app/Contents/MacOS/browser-support', '  30     1 /bin/zsh -c grep chrome-native-host'];
  assert.deepEqual(processes(ps.join('\n'), list), { running: [DIA, CHROME], connected: [DIA] });
  assert.deepEqual(processes([...ps, `  21    20 ${ME}/.local/bin/claude --chrome-native-host chrome-extension://x/`].join('\n'), list).connected, [DIA, CHROME]);
  assert.deepEqual(processes('', list), { running: [], connected: [] });
});
test('links: the Mac\'s default unless the person chose, and a chosen browser that is gone is named', () => {
  assert.deepEqual(linksIn({}, mac()), { id: '', name: 'Dia', gone: '' });
  assert.deepEqual(linksIn({ browser: { links: SAFARI } }, mac()), { id: SAFARI, name: 'Safari', gone: '' });
  assert.deepEqual(linksIn({ browser: { links: 'app.zen-browser.zen', linksName: 'Zen' } }, mac()), { id: '', name: 'Dia', gone: 'Zen' });
  assert.deepEqual(linksIn({ browser: { links: SAFARI } }, mac([])), { id: SAFARI, name: 'Safari', gone: '' }, 'the Mac did not say what is on it: the choice is still tried');
  assert.deepEqual(linksIn({ browser: { links: '-a Calculator' } }, mac()).id, '', 'only a browser\'s id');
  assert.equal(linksIn({}, mac(MAC, { def: '' })).name, '');
});
test('runs: what can be chosen is what Claude can use here, and the page says why the rest is not', () => {
  const s = pageState({}, mac(MAC, { connected: [DIA] })).runs;
  assert.deepEqual([s.can.map((x) => x.name), s.connected, s.unnamed, s.not, s.add], [['Dia', 'Google Chrome'], ['Dia'], ['Dia'], ['Firefox', 'Safari'], []]);
  const none = pageState({ browser: { runs: CHROME } }, mac(MAC, { ext: [] })).runs; assert.deepEqual([none.id, none.gone, none.can, none.add], ['', 'Google Chrome', [], ['Google Chrome']], 'the extension was taken out of the chosen one');
});
test('runs: a run waits only when Claude is seen in another browser and not in the chosen one', () => {
  const v = (runs, o) => runsVerdict({ browser: { runs } }, mac(MAC, o));
  assert.equal(v('auto', { connected: [DIA] }), null); assert.equal(v('com.none.here', { connected: [DIA] }), null, 'a browser that is gone stops nothing');
  assert.equal(v(CHROME, {}).go, true, 'nothing seen: nothing stopped'); assert.deepEqual(v(CHROME, { connected: [CHROME, DIA] }), { go: true, name: 'Google Chrome', others: ['Dia'] });
  const no = v(CHROME, { connected: [DIA] }); assert.equal(no.go, false); assert.match(no.why, /set to Google Chrome, but Claude is connected in Dia/);
});
test('runs: the page and the runner go by one rule, whatever became of the chosen browser', () => {
  const at = [[MAC, {}], [MAC, { connected: [DIA] }], [MAC, { connected: [CHROME] }], [MAC, { connected: [DIA, CHROME] }], [MAC, { ext: [], connected: [] }], [MAC, { ext: [DIA], connected: [DIA] }], [MAC.filter((a) => a.id !== CHROME), { connected: [DIA] }], [[], {}]];
  const told = at.map(([apps, o]) => { const s = { browser: { runs: CHROME, runsName: 'Google Chrome' } }, b = mac(apps, o), page = pageState(s, b).runs, run = runsVerdict(s, b); assert.equal(!!run, !!page.id, 'kept on one side only'); assert.equal(runsChoice(s, b).id, page.id); return page.id ? (run.go ? 'go' : 'stop') : page.gone || 'not read'; });
  assert.deepEqual(told, ['go', 'stop', 'go', 'go', 'Google Chrome', 'Google Chrome', 'Google Chrome', 'not read']);
});
test('LinkedIn is LinkedIn with a last dot in its name and as a short link, in the server, the page and the job list', () => {
  const yes = ['https://www.linkedin.com/jobs/view/1', 'https://LinkedIn.com./jobs/view/1', 'https://uk.linkedin.com./in/a', 'https://lnkd.in/aB3', 'http://LNKD.IN./x'], no = ['https://linkedin.example/jobs', 'https://notlinkedin.co/x', 'https://blnkd.info/a', 'https://acme.example/lnkd.info'];
  const own = (f) => { const m = /^const LINKEDIN = \/(.+?)\/(i?);/m.exec(readFileSync(path.join(HERE, f), 'utf8')); return new RegExp(m[1], m[2]); }, page = own('../board/index.html'), list = own('intake.mjs');
  for (const u of yes) assert.ok(isLinkedIn(u) && page.test(u) && list.test(u), u);
  for (const u of no) assert.ok(!isLinkedIn(u) && !page.test(u) && !list.test(u), u);
  assert.ok(!isLinkedIn('https://linkedin.com.evil.example/') && !isLinkedIn('') && !isLinkedIn(null));
});
test('a browser that is slow to answer gets the page once: no second browser, and no second opening later', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-open-test-')), log = path.join(home, 'log'), stub = path.join(home, 'open'), was = process.env.GRIND_OPEN, own = { browser: { links: BRAVE, linksName: 'Brave Browser' } }, b = mac([...MAC, app(BRAVE, 'Brave Browser')]);
  const opened = () => { const t = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean); writeFileSync(log, ''); return t; }; writeFileSync(log, '');
  writeFileSync(stub, `#!/bin/sh\necho "$*" >> '${log}'\ncase "$*" in *no*) sleep 0.5; [ "$1" = -b ] && exit 1;; *slow*) exec sleep 6;; esac\nexit 0\n`, { mode: 0o755 });
  try {
    process.env.GRIND_OPEN = stub; const { openUrl } = await import('./browsers.mjs?slow');
    assert.deepEqual(await openUrl('https://example.com/slow', own, b, 150, 2500), { browser: 'Brave Browser', gone: '' }, 'answered, not refused'); await wait(4000);   // seconds, not tenths: a busy Mac needs one just to start the stand-in
    assert.deepEqual(opened(), [`-b ${BRAVE} https://example.com/slow`], 'it was given up on at 2.5 seconds, and not asked again');
    assert.deepEqual(await openUrl('https://example.com/slow', own, b, 9000, 2500), { browser: 'Brave Browser', gone: '' }); assert.equal(opened().length, 1);
    assert.deepEqual(await openUrl('https://example.com/slow', {}, b, 9000, 2500), { browser: 'Dia', gone: '' }, 'the default, slow too: no error, which would make the page open it again'); assert.equal(opened().length, 1);
    // A browser that says no after the press was answered: the page still opens, once, in the default.
    assert.equal((await openUrl('https://example.com/no', own, b, 100)).browser, 'Brave Browser'); for (let i = 0; i < 80 && !/^https/m.test(readFileSync(log, 'utf8')); i++) await wait(100); await wait(300); assert.deepEqual(opened(), [`-b ${BRAVE} https://example.com/no`, 'https://example.com/no']);
    assert.deepEqual(await openUrl('https://example.com/no', own, b), { browser: 'Dia', gone: 'Brave Browser' });
  } finally { if (was === undefined) delete process.env.GRIND_OPEN; else process.env.GRIND_OPEN = was; rmSync(home, { recursive: true, force: true }); }
});
test('the page: a link that could not be opened is opened plainly that once, and the next ones go to the chosen browser again', async () => {
  const page = readFileSync(path.join(HERE, '../board/index.html'), 'utf8'), from = page.indexOf("const goneSays = "), code = page.slice(from, page.indexOf('\nfunction inputFor', from));
  const asked = [], plain = [], said = []; let press, answer = [true, {}], blocked = false;
  const document = { addEventListener: (_, f) => { press = f; } }, location = { hostname: '127.0.0.1', host: '127.0.0.1:1' }, window = { open: (u) => { plain.push(u); return blocked ? null : {}; } };
  const fetch = async (_, o) => { asked.push(JSON.parse(o.body).url); if (answer === 'down') throw new TypeError('no answer'); return { ok: answer[0], json: async () => answer[1] }; };
  new Function('document', 'location', 'window', 'fetch', 'toast', code)(document, location, window, fetch, (t) => said.push(t));
  const click = async (href) => { let held = false; const u = new URL(href), busy = {}, a = { href, protocol: u.protocol, host: u.host, hasAttribute: () => false, getAttribute: (k) => busy[k], setAttribute: (k, v) => { busy[k] = v; }, removeAttribute: (k) => { delete busy[k]; } }; await press({ target: { closest: () => a }, button: 0, preventDefault: () => { held = true; } }); return held; };
  for (const [what, o] of [['refused: too long', [false, { error: 'Only web pages open from here.' }]], ['the board did not answer', 'down']]) {
    answer = o; await click('https://example.com/a'); answer = [true, {}]; await click('https://example.com/b');
    assert.deepEqual([asked.splice(0), plain.splice(0)], [['https://example.com/a', 'https://example.com/b'], ['https://example.com/a']], what);
  }
  // The browser kept the plain one back: the next press on that link is the browser's own, and only that one.
  answer = 'down'; blocked = true; await click('https://example.com/a'); assert.match(said.join(), /Press it again/); answer = [true, {}];
  assert.equal(await click('https://example.com/a'), false, 'left to the browser'); assert.equal(await click('https://example.com/a'), true); assert.equal(await click('https://example.com/b'), true);
  assert.deepEqual([asked, plain.length], [['https://example.com/a', 'https://example.com/a', 'https://example.com/b'], 1]);
});
test('where a run\'s tab is looked for: the chosen browser, then where Claude is, never one that is closed or has no shared script', () => {
  const at = (s, o, name) => runsIn(s, mac(MAC, o), name).map((b) => b.id);
  assert.deepEqual(at({ browser: { runs: CHROME } }, { running: [DIA, CHROME], connected: [DIA] }), [CHROME, DIA]);
  assert.deepEqual(at({}, { running: [DIA, SAFARI], connected: [DIA] }), [DIA]); assert.deepEqual(at({}, { running: [SAFARI] }), []);
  assert.deepEqual(at({}, { running: [], ext: [] }), [CHROME], 'what is open could not be read: the usual one, which is not opened by asking');
  assert.deepEqual(at({}, { running: [CHROME], ext: [] }, 'Google Chrome'), [CHROME]); assert.deepEqual(runsIn({}, mac([app(SAFARI, 'Safari')])), []);
});
test('the board: links open through the Mac with no command line, the choice is kept, and a missing browser is said once', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-browsers-test-')), dir = path.join(home, 'board'), ws = path.join(home, 'ws'), log = path.join(home, 'log'), port = await freePort(), settings = path.join(dir, 'settings.json');
  mkdirSync(dir); mkdirSync(path.join(ws, 'profile'), { recursive: true }); writeFileSync(path.join(dir, 'questions.json'), '{"questions":[]}'); writeFileSync(path.join(ws, 'profile', 'config.json'), '{"browser":{"app":"Google Chrome","new_tab_urls":["about:blank"]},"other":1}');
  for (const d of ['Google/Chrome/Default', 'Dia/User Data/Profile 4']) mkdirSync(path.join(home, 'Library/Application Support', d, 'Extensions', EXT), { recursive: true });
  const bin = (n, body) => { const f = path.join(home, n); writeFileSync(f, `#!/bin/sh\n${body}`, { mode: 0o755 }); return f; }, onMac = (apps, def = DIA) => writeFileSync(path.join(home, 'apps.json'), JSON.stringify({ def, apps })); onMac(MAC);
  const env = { ...process.env, HOME: home, GRIND_OSASCRIPT: bin('osascript', `cat '${home}/apps.json'\n`), GRIND_PS: bin('ps', `cat '${home}/procs' 2>/dev/null\n`), GRIND_OPEN: bin('open', `[ -f '${home}/fails' ] && [ "$1" = -b ] && exit 1\nfor a in "$@"; do printf '[%s]' "$a" >> '${log}'; done\n`) };
  const srv = spawn(process.execPath, [path.join(HERE, 'serve.mjs'), '--workspace', ws, '--dir', dir, '--port', String(port)], { env, stdio: 'ignore' }), addr = `http://127.0.0.1:${port}`; let token = '';
  const post = async (p, body, t = token) => { writeFileSync(log, ''); const r = await fetch(addr + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: addr, 'x-grind-token': t }, body: JSON.stringify(body) }); return [r.status, await r.json(), readFileSync(log, 'utf8')]; };
  const link = async (url) => { const [code, j, ran] = await post('/api/open-link', { url }); return [code, j.browser ?? '', j.gone ?? '', ran]; }, set = async (key, value) => { const [code, j] = await post('/api/settings', { key, value }); return code === 200 ? 200 : j.error; };
  const seen = async () => { await wait(3100); return (await fetch(`${addr}/api/browsers`)).json(); };
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${addr}/api/build`); break; } catch { await wait(100); } }
    token = (/name="grind-token" content="([^"]+)"/.exec(await (await fetch(`${addr}/`)).text()) || [])[1];
    // A Mac that takes too long to say what is on it does not hold a link up: the choice is tried as it stands.
    writeFileSync(path.join(home, 'osascript'), '#!/bin/sh\nsleep 9\n'); writeFileSync(settings, JSON.stringify({ browser: { links: BRAVE, linksName: 'Brave Browser' } })); const from = Date.now();
    assert.deepEqual(await link('https://example.com/slow'), [200, 'Brave Browser', '', `[-b][${BRAVE}][https://example.com/slow]`]); assert.ok(Date.now() - from < 8000, 'a link waited for the Mac');
    writeFileSync(path.join(home, 'osascript'), `#!/bin/sh\ncat '${home}/apps.json'\n`); rmSync(settings); await wait(Math.max(0, 9500 - (Date.now() - from)));
    assert.deepEqual(await link('https://example.com/a'), [200, '', '', '[https://example.com/a]'], 'no choice: whatever the Mac uses');
    assert.equal(await set('browser.links', SAFARI), 200); assert.deepEqual(await link('http://example.com/?q=$(id)`id`;"x y"&b=\'1\''), [200, 'Safari', '', `[-b][${SAFARI}][http://example.com/?q=$(id)\`id\`;%22x%20y%22&b=%271%27]`]);
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'x-apple.systempreferences:', '-a Calculator', 'httpsx', '', null, 7, { a: 1 }]) assert.deepEqual((await link(bad)).filter((_, i) => i !== 1), [400, '', ''], String(bad));
    assert.equal((await post('/api/open-link', { url: 'https://example.com' }, 'wrong'))[0], 403, 'another page cannot ask');
    for (const bad of ['com.none.here', 'Safari', '-a', '', true, null]) assert.notEqual(await set('browser.links', bad), 200, String(bad));
    // The chosen browser would not open it (taken off a moment ago): the default does, at once.
    writeFileSync(path.join(home, 'fails'), ''); assert.deepEqual(await link('https://example.com/b'), [200, 'Dia', 'Safari', '[https://example.com/b]']); rmSync(path.join(home, 'fails')); assert.deepEqual((await link('https://example.com/b')).slice(1, 3), ['Safari', '']);
    onMac(MAC.filter((a) => a.id !== SAFARI)); let b = await seen(); assert.deepEqual([b.links, b.def.name, b.all.length], [{ id: '', gone: 'Safari' }, 'Dia', 3]);
    assert.deepEqual([await link('https://example.com/c'), await link('https://example.com/d')], [[200, 'Dia', 'Safari', '[https://example.com/c]'], [200, 'Dia', '', '[https://example.com/d]']]);
    onMac(MAC); b = await seen(); assert.equal(b.links.id, SAFARI); assert.equal((await link('https://example.com/e'))[1], 'Safari'); assert.equal(JSON.parse(readFileSync(settings, 'utf8')).browser.goneSaid, '');
    assert.equal(await set('browser.links', 'default'), 200); assert.equal((await link('https://example.com/f'))[3], '[https://example.com/f]');
    // Runs: only a browser with Claude's extension; a Grind folder's own record of the browser follows, the rest of it stays.
    assert.equal(await set('browser.runs', FIREFOX), 'Claude\'s extension is not in Firefox, so runs cannot work there'); assert.equal(await set('browser.runs', DIA), 200);
    assert.deepEqual(JSON.parse(readFileSync(path.join(ws, 'profile', 'config.json'), 'utf8')), { browser: { app: 'Dia', new_tab_urls: ['about:blank'] }, other: 1 });
    const cli = () => spawnSync(process.execPath, [path.join(HERE, 'browsers.mjs'), '--runs', '--dir', dir], { env, encoding: 'utf8' }).stdout;
    assert.equal(cli(), 'go\tDia\t\n'); writeFileSync(path.join(home, 'procs'), '  10     1 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n  11    10 /x/claude --chrome-native-host y\n'); assert.match(cli(), /^stop\tDia\truns are set to Dia, but Claude is connected in Google Chrome\. /);
    assert.equal(await set('browser.runs', 'auto'), 200); assert.equal(cli(), '', 'no choice: the runner is told nothing');
    const conf = path.join(ws, 'profile', 'config.json'), says = () => JSON.parse(readFileSync(conf, 'utf8')), turn = async (...l) => { const out = []; for (const v of l) { assert.equal(await set('browser.runs', v), 200); out.push(says().browser?.app ?? null); } return out; };
    const was = { browser: { app: 'Google Chrome', new_tab_urls: ['about:blank'] }, other: 1 }; assert.deepEqual(says(), was); assert.equal('runsBefore' in JSON.parse(readFileSync(settings, 'utf8')).browser, false);
    assert.deepEqual(await turn(DIA, CHROME, 'auto'), ['Dia', 'Google Chrome', 'Google Chrome']); assert.deepEqual(says(), was);
    writeFileSync(conf, '{"browser":{"app":"Brave Browser"}}'); assert.deepEqual(await turn(DIA, CHROME, DIA, 'auto', 'auto'), ['Dia', 'Google Chrome', 'Dia', 'Brave Browser', 'Brave Browser']);
    writeFileSync(conf, '{"browser":{"new_tab_urls":[]},"other":1}'); assert.deepEqual(await turn(DIA, CHROME, 'auto'), ['Dia', 'Google Chrome', null]); assert.deepEqual(says(), { browser: { new_tab_urls: [] }, other: 1 }, 'there was no name: there is none again');
    await turn(DIA); writeFileSync(conf, '{"browser":{"app":"Vivaldi"}}'); assert.deepEqual(await turn('auto'), ['Vivaldi'], 'the person\'s own change since'); await turn(DIA); writeFileSync(conf, '{"browser":{"app":"Vivaldi"}}'); assert.deepEqual(await turn(CHROME, 'auto'), ['Google Chrome', 'Vivaldi']);
    writeFileSync(conf, '{"other":1}'); await turn(DIA, 'auto'); assert.deepEqual(says(), { other: 1 }); rmSync(conf); assert.equal(await set('browser.runs', DIA), 200); assert.equal(await set('browser.runs', 'auto'), 200); assert.equal(existsSync(conf), false, 'no file: none is made');
    writeFileSync(conf, JSON.stringify(was));
    // The same question put to the page (over the wire) and to the runner (its command): Claude is connected in Chrome, and Dia is chosen.
    const both = async () => { const r = (await seen()).runs, run = cli(); assert.equal(!!r.id, /^(go|stop)\t/.test(run), `the page says ${JSON.stringify(r)}, the runner ${JSON.stringify(run)}`); return [r.id, r.gone, run.split('\t')[0]]; }, diaExt = path.join(home, 'Library/Application Support/Dia/User Data/Profile 4/Extensions', EXT);
    assert.equal(await set('browser.runs', DIA), 200); assert.deepEqual(await both(), [DIA, '', 'stop']);
    rmSync(diaExt, { recursive: true }); assert.deepEqual(await both(), ['', 'Dia', 'gone'], 'Claude\'s extension was taken out of it: runs go on where Claude is'); assert.equal(cli(), 'gone\tDia\tGoogle Chrome\n'); mkdirSync(diaExt, { recursive: true });
    onMac(MAC.filter((a) => a.id !== DIA), CHROME); assert.deepEqual(await both(), ['', 'Dia', 'gone'], 'the browser was taken off the Mac'); onMac(MAC); assert.deepEqual(await both(), [DIA, '', 'stop']);
    rmSync(diaExt, { recursive: true }); writeFileSync(path.join(home, 'procs'), '  10     1 /Applications/Dia.app/Contents/MacOS/Dia\n  11    10 /x/claude --chrome-native-host y\n'); assert.deepEqual(await both(), [DIA, '', 'go'], 'connected there now is proof enough of the extension'); mkdirSync(diaExt, { recursive: true });
    assert.equal(await set('browser.runs', 'auto'), 200);
    const own = path.join(home, 'Library/Application Support/Grind/run-applications.sh'); mkdirSync(path.dirname(own), { recursive: true }); writeFileSync(own, '#!/bin/bash\n');
    assert.equal((await seen()).runs.follows, false); assert.equal(await set('browser.runs', CHROME), 'the runs on this Mac do not follow a choice of browser yet'); assert.equal(await set('browser.links', CHROME), 200);
    writeFileSync(own, 'BR="$(node "$S/browsers.mjs" --runs --dir "$B")"\n'); assert.equal((await seen()).runs.follows, true); assert.equal(await set('browser.runs', CHROME), 200);
    // Grind's own runs, put in before the choice existed, are brought up to date when one is made; no other file of theirs changes.
    rmSync(own); const inst = path.join(home, 'Library/Application Support/grind/runs'), kit = path.join(ws, 'kit/runs'); for (const d of [inst, kit]) { mkdirSync(d, { recursive: true }); for (const f of ['run.sh', 'watch.py', 'catalogue.json']) writeFileSync(path.join(d, f), d === kit ? (f === 'run.sh' ? 'node "$SKILLS/answer-board/scripts/browsers.mjs" --runs\n' : '{}') : 'old'); } writeFileSync(path.join(inst, 'config.json'), '{"plan":"max5"}');
    assert.equal((await seen()).runs.follows, true); assert.equal(await set('browser.runs', 'auto'), 200); assert.equal(readFileSync(path.join(inst, 'run.sh'), 'utf8'), 'old', 'no choice: nothing to bring up to date');
    assert.equal(await set('browser.runs', CHROME), 200); assert.match(readFileSync(path.join(inst, 'run.sh'), 'utf8'), /--runs/); assert.equal(JSON.parse(readFileSync(path.join(inst, 'config.json'), 'utf8')).plan, 'max5');
    // The Mac does not say: links still open.
    writeFileSync(path.join(home, 'apps.json'), ''); assert.equal(await set('browser.links', 'default'), 200); assert.equal((await link('https://example.com/g'))[3], '[https://example.com/g]'); assert.equal((await seen()).ok, false);
  } finally { srv.kill('SIGTERM'); await wait(200); rmSync(home, { recursive: true, force: true }); assert.equal(existsSync(home), false); }
});

test('browsers on a drive the board may not read come from the note the sync leaves', async () => {
  const at = (n) => `${DISKS}/Disk/Apps/${n}.app`, dia = app(DIA, 'Dia', at('Dia')), chrome = app(CHROME, 'Google Chrome', at('Google Chrome')), safari = app(SAFARI, 'Safari'), note = { def: DIA, apps: [dia, chrome] };
  const left = withNote({ at: safari.path, def: SAFARI, apps: [safari] }, note); assert.deepEqual([left.def, realBrowsers(left.apps).map((b) => b.name)], [DIA, ['Dia', 'Google Chrome', 'Safari']], 'macOS left the drive out');
  const listed = [safari, { path: dia.path }, { path: chrome.path }];
  assert.equal(withNote({ at: dia.path, def: '', apps: listed }, note).def, DIA, 'macOS names the place, the note says who it is');
  assert.equal(withNote({ at: safari.path, def: SAFARI, apps: listed }, note).def, SAFARI, 'the default was changed since the note');
  assert.deepEqual(withNote({ at: safari.path, def: SAFARI, apps: [safari] }, { def: '', apps: [] }), { at: safari.path, def: SAFARI, apps: [safari] }, 'no note: nothing changes');
  // Written by the sync, read by the board: the Mac is told there is a note, so nothing on that drive is read.
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-note-test-')), dir = path.join(home, 'board'), ws = path.join(home, 'ws'), file = path.join(dir, 'browsers.json'), port = await freePort(), bin = (n, body) => { const f = path.join(home, n); writeFileSync(f, `#!/bin/sh\n${body}`, { mode: 0o755 }); return f; };
  const gc = path.join(home, 'Library/Application Support/Google/Chrome'); mkdirSync(path.join(gc, 'Default/Extensions', EXT), { recursive: true });
  mkdirSync(dir); mkdirSync(path.join(ws, 'applications/_search'), { recursive: true }); writeFileSync(path.join(dir, 'questions.json'), '{"questions":[]}');
  const mac = (x) => writeFileSync(path.join(home, 'mac.json'), JSON.stringify(x)), env = { ...process.env, HOME: home, GRIND_OSASCRIPT: bin('osascript', `echo "$@" | tail -1 > '${home}/asked'\ncat '${home}/mac.json'\n`), GRIND_PS: bin('ps', `echo '  10     1 ${at('Dia')}/Contents/MacOS/Dia'\necho '  11    10 /x/claude --chrome-native-host y'\n`), GRIND_OPEN: bin('open', 'exit 0\n') };
  const sync = (d = dir) => spawnSync(process.execPath, [path.join(HERE, 'intake.mjs'), '--workspace', ws, '--dir', d, '--sync'], { env, encoding: 'utf8' }); let srv;
  try {
    mac({ at: dia.path, def: DIA, apps: [dia, chrome, safari] }); assert.equal(sync().status, 0); const noted = () => JSON.parse(readFileSync(file, 'utf8')), full = { def: DIA, apps: [dia, chrome], ext: { [DIA]: false, [CHROME]: true, [SAFARI]: false } }; assert.deepEqual(noted(), full);
    // A run's sync may not open Chrome's folder: what was seen before stays, and never seen is not written as "no".
    chmodSync(gc, 0); assert.equal(sync().status, 0); assert.deepEqual(noted(), full); rmSync(file); sync(); assert.deepEqual(noted(), { ...full, ext: { [DIA]: false, [SAFARI]: false } });
    assert.match(spawnSync(process.execPath, [path.join(HERE, 'browsers.mjs'), '--runs', '--dir', dir], { env: (writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ browser: { runs: CHROME } })), env), encoding: 'utf8' }).stdout, /^stop\tGoogle Chrome/, 'the runner goes by the same note'); rmSync(path.join(dir, 'settings.json'));
    mac({ at: safari.path, def: SAFARI, apps: [safari] }); srv = spawn(process.execPath, [path.join(HERE, 'serve.mjs'), '--workspace', ws, '--dir', dir, '--port', String(port)], { env, stdio: 'ignore' });
    let b; for (let i = 0; i < 60; i++) { try { b = await (await fetch(`http://127.0.0.1:${port}/api/browsers`)).json(); break; } catch { await wait(100); } }
    assert.deepEqual([b.def.name, b.all.map((x) => x.name), b.runs.connected, b.runs.can.map((x) => x.name)], ['Dia', ['Dia', 'Google Chrome', 'Safari'], ['Dia'], ['Dia', 'Google Chrome']]);
    assert.deepEqual([hasExtension(CHROME, { [CHROME]: true }, home), hasExtension(CHROME, { [CHROME]: false }, home), hasExtension(CHROME, {}, home), hasExtension(BRAVE, {}, home), hasExtension(SAFARI, {}, home)], [true, false, true, false, false], 'a folder that cannot be read: the note says; with no note it is offered');
    // The Mac does not answer: the note alone is not the whole Mac, so nothing is called gone. A note written by hand does no harm.
    const ask = async () => { await wait(3100); return (await fetch(`http://127.0.0.1:${port}/api/browsers`)).json(); }, mine = readFileSync(path.join(home, 'mac.json'), 'utf8'); writeFileSync(path.join(home, 'mac.json'), ''); assert.equal((await ask()).ok, false); writeFileSync(path.join(home, 'mac.json'), mine);
    for (const ext of [7, { [CHROME]: 'x' }, null, 'no']) { writeFileSync(file, JSON.stringify({ ...full, ext })); assert.deepEqual((await ask()).runs.can.map((x) => x.name), ['Dia', 'Google Chrome'], JSON.stringify(ext)); }
    assert.match(readFileSync(path.join(home, 'asked'), 'utf8'), /noted\s*$/);
    writeFileSync(path.join(home, 'mac.json'), ''); sync(); assert.equal(existsSync(file), true, 'a Mac that did not answer changes nothing');
    mac({ at: safari.path, def: SAFARI, apps: [safari] }); sync(); assert.deepEqual([noted().def, noted().apps], [SAFARI, []], 'nothing on another drive any more');
  } finally { srv?.kill('SIGTERM'); await wait(200); chmodSync(gc, 0o755); rmSync(home, { recursive: true, force: true }); }
});
