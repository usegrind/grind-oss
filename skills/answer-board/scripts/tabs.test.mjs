// node --test scripts/tabs.test.mjs : "Open the tab" finds the tab a run left for a role, and never guesses between two.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jobId, parts, pickTab, score } from './tabs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const WD = 'https://acme.wd1.myworkdayjobs.com/Acme/job/Atlantis/Garden-Tools-Designer_JR100001', WD2 = 'https://acme.wd1.myworkdayjobs.com/Acme/job/Atlantis/Kitchen-Tools-Designer_JR100002';
const SIGNIN = 'https://acme.wd1.myworkdayjobs.com/en-US/Acme/login?redirect=%2Fen-US%2FAcme%2Fjob%2FAtlantis%2FGarden-Tools-Designer_JR100001';
const GH = 'https://acme.com/careers?gh_jid=4012345', GH2 = 'https://acme.com/careers?gh_jid=4019999', LEVER = 'https://jobs.lever.co/acme/0a1b2c3d-1111-4222-8333-444455556666';
const tabs = (...urls) => urls.map((url, i) => ({ window: 'w1', index: i + 1, url })), at = (list, url) => pickTab(tabs(...list), url)?.index ?? null;

test('the posting id is read from its address, and a title is not an id', () => {
  const id = (u) => jobId(parts(u));
  assert.deepEqual([id(WD), id('https://x.wd3.myworkdayjobs.com/S/job/Shed-Designer---Atlantis_R-100004'), id('https://acme.example/jobs/12/40000005/en_US'), id(LEVER), id('https://acme.com/careers/senior-product-designer')],
    ['jr100001', 'r-100004', '40000005', '0a1b2c3d-1111-4222-8333-444455556666', '']);
  assert.equal(parts('javascript:alert(1)'), null); assert.equal(at([WD], 'file:///etc/passwd'), null);
});
test('how well a tab answers for a posting', () => {
  for (const [tab, posting, want, why] of [
    [`${WD}#apply`, WD, 4, 'fragment'], [`${WD}/`, WD, 4, 'last slash'], [WD.replace('.com/Acme', '.com/en-US/Acme'), WD, 4, 'language prefix'], [`${GH}&gh_src=x1`, GH, 4, 'a tracking word in the query'],
    [`${WD}/apply/applyManually`, WD, 3, 'its form'], [`${LEVER}/apply`, LEVER, 3, 'its form'], ['https://acme.com/careers/apply?gh_jid=4012345', GH, 3, 'its form, told apart by the query'],
    [SIGNIN, WD, 2, 'a sign-in that leads back'], ['https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345', 'https://job-boards.greenhouse.io/acme/jobs/4012345', 2, 'Greenhouse\'s embedded form'],
    ['https://job-boards.greenhouse.io/acme/jobs/4012345', 'https://boards.greenhouse.io/acme/jobs/4012345', 4, 'Greenhouse\'s two names'],
    ['https://apply.acme.example/form?req=40123456', 'https://careers.acme.example/jobs/40123456', 1, 'the same site, another part, its long id'],
    [GH2, GH, 0, 'another role on the same page'], [WD.replace('acme.wd1', 'other.wd1'), WD.replace('JR100001', '25'), 0, 'another company\'s board'], ['https://other.bamboohr.com/careers/2512', 'https://acme.bamboohr.com/careers/2512', 0, 'a short number on another company\'s board'],
    ['https://acme.com/jobs/41234567', 'https://acme.com/jobs/1234', 0, 'an id inside a longer one'], ['https://jobs.lever.co/acme-corp/abc', 'https://jobs.lever.co/acme', 0, 'a name inside a longer one'],
  ]) assert.equal(score(tab, posting), want, why);
});
test('each role finds its own tab, and two unclear tabs are never guessed between', () => {
  const two = ['chrome://newtab/', `${WD2}/apply`, SIGNIN];
  assert.deepEqual([at(two, WD), at(two, WD2)], [3, 2], 'two roles at one company');
  assert.equal(at([`${WD}/apply`, WD], WD), 2, 'the posting beats a page under it');
  assert.deepEqual([at([GH2, GH], GH), at([GH2], GH)], [2, null]);
  assert.equal(at(['https://acme.wd1.myworkdayjobs.com/en-US/Acme/userHome'], WD), 1, 'the only tab in that corner of the site');
  assert.equal(at(['https://acme.wd1.myworkdayjobs.com/en-US/Acme/userHome', 'https://acme.wd1.myworkdayjobs.com/en-US/Acme/login'], WD), null);
  assert.equal(at([], WD), null);
  // Only the other role's tab is open: it is not this role's, wherever the postings are (an id, a long id, a short word).
  for (const [other, mine] of [['https://job-boards.greenhouse.io/acme/jobs/4012345', 'https://job-boards.greenhouse.io/acme/jobs/4099999'], [LEVER, LEVER.replace('6666', '7777')], [WD2, WD], ['https://apply.workable.com/acme/j/0A1B2C3D4E', 'https://apply.workable.com/acme/j/5F6A7B8C9D/'], ['https://acme.com/careers/staff-designer', 'https://acme.com/careers/senior-designer'],
    ['https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345', 'https://boards.greenhouse.io/embed/job_app?for=acme&token=4099999'], ['https://acme.com/o?opportunityId=4012345', 'https://acme.com/o?opportunityId=4099999']]) {
    assert.equal(at([other], mine), null, mine); assert.equal(at([`${other.split('?')[0]}/apply${new URL(other).search}`], mine), null, `${mine}, its form`); assert.equal(at([other, mine], mine), 2, mine);
  }
  assert.equal(at([SIGNIN], WD2), null, 'the other role\'s sign-in'); assert.equal(at([SIGNIN], WD), 1); assert.equal(at([`${WD}/login`], WD2), null);
  for (const [list, job] of [['https://job-boards.greenhouse.io/acme', 'https://job-boards.greenhouse.io/acme/jobs/4012345'], ['https://jobs.acme.com/jobs/', 'https://jobs.acme.com/jobs/view/4012345678/'], ['https://acme.com/careers/search?q=design', 'https://acme.com/careers/search/senior-designer']])
    assert.equal(at([list], job), null, `a list of jobs was taken for the job: ${list}`);
});
test('a card that points at a web search takes only a tab with the same search', () => {
  for (const page of ['jobsearch', 'job-search', 'search-jobs', 'openings', 'positions']) {   // a search, under any name: the same words or none, never other words
    const u = (q) => `https://careers.acme.example/${page}${q ? `?q=${q}` : ''}`; assert.equal(at([u('nurse')], u('product+designer')), null, page); assert.equal(at([u('nurse'), u('product+designer')], u('product+designer')), 2, page);
  }
  const g = (q) => `https://www.google.com/search?q=${q}`, card = g('Acme+UX+Lead');
  assert.equal(at([g('weather+tomorrow')], card), null);
  assert.equal(at([g('weather+tomorrow'), `${g('acme%20ux%20lead')}&sourceid=chrome`], card), 2);
  assert.equal(at(['https://www.google.com/search'], card), null);
  assert.equal(score('https://jobs.example/roles?search=design&gh_jid=4012345', 'https://jobs.example/roles?gh_jid=4012345&search=product'), 4, 'an id decides, not the words');
  for (const other of ['https://www.google.com/maps/search/Acme+UX+Lead', 'https://www.google.com/travel/flights/search?q=Acme+UX+Lead', 'https://www.google.com/sorry/index?continue=https://www.google.com/search?q=Acme%2BUX%2BLead']) assert.equal(at([other], card), null, other);
  assert.equal(at(['https://www.example.com/careers/senior-designer'], 'https://www.example.com/careers/senior-designer?q=design'), 1, 'a posting finds its tab when the site dropped the search word');
});
// A made-up Mac: which browsers are on it, which are open, which Claude is connected in, and the tabs in each.
const CHROME = 'com.google.Chrome', DIA = 'company.thebrowser.dia', BRAVE = 'com.brave.Browser', FIREFOX = 'org.mozilla.firefox', SAFARI = 'com.apple.Safari', APP = { [CHROME]: 'Google Chrome', [DIA]: 'Dia', [BRAVE]: 'Brave Browser', [FIREFOX]: 'Firefox', [SAFARI]: 'Safari' };
test('the board goes to the role asked for, in the browser the runs use, opens the posting in the person\'s own when no tab is there, and only for a role on that card', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'grind-tabs-test-')), dir = path.join(home, 'board'), ws = path.join(home, 'ws'), log = path.join(home, 'log'), port = await freePort();
  mkdirSync(dir); mkdirSync(path.join(ws, 'profile'), { recursive: true }); writeFileSync(log, '');
  const bin = (n, body) => { const f = path.join(home, n); writeFileSync(f, `#!/bin/sh\n${body}`, { mode: 0o755 }); return f; }, conf = (o) => writeFileSync(path.join(ws, 'profile', 'config.json'), JSON.stringify(o)), choose = (browser) => writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ browser }));
  const mac = ({ def = SAFARI, here = [CHROME, SAFARI], running = [CHROME], connected = [], tabs: t = {}, refuse = [] }) => {
    writeFileSync(path.join(home, 'apps.json'), JSON.stringify({ def, apps: here.map((id) => ({ id, name: APP[id], path: `/Applications/${APP[id]}.app`, html: true })) }));
    const exe = (id) => `/Applications/${APP[id]}.app/Contents/MacOS/${APP[id]}`;
    writeFileSync(path.join(home, 'procs'), ['    1     0 /sbin/launchd', ...running.map((id, i) => `  ${100 + i}     1 ${exe(id)}`), ...connected.map((id, i) => `  ${200 + i}   ${100 + running.indexOf(id)} /Applications/Claude.app/Contents/Helpers/chrome-native-host chrome-extension://x/`)].join('\n'));
    for (const id of Object.keys(APP)) { writeFileSync(path.join(home, `tabs-${id}`), t[id] || ''); rmSync(path.join(home, `refuse-${id}`), { force: true }); if (refuse.includes(id)) writeFileSync(path.join(home, `refuse-${id}`), ''); }
  };
  const osa = bin('osascript', `if [ "$1" = -l ]; then cat '${home}/apps.json'; exit; fi
id=$(printf %s "$2" | sed -n 's/.*tell application id "\\([^"]*\\)".*/\\1/p' | head -1)
if [ $# -gt 2 ]; then echo "front $id $3 $4" >> '${log}'; elif [ -f "${home}/refuse-$id" ]; then echo 'Not allowed to send Apple events (-1743)' >&2; exit 1; else echo "asked $id" >> '${log}'; cat "${home}/tabs-$id"; fi\n`), open = bin('open', `echo "open $*" >> '${log}'\n`), ps = bin('ps', `cat '${home}/procs'\n`);
  const card = (id, roles, more = {}) => ({ id, text: 'Finish it', type: 'single', options: ['Done'], group: 'At your desk', status: 'open', roles: roles.map((url, i) => ({ company: 'Acme', title: `Role ${i + 1}`, url })), ...more });
  const LI = 'https://www.linkedin.com/jobs/view/4012345678', WEB = `7\t1\tchrome://newtab/\n7\t2\t${WD2}/apply\n9\t1\t${SIGNIN}\n`;
  writeFileSync(path.join(dir, 'questions.json'), JSON.stringify({ questions: [card('manual-two', [WD, WD2, GH]), card('manual-open', [WD], { open: 'https://screening.example/acme' }), card('manual-li', [LI]), card('manual-li-dot', [LI.replace('.com/', '.com./')]), card('manual-li-short', ['https://lnkd.in/aB3'])] })); conf({}); choose({});
  mac({ tabs: { [CHROME]: WEB } });
  const srv = spawn(process.execPath, [path.join(HERE, 'serve.mjs'), '--workspace', ws, '--dir', dir, '--port', String(port)], { env: { ...process.env, HOME: home, GRIND_OSASCRIPT: osa, GRIND_OPEN: open, GRIND_PS: ps }, stdio: 'ignore' }), addr = `http://127.0.0.1:${port}`; let token = '';
  const go = async (body, t = token) => { writeFileSync(log, ''); const r = await fetch(`${addr}/api/open-tab`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: addr, 'x-grind-token': t }, body: JSON.stringify(body) }); const j = await r.json(); return [r.status, j.found ?? j.error, readFileSync(log, 'utf8').trim().split('\n').filter((l) => !l.startsWith('asked')).join('\n'), j.browser]; };
  const asked = () => readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('asked')).map((l) => l.slice(6)), again = async (m) => { mac(m); await fetch(`${addr}/api/browsers`); await wait(3100); await fetch(`${addr}/api/browsers`); };   // what is on the Mac is kept for a few seconds
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${addr}/api/build`); break; } catch { await wait(100); } }
    token = (/name="grind-token" content="([^"]+)"/.exec(await (await fetch(`${addr}/`)).text()) || [])[1];
    assert.deepEqual(await go({ card: 'manual-two', role: WD2 }), [200, true, `front ${CHROME} 7 2`, 'Google Chrome']);
    assert.deepEqual(await go({ card: 'manual-two', role: WD }), [200, true, `front ${CHROME} 9 1`, 'Google Chrome']);
    assert.deepEqual(await go({ card: 'manual-two', role: GH }), [200, false, `open ${GH}`, 'Safari'], 'no tab: the Mac\'s default');
    assert.deepEqual(await go({ card: 'manual-two' }), [200, true, `front ${CHROME} 9 1`, 'Google Chrome'], 'no role named: the first');
    assert.deepEqual(await go({ card: 'manual-open' }), [200, false, 'open https://screening.example/acme', 'Safari'], 'the card\'s own page wins');
    assert.deepEqual([await go({ card: 'manual-li' }), asked()], [[200, false, `open ${LI}`, 'Safari'], []], 'LinkedIn: the person\'s own browser, and no browser is looked into');
    assert.deepEqual([await go({ card: 'manual-li-dot' }), asked(), await go({ card: 'manual-li-short' }), asked()], [[200, false, `open ${LI.replace('.com/', '.com./')}`, 'Safari'], [], [200, false, 'open https://lnkd.in/aB3', 'Safari'], []], 'with a last dot, and its short links: LinkedIn all the same');
    assert.equal((await go({ card: 'manual-two', role: 'https://elsewhere.example/' }))[0], 400, 'only an address on that card');
    assert.equal((await go({ card: 'nope', role: WD }))[0], 400); assert.equal((await go({ card: 'manual-two' }, 'wrong'))[0], 403);
    // The person's own choice is used only when no run left a tab.
    choose({ links: BRAVE }); await again({ here: [CHROME, BRAVE, SAFARI], tabs: { [CHROME]: WEB } });
    assert.deepEqual(await go({ card: 'manual-two', role: WD2 }), [200, true, `front ${CHROME} 7 2`, 'Google Chrome']);
    assert.deepEqual(await go({ card: 'manual-two', role: GH }), [200, false, `open -b ${BRAVE} ${GH}`, 'Brave Browser']);
    choose({}); await again({ def: DIA, here: [CHROME, DIA], running: [DIA], connected: [DIA], tabs: { [DIA]: WEB, [CHROME]: WEB } });
    assert.deepEqual([await go({ card: 'manual-two', role: WD2 }), asked()], [[200, true, `front ${DIA} 7 2`, 'Dia'], [DIA]]);
    assert.deepEqual([await go({ card: 'manual-two', role: GH }), asked()], [[200, false, `open ${GH}`, 'Dia'], [DIA]]);
    conf({ browser: { app: 'Brave Browser' } }); await again({ here: [BRAVE, DIA], running: [BRAVE, DIA], connected: [DIA], refuse: [DIA], tabs: { [BRAVE]: WEB } });
    assert.deepEqual(await go({ card: 'manual-two', role: WD2 }), [200, true, `front ${BRAVE} 7 2`, 'Brave Browser']);
    const no = await go({ card: 'manual-two', role: GH }); assert.equal(no[0], 500); assert.match(no[1], /control Dia yet.*Privacy & Security, Automation/);
    conf({ browser: { app: 'x"; do shell script "id' } }); await again({ here: [FIREFOX], def: FIREFOX, running: [FIREFOX] }); assert.deepEqual([await go({ card: 'manual-two', role: WD2 }), asked()], [[200, false, `open ${WD2}`, 'Firefox'], []], 'a name that is not a browser here is never asked');
  } finally { srv.kill('SIGTERM'); await wait(200); rmSync(home, { recursive: true, force: true }); }
});
