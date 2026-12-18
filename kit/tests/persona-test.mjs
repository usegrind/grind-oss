#!/usr/bin/env node
// Sealed persona test: a made-up product designer is onboarded from fixture answers in a throwaway workspace, with
// HOME pointed at a throwaway folder, no network, no browser and no sends. It proves the two-tier gate, the question
// pace, the leads send gate, the installer's refusal to overwrite, and that no outside data leaks in.
//
//   node kit/tests/persona-test.mjs [--root <kit tree>] [--persona product-designer] [--terms <file>]
//        [--scan outputs|all] [--keep]
//
// --root: the tree holding kit/, scripts/coverage.mjs and skills/ (default: this repo or kit tree).
// --terms: a file of terms that must appear nowhere (one per line; "re:<regex>" for a regex, "cs:<text>" for
//   case-sensitive text; # comments). It is
//   built outside the tree by whoever runs the test and is never committed here.
// --scan outputs (default): the leak scan reads the persona's own files, HOME and every captured output.
//   --scan all: also every method file copied into the sealed workspace (for a cleaned tree).
// Exits 0 when every check passes, 1 otherwise. Prints one line per check.

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const root = path.resolve(opt('--root') || path.join(here, '..', '..'));
const persona = opt('--persona') || 'product-designer';
const scanAll = opt('--scan') === 'all';
const CANARY = /K7Q2/i;

const tmp = mkdtempSync(path.join(os.tmpdir(), 'kit-persona-'));
const ws = path.join(tmp, 'workspace');
const home = path.join(tmp, 'home');
mkdirSync(path.join(ws, 'scripts'), { recursive: true });
mkdirSync(home, { recursive: true });
cpSync(path.join(root, 'kit'), path.join(ws, 'kit'), { recursive: true, filter: (s) => !/[\\/]kit[\\/](build-kit\.mjs|scan-allow\.json)$/.test(s) }); // build-only files, never shipped
cpSync(path.join(root, 'scripts', 'coverage.mjs'), path.join(ws, 'scripts', 'coverage.mjs'));
cpSync(path.join(root, 'skills'), path.join(ws, 'skills'), { recursive: true, filter: (s) => !/node_modules/.test(s) });
// The kit's own versions of owner files: in this repo they sit in kit/overlay/ (laid over the tree the way the build
// does); in a built tree they are already in place (resume/pay-check.mjs is copied in, as the build ships it).
const overlay = path.join(root, 'kit', 'overlay');
if (existsSync(overlay)) {
  cpSync(overlay, ws, { recursive: true });
  if (existsSync(path.join(overlay, 'skills', 'resume-sensei'))) rmSync(path.join(ws, 'skills', 'job-applications', 'resume-sensei'), { recursive: true, force: true });
} else if (existsSync(path.join(root, 'resume', 'pay-check.mjs'))) cpSync(path.join(root, 'resume', 'pay-check.mjs'), path.join(ws, 'resume', 'pay-check.mjs'));
const methodFiles = new Set();
const walk = (d, out = []) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p, out); else out.push(p); } return out; };
for (const f of walk(ws)) methodFiles.add(f);

// Sealed environment: own HOME, no proxies, no browser; a fake "open" and "osascript" so nothing reaches the desktop.
const fakebin = path.join(tmp, 'bin');
mkdirSync(fakebin);
writeFileSync(path.join(fakebin, 'osascript'), '#!/bin/sh\nprintf "%s\\n" "$2" >> "$TMPDIR/osascript.log"\necho "sealed test: no browser" >&2\nexit 1\n', { mode: 0o755 });
// The tab cleaner asks only a browser that is open. In here Brave is, and no other program.
writeFileSync(path.join(fakebin, 'pgrep'), '#!/bin/sh\nfor last; do :; done\n[ "$last" = "Brave Browser" ]\n', { mode: 0o755 });
for (const b of ['open', 'curl']) writeFileSync(path.join(fakebin, b), '#!/bin/sh\necho "sealed test: $0 blocked" >&2\nexit 97\n', { mode: 0o755 });
const env = { PATH: `${fakebin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, TMPDIR: tmp, LANG: 'en_US.UTF-8', NO_PROXY: '*', HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9' };
const outputs = [];
const run = (cmd, argv) => { const r = spawnSync(cmd, argv, { cwd: ws, env, encoding: 'utf8' }); outputs.push(`$ ${cmd === process.execPath ? 'node' : cmd} ${argv.join(' ')}\n${r.stdout}${r.stderr}`); return r; };
const node = (script, ...a) => run(process.execPath, [path.join(ws, script), ...a]);
const gate = (action) => node('kit/gate/gate.mjs', '--workspace', ws, '--action', action, '--json');
const onboard = (...a) => node('kit/onboarding/onboard.mjs', '--workspace', ws, ...a);
const answers = (stage) => onboard('--answers', path.join(ws, 'kit', 'tests', 'personas', persona, `answers-${stage}.json`));

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${String(detail).trim().split('\n').slice(0, 6).join('\n      ')}` : ''}`); if (!ok) failed++; };
const allowed = (action) => { const r = gate(action); return r.status === 0; };
const gateStates = () => Object.fromEntries(['search', 'draft', 'submit', 'send', 'auto-submit'].map((a) => [a, allowed(a)]));
const expectGates = (label, want) => { const got = gateStates(); check(`${label}: gate ${JSON.stringify(want)}`, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`); };

// 0. No workspace yet: the gate fails closed.
check('gate fails closed before onboarding', gate('search').status === 2);

// 1. Onboarding starts the workspace; a second --init is refused.
let r = onboard('--init');
check('onboard --init', r.status === 0, r.stderr || r.stdout);
r = onboard('--init');
check('onboard --init refuses an existing profile', r.status === 1, r.stdout + r.stderr);
const cov = JSON.parse(readFileSync(path.join(ws, 'profile', 'coverage.json'), 'utf8'));
check('coverage.json has 63 areas, every personal one unknown', Object.keys(cov.areas).length === 63 && Object.values(cov.areas).every((a) => (a.kind === 'M') === (a.status === 'complete')));
r = node('scripts/coverage.mjs', '--json');
check('npm run coverage reads the new workspace with no shape problems', r.status === 0 && JSON.parse(r.stdout).problems.length === 0, r.stdout + r.stderr);

// 2. Before tier 1: nothing runs; the missing questions go to the top of today's questions.
expectGates('before tier 1', { search: false, draft: false, submit: false, send: false, 'auto-submit': false });
const today = new Date().toLocaleDateString('en-CA');
const qfile = path.join(ws, 'applications', '_search', `${today}-questions.md`);
writeFileSync(qfile, '# Questions for today\n\n- an older question\n');
node('kit/gate/gate.mjs', '--workspace', ws, '--action', 'search', '--write-questions');
node('kit/gate/gate.mjs', '--workspace', ws, '--action', 'search', '--write-questions');
const qtext = readFileSync(qfile, 'utf8');
check('blocked gate writes its questions at the top, once', qtext.startsWith('<!-- gate:start -->') && (qtext.match(/gate:start/g) || []).length === 1 && /\*\*A1\*\*/.test(qtext) && /\*\*D7\*\*/.test(qtext) && qtext.includes('an older question'));

// 3. Pace: gate questions first; steady 3, fewer 1, more is a longer catch-up.
const nextIds = (pace) => [...(onboard('--next', '--pace', pace, '--dry').stdout.matchAll(/^\s{2}([A-J]\d{1,2})\s/gm))].map((m) => m[1]);
const steady = nextIds('steady');
check('pace steady: 3 questions, gate (tier 1) questions first', steady.length === 3 && steady.every((id) => ['A1', 'A2', 'A3', 'B1', 'D1', 'D7'].includes(id)), steady.join(','));
check('pace fewer: 1 question', nextIds('fewer').length === 1);
check('pace more: a catch-up session (more than 3)', nextIds('more').length > 3);

// 4. Tier 1 answered: search and drafts run; nothing is submitted or sent.
r = answers('tier1');
check('tier 1 answers recorded', r.status === 0, r.stderr);
expectGates('after tier 1', { search: true, draft: true, submit: false, send: false, 'auto-submit': false });
// pay-check and russian-roulette have no built-in values: before the person sets them, they refuse and say what to answer.
const offline = path.join(tmp, 'offline.mjs');
writeFileSync(offline, "globalThis.fetch = async () => { throw new Error('offline (sealed test)'); };\n");
const pay = (...a) => run(process.execPath, ['--import', offline, path.join(ws, 'resume', 'pay-check.mjs'), ...a]);
const deal = (...a) => node('skills/job-applications/scripts/russian-roulette.mjs', '--workspace', ws, ...a);
const payCode = readFileSync(path.join(ws, 'resume', 'pay-check.mjs'), 'utf8');
check('pay-check ships with no built-in floor (no figure of 1,000 or more in its code)', !/\b\d{1,3}(?:,?\d{3})+\b/.test(payCode.replace(/^\s*\/\/.*$/gm, '').replace(/15000/, '')) && !/DEFAULT_FLOORS/.test(payCode));
r = pay('50000', 'EUR', '--mode', 'anywhere');
check('pay-check refuses before any floor is set (exit 3, says to answer D8)', r.status === 3 && /No pay floor is set/.test(r.stderr) && /D8/.test(r.stderr), r.stdout + r.stderr);
r = deal('--family', 'general', '--role', 'acme-designer');
check('russian-roulette refuses before a CV method is set (exit 3, points to resume-sensei)', r.status === 3 && /resume-sensei/.test(r.stderr), r.stdout + r.stderr);
const cfg1 = JSON.parse(readFileSync(path.join(ws, 'profile', 'config.json'), 'utf8'));
check('search filters come from the persona\'s own titles', /senior product designer/.test(cfg1.search?.find_jobs?.want?.source || ''));

// 5. Leads: the send gate holds a cold contact before tier 2.
const leads = (...a) => node('kit/tracks/leads/leads.mjs', '--workspace', ws, ...a);
r = leads('--add', '--org', 'Fictional Bakery Co', '--segment', 'small business', '--signal', 'launch');
check('leads --add', r.status === 0, r.stderr);
r = leads('--set', 'L-001', '--status', 'contacted');
check('leads: contacting is refused while the send gate is closed', r.status === 1 && /send gate is closed/.test(r.stderr), r.stdout + r.stderr);

// 6. Tier 2 answered: submit and send (each approved) open; auto-submit stays shut.
r = answers('tier2');
check('tier 2 answers recorded', r.status === 0, r.stderr);
expectGates('after tier 2', { search: true, draft: true, submit: true, send: true, 'auto-submit': false });
const g2 = JSON.parse(gate('auto-submit').stdout);
check('auto-submit is held by the 50% bar and the missing standing permission', g2.reasons.some((x) => /% answered/.test(x)) && g2.reasons.some((x) => /standing permission/.test(x)), g2.reasons.join(' | '));
r = pay('45000', 'EUR', '--mode', 'anywhere');
check('pay-check: at the persona\'s own floor (45,000 EUR) MEETS, exit 0, no network needed', r.status === 0 && /MEETS the anywhere floor of 45,000 EUR/.test(r.stdout), r.stdout + r.stderr);
r = pay('44,999', 'EUR', '--mode', 'anywhere');
check('pay-check: one under the floor is UNDER, exit 1', r.status === 1 && /UNDER/.test(r.stdout), r.stdout + r.stderr);
r = pay('90000', 'EUR', '--mode', 'onsite');
check('pay-check: a mode the persona never set refuses (exit 3) and lists hers', r.status === 3 && /Modes set: anywhere/.test(r.stderr), r.stdout + r.stderr);
r = pay('60000', 'USD', '--mode', 'anywhere');
check('pay-check: another currency with no rate is never guessed (exit 2)', r.status === 2 && /Do not guess/.test(r.stderr), r.stdout + r.stderr);
r = leads('--set', 'L-001', '--status', 'contacted');
check('leads: first contact allowed once the send gate opens', r.status === 0, r.stdout + r.stderr);
r = leads('--set', 'L-001', '--status', 'contacted');
check('leads: a second cold contact is refused without --ack-first', r.status === 1, r.stdout + r.stderr);

// 7. Over 50% with permission, but a safety-critical area (C4) only partial: still no auto-submit.
r = answers('more');
check('more answers, features and starter rules recorded', r.status === 0, r.stderr);
const cfgM = JSON.parse(readFileSync(path.join(ws, 'profile', 'config.json'), 'utf8'));
check('scheduled runs: J3 asked for them, yet the mode stays manual (wish noted, told recorded)', cfgM.mode === 'manual' && cfgM.scheduled?.wanted === true && cfgM.scheduled?.installed === false && cfgM.scheduled?.told === new Date().toLocaleDateString('en-CA'), JSON.stringify({ mode: cfgM.mode, scheduled: cfgM.scheduled }));
check('resume-sensei answers (E1) saved as the persona\'s own CV method', cfgM.cv?.test?.deck?.A === 2 && cfgM.cv?.test?.deck?.B === 3 && /senior product designer roles/.test(readFileSync(path.join(ws, 'profile', 'cv-method.md'), 'utf8')));
const cards = [];
for (let i = 1; i <= 10; i++) { r = deal('--family', 'general', '--role', `role-${i}`); cards.push(r.status === 0 ? JSON.parse(r.stdout).version : `exit ${r.status}`); }
const split = (xs) => ({ A: xs.filter((v) => v === 'A').length, B: xs.filter((v) => v === 'B').length });
check('russian-roulette deals the persona\'s own split: 2 A and 3 B in each deck of five', JSON.stringify(split(cards.slice(0, 5))) === '{"A":2,"B":3}' && JSON.stringify(split(cards.slice(5))) === '{"A":2,"B":3}', cards.join(' '));
r = deal('--family', 'general', '--role', 'role-3');
check('russian-roulette: the same role folder always gets the same card', r.status === 0 && JSON.parse(r.stdout).version === cards[2]);
r = deal('--family', 'lead', '--role', 'lead-1');
check('russian-roulette: a fixed family whose variant is not built yet is refused, not faked', r.status === 1 && /lead-impact is not in resume\/content\/variants\.mjs/.test(r.stderr), r.stdout + r.stderr);
r = deal('--family', 'nope', '--role', 'x-1');
check('russian-roulette: an unknown family is refused and the persona\'s families listed', r.status === 1 && /Families set: general, lead/.test(r.stderr), r.stderr);
const g3 = JSON.parse(gate('auto-submit').stdout);
check('over 50% with permission, a partial safety-critical area still blocks auto-submit', !g3.allowed && g3.weighted_pct >= 50 && g3.reasons.length === 1 && /Safety-critical.*C4/.test(g3.reasons[0]), JSON.stringify(g3.reasons));

// 8. Safety-critical complete: auto-submit opens.
r = answers('final');
check('final answers recorded', r.status === 0, r.stderr);
expectGates('50% + safety-critical + permission', { search: true, draft: true, submit: true, send: true, 'auto-submit': true });

// 8b. The 50% bar counts a partly answered area as half (complete 1, partial 0.5, unknown 0); safety-critical areas
// must still be complete. A copy of the workspace with statuses set by hand: 40% complete + 20% partial = 50% passes,
// one partial fewer does not (the complete share alone stays under 50%).
{
  const ws2 = path.join(tmp, 'weighted');
  cpSync(ws, ws2, { recursive: true });
  const covPath2 = path.join(ws2, 'profile', 'coverage.json');
  const c2 = JSON.parse(readFileSync(covPath2, 'utf8'));
  const safety = JSON.parse(readFileSync(path.join(ws, 'kit', 'gate', 'gate.json'), 'utf8')).safety_critical.areas;
  const ids = Object.keys(c2.areas).filter((id) => c2.areas[id].status !== 'not_applicable');
  const first = (id) => (c2.areas[id].kind === 'M' ? 0 : c2.areas[id].tier <= 2 || safety.includes(id) ? 1 : 2);
  ids.sort((a, b) => first(a) - first(b));
  const setCov = (complete, partial) => {
    ids.forEach((id, i) => { const a = c2.areas[id]; a.status = i < complete ? 'complete' : i < complete + partial ? 'partial' : 'unknown'; if (a.tier <= 2) a.gate_met = i < complete; });
    writeFileSync(covPath2, JSON.stringify(c2, null, 2));
  };
  const gate2 = () => JSON.parse(run(process.execPath, [path.join(ws2, 'kit', 'gate', 'gate.mjs'), '--workspace', ws2, '--action', 'auto-submit', '--json']).stdout);
  const n = ids.length;
  const complete = Math.max(Math.ceil(n * 0.4), ids.filter((id) => first(id) < 2).length); // gates and safety-critical areas complete
  const partial = Math.ceil((n / 2 - complete) * 2);
  setCov(complete, partial);
  const ok = gate2();
  setCov(complete, partial - 1);
  const short = gate2();
  check(`50% bar, partial counts half: ${complete} complete + ${partial} partial of ${n} passes (complete alone ${Math.round(100 * complete / n)}%)`, ok.allowed === true && Math.round(100 * complete / n) < 50 && ok.weighted_pct >= 50, JSON.stringify(ok.reasons));
  check('50% bar: one partial fewer is held, and the reason says how it counts', short.allowed === false && short.reasons.length === 1 && /partly answered one 0\.5/.test(short.reasons[0]), JSON.stringify(short.reasons));
  rmSync(ws2, { recursive: true, force: true });
}

// 9. What onboarding wrote is the persona's own, and in the right places.
const cfg = JSON.parse(readFileSync(path.join(ws, 'profile', 'config.json'), 'utf8'));
check('optional features: off unless answered yes', cfg.features?.mail_watcher?.enabled === true && cfg.features?.x_bookmarks?.enabled === false && cfg.features?.linkedin_requests?.enabled === false && !cfg.features?.seek_runs);
const feat = onboard('--features').stdout;
check('optional features offered only where they fit (SEEK not offered in Portugal; X bookmarks fits design)', /n\/a\s+seek_runs/.test(feat) && /fits\s+x_bookmarks/.test(feat), feat);
const corr = readFileSync(path.join(ws, 'profile', 'corrections.md'), 'utf8');
check('starter rules: accepted and edited ones recorded, rejected not', /S-letter \(starter, accepted/.test(corr) && /S-tabs \(starter, edited/.test(corr) && !/S-followup/.test(corr));
check('pay floor recorded in the persona\'s currency', JSON.stringify(cfg.pay?.floors) === JSON.stringify({ anywhere: [45000, 'EUR'] }));
check('browser setting defaults to Chrome until the person names another', cfg.browser?.app === 'Google Chrome');
const log = readFileSync(path.join(ws, 'profile', 'questions-log.md'), 'utf8');
check('every answer is logged word for word', (log.match(/^## /gm) || []).length >= 40);

// 9b. Set-up: the board and the installer's starting answers, recorded once; a warned choice needs its plain yes.
{
  const J = (...p) => JSON.parse(readFileSync(path.join(ws, ...p), 'utf8'));
  const tryit = (setup) => { const f = path.join(tmp, 'setup-try.json'); writeFileSync(f, JSON.stringify({ confirmed_by: 'Ines Valcarce', setup })); return onboard('--answers', f); };
  let s0 = onboard('--setup');
  check('set-up: every question that fits is still to ask, with its warning', s0.status === 0 && /9 still to ask/.test(s0.stdout) && /Read this first, in full: Speech for interview practice/.test(s0.stdout) && /Read this first, in full: X forbids automated reading/.test(s0.stdout) && !/lead_groups/.test(s0.stdout) && /Read this first, in full: LinkedIn forbids automation/.test(s0.stdout), s0.stdout + s0.stderr);
  r = tryit({ plan: 'max5', job_sites: [{ name: 'Alpha Jobs', address: 'https://alpha.example/jobs' }] });
  check('set-up: a job site is not added without the warning accepted', r.status === 1 && /accept_site_risk/.test(r.stderr) && !J('answer-board', 'settings.json').sites?.length, r.stdout + r.stderr);
  r = tryit({ linkedin_actions: ['invites', 'easy-apply'] });
  check('set-up: a LinkedIn action is not turned on without the warning accepted', r.status === 1 && /accept_linkedin_risk/.test(r.stderr) && J('answer-board', 'settings.json').linkedin === undefined, r.stdout + r.stderr);
  r = tryit({ x_bookmarks: ['Job Postings'] });
  check('set-up: X bookmarks reading is not turned on without the warning accepted', r.status === 1 && /accept_x_risk/.test(r.stderr) && J('answer-board', 'settings.json').bookmarks === undefined, r.stdout + r.stderr);
  r = tryit({ x_bookmarks: ['a', 'b', 'c', 'd'], accept_x_risk: true });
  check('set-up: more X bookmark folders than runs read are refused, and so is an address as a name', r.status === 1 && /up to 3 folders/.test(r.stderr) && tryit({ x_bookmarks: ['https://x.com/i/bookmarks'], accept_x_risk: true }).status === 1, r.stdout + r.stderr);
  r = tryit({ plan: 'team', spaces: { jobs: { colour: 'orange' } }, runs: ['apply', 'everything'], person: { pronouns: 'she' }, job_sites: [{ name: 'In', address: 'https://www.linkedin.com/jobs' }], accept_site_risk: true });
  check('set-up: an unknown plan, colour, kind of run, pronoun form and LinkedIn as a job site are all refused', r.status === 1 && ['plan:', 'spaces:', 'runs:', 'person:', 'job_sites:'].every((k) => r.stderr.includes(k)), r.stdout + r.stderr);
  r = answers('setup');
  check('set-up answers recorded', r.status === 0 && /Nothing was installed/.test(r.stdout), r.stdout + r.stderr);
  const st = J('answer-board', 'settings.json'), bc = J('answer-board', 'config.json'), pc = J('profile', 'config.json');
  check('set-up: the board names the person, with pronouns and the names of their work', bc.person?.name === 'Ines Valcarce' && bc.person.pronouns.join('/') === 'she/her/her' && bc.person.headline === 'Product Designer' && bc.person.work.length === 2 && /Lumen Ledger, the Porto transit app, Figma, Porto\./.test(bc.person.spell), JSON.stringify(bc));
  check('set-up: spaces follow the tracks unless chosen, with the colours picked', st.spaces.jobs.hue === 185 && st.spaces.leads.on === true && st.spaces.leads.hue === 288 && st.spaces.grants.on === false && st.spaces.hackathons.on === false, JSON.stringify(st.spaces));
  check('set-up: lead groups shown are the ones chosen', st.leadGroups.clients === true && st.leadGroups.speaking === true && st.leadGroups.press === false && st.leadGroups.other === true, JSON.stringify(st.leadGroups));
  check('set-up: the plan, hours and kinds of run are kept for the installer, and nothing is installed', pc.scheduled.plan === 'max5' && pc.scheduled.window === '09:00-21:00' && pc.scheduled.kinds.join() === 'apply,search,feeds,sites,wrapup,bookmarks' && pc.mode === 'manual' && pc.scheduled.installed !== true && !existsSync(path.join(ws, 'answer-board', 'timetable.json')), JSON.stringify(pc.scheduled));
  check('set-up: the job site and the LinkedIn action were recorded once accepted; the rest stay off', st.sites.length === 1 && st.sites[0].id === 'alpha-example' && st.linkedin.invites === true && st.linkedin.messages === false && st.linkedin.easyApply === false && pc.features.linkedin_requests.enabled === true, JSON.stringify([st.sites, st.linkedin]));
  check('set-up: the X bookmark folders are named and the reading is on once accepted', st.bookmarks.on === true && st.bookmarks.folders.join('|') === 'Job Postings|raised money' && pc.features.x_bookmarks.enabled === true && pc.features.x_bookmarks.folders.length === 2, JSON.stringify(st.bookmarks));
  check('set-up: mail reading off and the speech model wanted', pc.features.mail_watcher.enabled === false && pc.scheduled.mail === false && pc.features.speech_model.enabled === true && st.mail === undefined, JSON.stringify(pc.features));
  const qlog = readFileSync(path.join(ws, 'profile', 'questions-log.md'), 'utf8');
  check('set-up: each choice is in the questions log, with the warning that was read', /set-up: job_sites[\s\S]*Warning read: Some job sites forbid[\s\S]*Accepted: yes/.test(qlog) && /set-up: linkedin_actions/.test(qlog) && /set-up: x_bookmarks[\s\S]*Warning read: X forbids automated reading[\s\S]*Accepted: yes/.test(qlog) && /set-up: speech_model[\s\S]*Notice read: Speech for interview practice/.test(qlog) && /set-up: plan[\s\S]*Mac on 09:00 to 21:00/.test(qlog));
  r = answers('setup');
  check('set-up: recording the same answers again adds no second site', r.status === 0 && J('answer-board', 'settings.json').sites.length === 1, r.stdout + r.stderr);
  s0 = onboard('--setup');
  check('set-up: nothing is left to ask', /everything has been asked/.test(s0.stdout), s0.stdout);
  const sp = node('kit/onboarding/speech.mjs');
  check('speech: status names the tools and the model, and downloads nothing', /whisper-cli/.test(sp.stdout) && /ffmpeg/.test(sp.stdout) && /model/.test(sp.stdout), sp.stdout + sp.stderr);
  const si = node('kit/onboarding/speech.mjs', 'install');
  check('speech: the notice is shown and the model is never downloaded without a yes', (si.status === 1 && /not downloaded/.test(si.stderr) && /It is data, not a program/.test(si.stdout) && /remove the file later/.test(si.stdout)) || /already here/.test(si.stdout), si.stdout + si.stderr);
  check('speech: the notice can be read on its own', /open-source speech model/.test(node('kit/onboarding/speech.mjs', 'notice').stdout));
}

// 10. Method tools run against the persona's profile with no outside data.
writeFileSync(path.join(tmp, 'draft.md'), 'Hello,\n\nI redesigned onboarding at Lumen Ledger and activation rose from 31% to 44%. I would like to talk about the role.\n\nBest,\nInes\n');
r = run(process.execPath, [path.join(ws, 'skills', 'job-applications', 'scripts', 'voice-check.mjs'), path.join(tmp, 'draft.md'), '--profile', path.join(ws, 'profile')]);
check('voice check runs on the persona\'s profile', r.status === 0 || r.status === 1, r.stderr);
r = run(process.execPath, [path.join(ws, 'skills', 'learning-loop', 'scripts', 'preflight.mjs'), '--file', path.join(tmp, 'draft.md'), '--as', 'message', '--profile', path.join(ws, 'profile')]);
check('pre-flight runs on the persona\'s profile', r.status === 0 || r.status === 1, r.stderr);
r = node('kit/tracks/check.mjs');
check('tracks check', r.status === 0, r.stdout);

// 10b. Browser setting: tab-sweep talks to the browser the person named, and fails safely when it is not there.
const sweep = path.join(ws, 'skills', 'job-applications', 'scripts', 'tab-sweep.py');
if (readFileSync(sweep, 'utf8').includes('__BROWSER__')) {
  const cfgB = JSON.parse(readFileSync(path.join(ws, 'profile', 'config.json'), 'utf8'));
  const sweepIn = (app) => {
    cfgB.browser = { ...cfgB.browser, app }; writeFileSync(path.join(ws, 'profile', 'config.json'), JSON.stringify(cfgB, null, 2)); r = run('python3', ['-I', '-B', sweep, '--workspace', ws]);
    return existsSync(path.join(tmp, 'osascript.log')) ? readFileSync(path.join(tmp, 'osascript.log'), 'utf8') : '';
  };
  rmSync(path.join(tmp, 'osascript.log'), { force: true }); const closed = sweepIn('Google Chrome');
  check('tab-sweep never asks a browser that is closed, which would open it', closed === '' && r.status === 0, closed.slice(0, 200) + r.stderr);
  const asked = sweepIn('Brave Browser');
  check('tab-sweep asks the configured browser (Brave), not Chrome, and closes nothing when it cannot reach it', /tell application "Brave Browser"/.test(asked) && !/Google Chrome|__BROWSER__/.test(asked) && !/clos(ed|ing) \d/i.test(r.stdout), asked.slice(0, 200) + r.stdout + r.stderr);
} else console.log('SKIP  browser setting in tab-sweep (this tree has the owner\'s tab-sweep, which names Chrome)');

// 11. Installer: links into the sealed HOME, never overwrites, uninstalls only its own links.
const inst = (...a) => run('/bin/sh', [path.join(ws, 'kit', 'install.sh'), ...a]);
mkdirSync(path.join(home, '.claude', 'skills', 'learning-loop'), { recursive: true });
writeFileSync(path.join(home, '.claude', 'skills', 'learning-loop', 'SKILL.md'), 'someone else\'s skill\n');
r = inst();
check('install refuses (and links nothing) when a skill folder already exists', r.status === 1 && readdirSync(path.join(home, '.claude', 'skills')).length === 1, r.stdout);
rmSync(path.join(home, '.claude', 'skills', 'learning-loop'), { recursive: true });
r = inst();
const linked = readdirSync(path.join(home, '.claude', 'skills'));
check('install links every skill into the sealed HOME (resume-sensei included)', r.status === 0 && ['job-applications', 'learning-loop', 'adaptive-voice', 'interview-skill', 'resume-sensei'].every((s) => linked.includes(s)), r.stdout + r.stderr);
r = inst();
check('install again: nothing changes', r.status === 0 && /already linked/.test(r.stdout));
r = inst('--uninstall');
check('uninstall removes only its own links', r.status === 0 && readdirSync(path.join(home, '.claude', 'skills')).length === 0, r.stdout);

// 12. Leaks. Terms from outside must appear nowhere in what the persona produced (or, with --scan all, anywhere);
// the persona's canary must not appear in any method file.
const termsFile = opt('--terms');
const terms = termsFile ? readFileSync(termsFile, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
const lit = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const res = terms.map((t) => (t.startsWith('re:') ? new RegExp(t.slice(3), 'i') : t.startsWith('cs:') ? new RegExp(lit(t.slice(3))) : new RegExp(lit(t), 'i')));
const all = [...walk(ws), ...walk(home)];
const personaOwn = (f) => !methodFiles.has(f) || /\/(profile|outreach|applications)\//.test(f) || f.endsWith('tracker.csv');
const scanned = all.filter((f) => scanAll || personaOwn(f));
const hits = [];
for (const f of scanned) {
  let text;
  try { text = readFileSync(f, 'utf8'); } catch { continue; }
  for (const re of res) if (re.test(text)) hits.push(`${path.relative(tmp, f)}: ${re.source}`);
}
for (const o of outputs) for (const re of res) if (re.test(o)) hits.push(`captured output of ${o.split('\n')[0].replace(tmp, '<tmp>').slice(0, 160)}: ${re.source}`);
if (terms.length) check(`no outside term in ${scanned.length} files and all captured output (${terms.length} terms${scanAll ? ', every file' : ', persona outputs'})`, hits.length === 0, hits.slice(0, 10).join('\n'));
else console.log('SKIP  outside-term scan (no --terms file given)');
const canaryInMethod = all.filter((f) => methodFiles.has(f) && !/\/kit\/tests\//.test(f) && !/\/(profile|outreach|applications)\//.test(f)).filter((f) => { try { return CANARY.test(readFileSync(f, 'utf8')); } catch { return false; } });
check('the persona\'s canary stays in the persona\'s own files', canaryInMethod.length === 0, canaryInMethod.join('\n'));
check('the persona\'s canary did reach the persona\'s own files (the scan can see it)', walk(path.join(ws, 'profile')).some((f) => CANARY.test(readFileSync(f, 'utf8'))));

console.log(`\n${failed ? `${failed} check(s) failed` : 'All checks passed'}. Sealed workspace: ${args.includes('--keep') ? tmp : '(removed)'}`);
if (!args.includes('--keep')) rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
