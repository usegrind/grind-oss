import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { entriesFor, jobKey, namesJob, roleKey, likeIt } from './job-address.mjs';
import { postingState } from './posting-state.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ID = '11111111-1111-4111-8111-111111111111';
const WEB = {
  [`https://jobs.ashbyhq.com/acme/${ID}`]: [200, '{"organization":{"name":"Acme"},"posting":null}'],
  'https://jobs.ashbyhq.com/live/22222222-1111-4111-8111-111111111111': [200, '{"organization":{"name":"Live"},"posting":{"id":"x"}}'],
  'https://jobs.ashbyhq.com/nobody/33333333-1111-4111-8111-111111111111': [200, '{"organization":null,"posting":null}'],
  'https://boards-api.greenhouse.io/v1/boards/acme': [200, '{"name":"Acme"}'], 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/77': [200, '{"id":77}'],
  'https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Jobs/job/Here/Lead_R-1': [403, '{"errorCode":"S22"}'], 'https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Jobs/jobs': [200, '{"total":12}'],
  'https://busy.wd1.myworkdayjobs.com/wday/cxs/busy/Jobs/job/Here/Lead_R-1': [403, '<html>denied</html>'],
  'https://acme.example/jobs/filled': [200, '<script>var t="this job is closed"</script><h1>Sorry</h1><p>This position has been <b>filled</b>.</p>'],
  'https://acme.example/jobs/script': [200, '<script>var t="this job has expired"</script><div id="root"></div>'],
  'https://acme.example/jobs/live': [200, '<script type="application/ld+json">{"@type": "JobPosting"}</script>'], 'https://acme.example/jobs/no-entry': [403, 'go away'],
  'https://acme.example/jobs/past': [200, '{"@type":"JobPosting","validThrough":"2026-01-01T00:00"}'], 'https://acme.example/jobs/ahead': [200, '{"@type":"JobPosting","validThrough":"2999-01-01"}'],
};
// Pages of a job that is open, with a sentence that only sounds like the end of it (two of them seen on real postings).
const LIVE = '{"@type":"JobPosting","validThrough":"2999-01-01"}', ONLY_SOUNDS = ['Applications are reviewed until the position is filled.', 'Once the position is filled, we will close the advert.', 'Note that our summer internship applications are closed.', 'Salary depends on where the role is filled.',
  '<form>Report this job <label><input type="radio"> The job is expired</label><select><option>The position has been filled</option></select></form>', 'This position is closed to students.', 'Is this job closed? Tell us.', 'If this job is no longer available, write to us.'];
const SAYS_SO = ['This job is no longer available.', '<h1>Sorry</h1><p>This position has been <b>filled</b>.</p>', "We're sorry, but this vacancy has expired", '<div>No longer accepting applications</div>', 'Applications are now closed for this role.', '<h2>Job not found</h2>', 'The job you are looking for is no longer open.', 'Unfortunately, the role has already been filled.'];
for (const [i, s] of ONLY_SOUNDS.entries()) { WEB[`https://acme.example/sounds/${i}`] = [200, `<p>${s}</p>`]; WEB[`https://acme.example/sounds-live/${i}`] = [200, `<script type="application/ld+json">${LIVE}</script><p>${s}</p>`]; }
for (const [i, s] of SAYS_SO.entries()) { WEB[`https://acme.example/says/${i}`] = [200, `<p>Acme</p>${s}`]; WEB[`https://acme.example/says-apply/${i}`] = [200, `${s}<a href="/go"><span>Apply now</span></a>`]; WEB[`https://acme.example/says-live/${i}`] = [200, `<script type="application/ld+json">${LIVE}</script>${s}`]; }
Object.assign(WEB, { 'https://acme.example/jobs/404-live': [404, LIVE], 'https://api.smartrecruiters.com/v1/companies/acme/postings?limit=1': [200, '{"totalFound":3}'], 'https://api.smartrecruiters.com/v1/companies/nobody/postings?limit=1': [200, '{"totalFound":0}'],
  'https://shut.wd1.myworkdayjobs.com/wday/cxs/shut/Jobs/job/Here/Lead_R-1': [200, '{"jobPostingInfo":{"posted":true,"canApply":false}}'], 'https://shut.wd1.myworkdayjobs.com/wday/cxs/shut/Jobs/job/Here/Lead_R-2': [200, '{"jobPostingInfo":{"posted":false}}'], 'https://shut.wd1.myworkdayjobs.com/wday/cxs/shut/Jobs/job/Here/Lead_R-3': [200, '{"jobPostingInfo":{"posted":true,"canApply":true}}'] });
const MOVED = '{"total":1,"jobPostings":[{"title":"Lead","externalPath":"/job/There/Lead_R-2"}]}', EMPTY = '{"total":0,"jobPostings":[]}';
const answer = (u, init) => { const q = init?.body ? JSON.parse(init.body).searchText : ''; const [status, text] = q ? [200, q === 'R-2' ? MOVED : EMPTY] : WEB[u] || [404, 'not found']; return { status, url: u, text }; };

test('closed only with proof', async () => {
  const asked = [], get = async (u, init) => { asked.push(u); return answer(u, init); }, is = async (u) => { const r = await postingState(u, { get }); return r.state + (r.state === 'closed' ? (r.sure ? '!' : '?') : ''); };
  for (const [u, want] of [
    [`https://jobs.ashbyhq.com/acme/${ID}/application`, 'closed!'], ['https://jobs.ashbyhq.com/live/22222222-1111-4111-8111-111111111111', 'open'], ['https://jobs.ashbyhq.com/nobody/33333333-1111-4111-8111-111111111111', 'unknown'],
    ['https://job-boards.eu.greenhouse.io/acme/jobs/78', 'closed!'], ['https://boards.greenhouse.io/acme/jobs/77?gh_jid=77', 'open'], ['https://boards.greenhouse.io/nobody/jobs/78', 'unknown'],
    ['https://acme.wd1.myworkdayjobs.com/en-US/Jobs/details/Here/Lead_R-1', 'closed!'], ['https://busy.wd1.myworkdayjobs.com/Jobs/job/Here/Lead_R-1', 'unknown'], ['https://acme.wd1.myworkdayjobs.com/Jobs', 'unknown'], ['https://acme.wd1.myworkdayjobs.com/Jobs/job/Here/Lead_R-2', 'unknown'], ['https://acme.wd1.myworkdayjobs.com/Jobs/job/Here/Lead_R-1-1', 'closed!'],
    ['https://acme.example/jobs/filled', 'closed?'], ['https://acme.example/jobs/gone', 'closed?'], ['https://acme.example/jobs/script', 'unknown'], ['https://acme.example/jobs/live', 'open'], ['https://acme.example/jobs/no-entry', 'unknown'], ['https://acme.example/jobs/past', 'unknown'], ['https://acme.example/jobs/ahead', 'open'],
    ['(not on file)', 'unknown'], ['', 'unknown'],
  ]) assert.equal(await is(u), want, u);
  for (const i of ONLY_SOUNDS.keys()) { assert.equal(await is(`https://acme.example/sounds/${i}`), 'unknown', ONLY_SOUNDS[i]); assert.equal(await is(`https://acme.example/sounds-live/${i}`), 'open', ONLY_SOUNDS[i]); }
  for (const i of SAYS_SO.keys()) assert.deepEqual([await is(`https://acme.example/says/${i}`), await is(`https://acme.example/says-apply/${i}`), await is(`https://acme.example/says-live/${i}`)], ['closed?', 'unknown', 'unknown'], SAYS_SO[i]);
  for (const [u, want] of [['https://acme.example/jobs/404-live', 'unknown'], ['https://jobs.smartrecruiters.com/acme/123456789-lead', 'closed!'], ['https://jobs.smartrecruiters.com/nobody/123456789-lead', 'unknown'],
    ...[['1', 'closed?'], ['2', 'closed!'], ['3', 'open']].map(([n, w]) => [`https://shut.wd1.myworkdayjobs.com/Jobs/job/Here/Lead_R-${n}`, w])]) assert.equal(await is(u), want, u);
  asked.length = 0; for (const u of ['https://www.linkedin.com/jobs/view/1/', 'https://lnkd.in/x', 'https://uk.linkedin.com/jobs/view/2']) assert.equal(await is(u), 'unknown'); assert.deepEqual(asked, [], 'LinkedIn is never asked');
});

test('one job, one address', () => {
  const X = 'https://acme.example/careers/job', same = (a, b) => jobKey(a) === jobKey(b);
  for (const q of ['utm_source=x&utm_medium=y', 'gh_src=a', 'ref=b', 'lever-source=LinkedIn', 'fbclid=1', 'trackingId=z1&refId=q&trk=p2', 'lang=en', 'source=linkedin', 'ref=a%20b']) assert.ok(same(X, `${X}/?${q}`) && same(`${X}?ashby_jid=1&${q}`, `${X}?ashby_jid=1`), q);
  for (const q of ['ashby_jid', 'ats_id', 'q', 'vacancy', 'gh_jid', 'jobId', 'whatever', 'ref', 'source', 'src', 'refid']) assert.ok(!same(`${X}?${q}=1`, `${X}?${q}=2`), q);
  assert.ok(same(`${X}?a=1&b=2#apply`, `${X.toUpperCase()}?b=2&a=1`) && !same(`${X}#/job/1`, `${X}#/job/2`)); assert.deepEqual([jobKey(''), jobKey(undefined), jobKey('not on file')], ['', '', 'not on file']);
  const one = { title: 'One', posting_url: `${X}?vacancy=1` }, two = { title: 'Two', url: `${X}?vacancy=2` }, bare = { title: 'Lead', posting_url: 'https://acme.example/jobs' }, num = { title: 'x', posting_url: 'https://acme.example/jobs/77' }, find = (url, title, list = [null, {}, one, two, bare, num]) => entriesFor(list, { url, title });
  assert.deepEqual([find(`${X}?vacancy=2&utm_source=x`), find(`${X}?vacancy=3`), find(X, 'One'), find('https://acme.example/jobs?gh_jid=5', 'Other'), find('https://acme.example/jobs?gh_jid=5', 'lead'), find('https://acme.example/jobs/77?gh_jid=77'), find(''), find(undefined)], [[two], [], [], [], [bare], [num], [], []]);
  assert.deepEqual(find(X, 'One', [one]), [one]); assert.equal(entriesFor(undefined, one).length, 0);
  // A number at the end of the part before the "?" is the job's own: what follows only says how the visitor came. A number
  // earlier on can be the company's, and then "ref" may number the jobs.
  for (const w of ['ref', 'source', 'refId', 'src']) assert.ok(!same(`https://ats.example/48213/job?${w}=1001`, `https://ats.example/48213/job?${w}=1002`), w);
  assert.ok(same('https://acme.example/jobs/77?refId=a1b2', 'https://acme.example/jobs/77') && !same('https://acme.example/jobs/77?refId=a1b2&job=2', 'https://acme.example/jobs/77'));
  // Which addresses name one job, and which can list several. A role is always written down with its title.
  const C = 'https://small.example/careers';
  for (const u of ['https://x.example/jobs/77', 'https://x.example/j/8abCc3WDB5ef/', 'https://x.example/o/designer-40213', `${X}?ref=MED1`, `${X}?jobId=7`, `${C}#/job/1`, 'https://x.example/details/Lead_R-00123']) assert.ok(namesJob(u), u);
  for (const u of [C, `${C}/2026`, `${C}/jobs-2027?page=2`, `${C}?q=product%20designer&sort_by=2`, 'https://99designs.example/careers', `${C}/product-designer`, `${C}#open-roles`, '', undefined]) assert.ok(!namesJob(u), u);
  const key = (title, url = C) => roleKey({ company: 'Small', title, url }); assert.ok(key('Product Designer') !== key('Brand Designer') && key('Product Designer') === key('Product  designer!', `${C}/?utm_source=x`) && key('A', 'https://x.example/jobs/77') === key('a', 'https://x.example/jobs/77/?ref=x9') && key('A', 'https://x.example/jobs/77') !== key('B', 'https://x.example/jobs/77') && key('デザイナー') !== key('編集者')); assert.equal(key('A', ''), 'small|a');
  // Two titles at one address: the role's own, whatever the others say, and none in doubt.
  const E = (title, url, status) => ({ title, posting_url: url, status }), pd = E('Product Designer', C, 'held'), bd = E('Brand Designer', C, 'applied 2026-12-01'), N = 'https://x.example/jobs/77', long = E('Lead Designer (repost)', N, 'skipped'), lead = E('Lead Designer', N, 'held'), other = E('Principal (Other)', N, 'applied');
  assert.deepEqual([find(C, 'Product Designer', [bd, pd]), find(C, 'Product Designer', [bd]), find(C, 'Designer', [bd, pd]), find(`${C}#product-designer`, 'Product Designer', [pd]), find(C, 'Anything', [{ posting_url: C }])], [[pd], [], [], [pd], [{ posting_url: C }]]);
  assert.deepEqual([find(N, 'Lead Designer', [long, other, lead]), find(N, 'Lead Designer, London', [lead]), find(N, 'Staff Designer', [lead]), find(N, 'Staff Designer', [lead, other])], [[lead], [lead], [lead], []]);
  assert.deepEqual([find(N, 'Lead', [long, lead]), find(N, 'Lead Designer (repost)', [long, lead]), likeIt([long, other, lead], { url: N, title: lead.title })], [[], [long], [long]], 'the exact title first; two that say more are a doubt');
  // One job under two titles, at an address with no number: both are the entry there, unless another title is known.
  const ad = 'https://ads.example/acme/jobs/product-designer', only = E('Product Designer', ad, 'held'), says = (title, url = ad, list = [only]) => find(url, title, list).length;
  assert.deepEqual([says('Product Designer'), says('Product Designer (Remote)'), says('Product'), says('Brand Designer'), says('Product Designer (Remote)', `${ad}?refId=a1b2`), says('Product Designer (Remote)', ad, [only, E('Brand Designer', ad)]), says('Product Designer', `${ad}?refId=a1b2`, [only, E('Product Designer', ad)])], [1, 1, 1, 0, 1, 0, 2]);
  assert.deepEqual([find('https://acme.example/careers/2026?gh_jid=5', 'One', [E('Two', 'https://acme.example/careers/2026', 'held')]), find(`${N}?gh_jid=77`, 'Two', [lead]), find(`${N}?gh_jid=77`, 'Lead Designer, London', [lead])], [[], [], [lead]]);
});

test('the board: what is written, and when', () => {
  const D = mkdtempSync(path.join(os.tmpdir(), 'closed-postings-')), at = (...p) => path.join(D, ...p), put = (f, v) => writeFileSync(at(f), `${JSON.stringify(v, null, 2)}\n`), got = (f) => JSON.parse(readFileSync(at(f), 'utf8'));
  try {
    for (const d of ['board', 'home', 'applications/_search']) mkdirSync(at(d), { recursive: true });
    writeFileSync(at('web.mjs'), `const W = ${JSON.stringify(WEB)}; globalThis.fetch = async (u) => { const [s, t] = W[String(u)] || [404, 'not found']; return new Response(t, { status: s }); };`);
    const r = (title, url, more = {}) => ({ company: 'Acme', title, url, ...more }), old = { daysLeft: 1 }, created = '2026-01-01T10:00:00Z', gh = (n) => `https://boards.greenhouse.io/acme/jobs/${n}`;
    put('board/questions.json', { questions: [{ id: 'a', created, roles: [r('Gone', gh(78), old), r('Live', gh(77), old)] }, { id: 'b', created, roles: [r('Filled', 'https://acme.example/jobs/filled', old)] }, { id: 'c', created, roles: [r('Answered', gh(79), old)] },
      { id: 'd', created, roles: [r('Sent', gh(80), old), r('On LinkedIn', 'https://www.linkedin.com/jobs/view/9/', old), r('Not queued', gh(81), old)] }, { id: 'e', created, roles: [r('One', 'https://acme.example/jobs/?gh_jid=1', old)] }] });
    put('board/answers.json', { c: { value: 'Yes' } }); put('board/config.json', { queue: 'applications/_search/x-queue.json', queueList: 'roles' });
    const queue = { roles: [{ company: 'Acme', posting_url: gh(78), status: 'held: your answer', note: 'kept' }, { posting_url: gh(77), status: 'held' }, { posting_url: 'https://acme.example/jobs/filled/', status: 'held' }, { posting_url: gh(79), status: 'new' }, { posting_url: gh(80), status: 'applied 2026-01-02' }, { posting_url: 'https://acme.example/jobs/?gh_jid=2', status: 'held: another job' }, { posting_url: 'https://acme.example/jobs/?gh_jid=1', status: 'held' }] };
    put('applications/_search/x-queue.json', queue);
    const go = (...more) => { const x = spawnSync(process.execPath, ['--import', at('web.mjs'), path.join(HERE, 'closed-postings.mjs'), '--workspace', D, '--dir', 'board', ...more], { encoding: 'utf8', env: { ...process.env, HOME: at('home'), GRIND_POSTING_GAP: '0' } }); assert.equal(x.status, 0, x.stderr); return x.stdout; };
    const status = () => got('applications/_search/x-queue.json').roles.map((e) => e.status.split(':')[0]);

    assert.match(go(), /5 of 5 looked at: 1 open, 2 closed, 2 look gone .*\n {2}would close: Acme, Gone/); assert.equal(existsSync(at('board/postings.json')), false, 'look only: nothing is written'); assert.deepEqual(got('applications/_search/x-queue.json'), queue);
    go('--write'); assert.deepEqual(status(), ['expired', 'held', 'held', 'new', 'applied 2026-01-02', 'held', 'held'], 'the hiring system\'s word counts at once, a page\'s does not');
    const e = got('applications/_search/x-queue.json').roles[0]; assert.match(e.status, /^expired: the job is closed, \d{4}-\d\d-\d\d \(Greenhouse no longer lists/); assert.match(e.note, /^kept \| .*Status was: held: your answer$/);
    let p = got('board/postings.json'); assert.equal(p[`${gh(77)} live`].state, 'open'); assert.equal(p['https://acme.example/jobs/filled filled'].state, 'closed?'); assert.equal(p[`${gh(79)} answered`], undefined, 'an answered card is not asked about');
    assert.match(go('--write'), /0 of 5 looked at/, 'not again within the hour');
    for (const k of Object.keys(p)) p[k].at = new Date(Date.now() - 7 * 3600e3).toISOString(); put('board/postings.json', p);
    go('--write'); assert.deepEqual(status(), ['expired', 'held', 'expired', 'new', 'applied 2026-01-02', 'held', 'expired'], 'gone twice, hours apart; the other number on the same page is another job');
    assert.equal(got('applications/_search/x-queue.json').roles.length, queue.roles.length); assert.equal(got('board/postings.json')[`${gh(78)} gone`].state, 'closed');
    const days = (n) => new Date(Date.now() - n * 24 * 3600e3).toISOString(), web = (more) => writeFileSync(at('web.mjs'), `const W = ${JSON.stringify({ ...WEB, ...more })}; globalThis.fetch = async (u) => { const [s, t] = W[String(u)] || [404, 'not found']; return new Response(t, { status: s }); };`);
    const age = (n, only) => { const x = got('board/postings.json'); for (const k of Object.keys(x)) if (!only || k === only) { x[k].at = days(n); if (x[k].since) x[k].since = days(n); } put('board/postings.json', x); };
    age(4); assert.doesNotMatch(go('--write'), /boards\.green|Gone/); age(6); assert.doesNotMatch(go('--write'), / {2}closed: /); assert.equal(status()[0], 'expired');
    web({ 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/78': [200, '{"id":78}'] }); age(6, `${gh(78)} gone`); assert.match(go('--write'), /0 role\(s\) marked expired in the queue, 1 open again/);
    const b = got('applications/_search/x-queue.json').roles[0]; assert.equal(b.status, 'held: your answer'); assert.equal('status_before_closed' in b, false); assert.match(b.note, /the job is open again/); assert.equal(got('board/postings.json')[`${gh(78)} gone`].state, 'open');
    // Two jobs on one page, and a role with an ad on a job site as well as the company's own posting.
    const J = 'https://acme.example/careers/job', AD = 'https://ads.example/view/lead-1';
    web({ [`${J}?ashby_jid=1`]: [200, LIVE] }); rmSync(at('board/postings.json')); put('board/answers.json', {});
    put('applications/_search/x-queue.json', { roles: [null, { title: 'One', posting_url: `${J}?ashby_jid=1`, status: 'held' }, { title: 'Two', posting_url: `${J}?ashby_jid=2`, status: 'held' }, { title: 'Ad', url: AD, posting_url: gh(77), status: 'held' }, { title: 'Ad gone too', url: `${AD}2`, posting_url: gh(99), status: 'held' }] });
    put('board/questions.json', { questions: [{ id: 'f', created, roles: [r('Two', `${J}?ashby_jid=2`, old), r('Ad', AD, old), r('Ad gone too', `${AD}2`, old), r('Odd', 'https:// see notes', old), r('None', '', old)] }] });
    go('--write'); age(0.5); go('--write'); assert.deepEqual(got('applications/_search/x-queue.json').roles.slice(1).map((e) => e.status.split(':')[0]), ['held', 'expired', 'held', 'expired']);
    // Jobs numbered with a word that elsewhere only says where a visitor came from: the open one stays.
    const FEED = 'https://uni.example/rss/click.aspx', SHARED = 'https://small.example/careers', ALONE = 'https://other.example/careers', SLUG = 'https://other.example/careers/design-lead';
    const FILLED = '<h2>Product Designer</h2><p>Send your CV.</p><h2>Brand Designer</h2><p>This position has been filled.</p>', held = (title, posting_url) => ({ title, posting_url, status: 'held' });
    const board = (...roles) => { put('applications/_search/x-queue.json', { roles: roles.map(([t, u]) => held(t, u)) }); put('board/questions.json', { questions: [null, { id: 'g', created, roles: roles.map(([t, u]) => r(t, u, old)) }] }); rmSync(at('board/postings.json'), { force: true }); };
    const twice = () => { go('--write'); age(0.5); go('--write'); return status(); };
    web({ [`${FEED}?ref=MED1`]: [200, LIVE] }); board(['Chair', `${FEED}?ref=MED1`], ['Reader', `${FEED}?ref=SCI2`]); assert.deepEqual(twice(), ['held', 'expired']);
    // A careers page that lists several jobs says of one that it is filled: none is closed, whether the other is known here or
    // not. On the job's own page the same sentence counts, and a page that is gone closes both.
    web({ [SHARED]: [200, FILLED], [ALONE]: [200, FILLED], [SLUG]: [200, '<p>This position has been filled.</p>'], 'https://other.example/jobs/5': [200, '<p>This position has been filled.</p>'] });
    board(['Product Designer', SHARED], ['Brand Designer', SHARED], ['Product Designer', ALONE], ['Design Lead (London)', SLUG], ['Any', 'https://other.example/jobs/5']); assert.deepEqual(twice(), ['held', 'held', 'held', 'expired', 'expired']);
    web({}); board(['Product Designer', SHARED], ['Brand Designer', SHARED]); assert.deepEqual(twice(), ['expired', 'expired']);
    // A number that is not the job's own (the company's, a page of a list) says nothing of one job; the one at the end does.
    const FULL = [200, '<p>This position has been filled.</p>'], CO = 'https://jobs.example/company/48213'; web({ [`${CO}/jobs`]: FULL, 'https://small.example/careers/page/2': FULL, [`${CO}/jobs/991`]: FULL, [`${CO}/jobs/992/apply`]: FULL });
    board(['One', `${CO}/jobs`], ['Two', 'https://small.example/careers/page/2'], ['Three', `${CO}/jobs/991`], ['Four', `${CO}/jobs/992/apply`]); assert.deepEqual(twice(), ['held', 'held', 'expired', 'expired']);
    // Two jobs the address tells apart only by "ref", behind a company's number: the answer for one never closes the other.
    const REF = 'https://ats.example/48213/job?ref='; web({ [`${REF}1002`]: [200, LIVE] }); board(['Product Designer', `${REF}1001`], ['Brand Designer', `${REF}1002`]); assert.deepEqual(twice(), ['expired', 'held']);
    // A number after the "?" that is not the job's says nothing of one job.
    web({ 'https://small.example/jobs?clientkey=8F3A77C2': FULL, 'https://small.example/jobs?jobId=7': FULL }); board(['One', 'https://small.example/jobs?clientkey=8F3A77C2'], ['Two', 'https://small.example/jobs?jobId=7']); assert.deepEqual(twice(), ['held', 'expired']);
    // Somebody sets a wrongly closed role back: a page that looks gone has to be seen twice again.
    web({}); board(['Any', 'https://other.example/jobs/6']); assert.deepEqual(twice(), ['expired']); const undone = got('applications/_search/x-queue.json'); undone.roles[0].status = 'held'; put('applications/_search/x-queue.json', undone);
    age(1); go('--write'); assert.deepEqual(status(), ['held']); age(0.5); go('--write'); assert.deepEqual(status(), ['expired']);
    // The queue could not be read when the job was seen closed: it is marked there once the queue is back.
    web({}); board(['Any', gh(78)]); const kept = got('applications/_search/x-queue.json'); rmSync(at('applications/_search/x-queue.json')); go('--write'); assert.equal(got('board/postings.json')[`${gh(78)} any`].state, 'closed');
    put('applications/_search/x-queue.json', kept); age(1); assert.match(go('--write'), /closed: Acme, Any/); assert.deepEqual(status(), ['expired']); age(1); assert.match(go('--write'), /0 of 1 looked at/);
    writeFileSync(at('web.mjs'), "import { appendFileSync } from 'node:fs'; globalThis.fetch = async (u) => { appendFileSync(process.env.ASKED, u + '\\n'); return new Response('{\"id\":77}', { status: 200 }); };"); process.env.ASKED = at('once.txt');
    put('applications/_search/x-queue.json', { roles: [held('Any', gh(77))] }); put('board/questions.json', { questions: [{ id: 'h', created, roles: [r('Any', gh(77), old), r('Any (Remote)', gh(77), old)] }] }); go('--write'); assert.equal(readFileSync(at('once.txt'), 'utf8').trim().split('\n').length, 1);
    board(['Product Designer', SHARED], ['Brand Designer', SHARED]); web({}); twice();
    put('board/answers.json', { g: { value: 'Yes' } }); web({ [SHARED]: [200, LIVE] }); age(6); go('--write'); assert.deepEqual(status(), ['held', 'held']); age(6); assert.match(go('--write'), /0 of 0 looked at/, 'an answered card of an open role is not asked about');
    // Files that are empty or cut short: nothing is written that a later look could not put right.
    web({}); board(['Any', gh(78)]); for (const f of ['answers', 'postings', 'config']) writeFileSync(at(`board/${f}.json`), 'null'); writeFileSync(at('applications/_search/x-queue.json'), '[{"title": "An'); go('--write');
    put('board/config.json', { queue: 'applications/_search/x-queue.json', queueList: 'roles' }); assert.match(go('--write'), /could not be read, so nothing was written/); put('applications/_search/x-queue.json', { roles: [held('Any', gh(78))] }); go('--write'); assert.deepEqual(status(), ['expired']);
    writeFileSync(at('web.mjs'), "import { appendFileSync } from 'node:fs'; globalThis.setTimeout = ((real) => (f, ms, ...a) => real(f, Math.min(ms, 5), ...a))(setTimeout); globalThis.fetch = async (u) => { appendFileSync(process.env.ASKED, u + '\\n'); throw new Error('no network'); };");
    process.env.ASKED = at('asked.txt'); put('board/questions.json', { questions: [{ id: 'z', created, roles: [1, 2, 3, 4, 5].map((n) => r(`Job ${n}`, gh(90 + n), old)) }] }); rmSync(at('board/postings.json'));
    assert.match(go('--write'), /2 of 5 looked at: 0 open, 0 closed, 0 look gone .*, 2 could not be told/); assert.deepEqual([...new Set(readFileSync(at('asked.txt'), 'utf8').match(/jobs\/\d+/g))], ['jobs/91', 'jobs/92']);
    rmSync(at('applications/_search/x-queue.json')); rmSync(at('board/postings.json')); go('--write'); rmSync(at('board/questions.json')); assert.match(go('--write'), /no board here/);
  } finally { rmSync(D, { recursive: true, force: true }); }
});
