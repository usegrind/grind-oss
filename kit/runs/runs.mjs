#!/usr/bin/env node
// The guided installer for scheduled runs. Nothing runs on its own until you install it here, and it takes out
// everything it put in.
//
//   npm run runs -- plan                 show the timetable it would suggest, change nothing
//   npm run runs -- install              ask a few questions, show exactly what will be installed, then install
//   npm run runs -- install --dry        the same questions and the same summary; writes and loads nothing
//   npm run runs -- status               what is installed, what is loaded, the times, a limit or hold in force
//   npm run runs -- test                 one test run now: starts Claude, lists the browser's tabs, does nothing else
//   npm run runs -- hold 3 | release     keep runs waiting while you use the browser yourself, then let them go
//   npm run runs -- uninstall            unload and delete the jobs it installed; your data and logs stay
//
// Answers can be given as options instead (for a session where Claude asks you the questions, then runs this):
//   --plan pro|max5|max20   --runs apply,search,feeds,linkedin,sites,bookmarks,wrapup   --from 08:00 --to 22:00
//   --site "Name=https://site/jobs" (once per job site of your own) --accept-site-risk
//   --x-folder "Job Postings" (once per X bookmark folder of your own) --accept-x-risk
//   --times apply=08:00,14:00 (exact times for a kind)   --days apply=mon,tue,wed,thu,fri (the days it runs; every day without it)
//   --count apply=3         --mail on|off      --linkedin-actions invites,messages,easy-apply --accept-linkedin-risk
//   --model <id>            --yes (no questions; needs --plan)
//
// What it installs, all under your own account, none needing an administrator:
//   ~/Library/LaunchAgents/com.grind.run.<kind>.plist   one per kind of run, with its times
//   ~/Library/LaunchAgents/com.grind.run.watch.plist    the watcher, every 5 minutes (retries, limits, holds)
//   ~/Library/LaunchAgents/com.grind.run.launch.plist   starts a retried run (through the Grind app, or in the background)
//   ~/Library/LaunchAgents/com.grind.mail.plist         the mail watcher, only if you turn mail reading on
//   ~/Library/Application Support/grind/runs/           a copy of run.sh, watch.py and catalogue.json, and config.json
// It never touches a job it did not install, and never changes your profile's rules or approval level.

import { spawnSync } from 'node:child_process';
import { copyFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { suggest, catalogue, toMin } from './timetable.mjs';
import { WARNING as SITE_WARNING, checkSite, listSites, limits as siteLimits } from './sites.mjs';
import { WARNING as X_WARNING, GUIDE as X_GUIDE, checkFolder, getBookmarks, limits as xLimits } from './bookmarks.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WS = path.resolve(HERE, '..', '..');
const HOME = process.env.GRIND_HOME || os.homedir();   // GRIND_HOME: a scratch home for tests; nothing is loaded then
const SCRATCH = Boolean(process.env.GRIND_HOME);
const STATE = path.join(HOME, 'Library', 'Application Support', 'grind', 'runs');
const AGENTS = path.join(HOME, 'Library', 'LaunchAgents');
const LOGS = path.join(HOME, 'Library', 'Logs', 'grind');
const cat = catalogue();
const PREFIX = cat.label_prefix, MAIL = 'com.grind.mail';
const args = process.argv.slice(2), cmd = args[0] && !args[0].startsWith('--') ? args[0] : 'status';
const has = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : undefined; };
const opts = (n) => args.flatMap((a, i) => (a === n && args[i + 1] ? [args[i + 1]] : []));
const DRY = has('--dry'), YES = has('--yes');
const say = (s = '') => console.log(s);
const fail = (s) => { console.error(`runs: ${s}`); process.exit(1); };
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };
const which = (b) => { const r = spawnSync('/usr/bin/which', [b], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim().split('\n')[0] : ''; };
const uid = process.getuid?.() ?? 0;
// A scratch home loads nothing; the kit's checks may name a stand-in for launchctl there (GRIND_LAUNCHCTL).
const CTL = SCRATCH ? process.env.GRIND_LAUNCHCTL || '' : '/bin/launchctl';
const launchctl = (...a) => (CTL ? spawnSync(CTL, a, { encoding: 'utf8' }) : { status: 1, stdout: '' });
const loaded = (label) => launchctl('print', `gui/${uid}/${label}`).status === 0;
// The job's own process is alive: the run it started (by the Grind app or a plain shell) is still going.
const going = (label) => /^\s*state = running\b/m.test(launchctl('print', `gui/${uid}/${label}`).stdout || '');
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const RELOAD = path.join(STATE, 'reload');   // jobs to load again once the run they started has ended (watch.py does it)
const waiting = () => { try { return readFileSync(RELOAD, 'utf8').split(/\s+/).filter((l) => l.startsWith(`${PREFIX}.`)); } catch { return []; } };
const ownPlists = () => (existsSync(AGENTS) ? readdirSync(AGENTS).filter((f) => (f.startsWith(`${PREFIX}.`) || f === `${MAIL}.plist`) && f.endsWith('.plist')) : []);
const BOARD = () => readJson(path.join(STATE, 'config.json'), {}).board || path.join(WS, 'answer-board');

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function plist(label, program, { times, days, every, atLoad, log }) {
  const wd = Array.isArray(days) && days.length && days.length < 7 ? days.map((d) => DAYS.indexOf(d)).sort((x, y) => x - y) : [null];
  const entry = (t, d) => { const m = toMin(t); return `    <dict>${d === null ? '' : `<key>Weekday</key><integer>${d}</integer>`}<key>Hour</key><integer>${Math.floor(m / 60) % 24}</integer><key>Minute</key><integer>${m % 60}</integer></dict>`; };
  const cal = times ? `\n  <key>StartCalendarInterval</key>\n  <array>\n${wd.flatMap((d) => times.map((t) => entry(t, d))).join('\n')}\n  </array>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array>
${program.map((p) => `    <string>${xml(p)}</string>`).join('\n')}
  </array>${cal}${every ? `\n  <key>StartInterval</key><integer>${every}</integer>` : ''}
  <key>RunAtLoad</key><${atLoad ? 'true' : 'false'}/>
  <key>StandardOutPath</key><string>${xml(path.join(LOGS, log))}</string>
  <key>StandardErrorPath</key><string>${xml(path.join(LOGS, log))}</string>
</dict>
</plist>
`;
}
const RUN_SH = path.join(STATE, 'run.sh');
const canRun = (app) => { if (!app || !existsSync(path.join(app, 'Contents', 'MacOS', 'Grind'))) return false; const r = spawnSync('/usr/bin/plutil', ['-extract', 'GrindRunner', 'raw', path.join(app, 'Contents', 'Info.plist')], { encoding: 'utf8' }); return r.status === 0 && Number(r.stdout.trim()) >= 1; };
const findApp = () => [opt('--app'), process.env.GRIND_APP, readJson(path.join(STATE, 'config.json'), {}).app, ...(SCRATCH ? [] : ['/Applications/Grind.app', path.join(os.homedir(), 'Applications', 'Grind.app')])].filter(Boolean).find(canRun) || '';   // a scratch home (the kit's own checks) never looks at this Mac's apps
const viaApp = (app) => (flag) => [path.join(app, 'Contents', 'MacOS', 'Grind'), '--run', flag, '--script', RUN_SH];
const viaShell = (flag) => ['/bin/zsh', '-l', '-i', '-c', 'exec /bin/zsh "$0" "$@"', RUN_SH, flag];
const launcher = (where) => { const app = findApp(); return app ? { how: 'app', app, start: viaApp(app) } : where ? { how: 'terminal', app: '', start: viaTerminal } : { how: 'shell', app: '', start: viaShell }; };
// Terminal runs the script, so the run can read the workspace wherever it is. Quotes inside the AppleScript string.
const viaTerminal = (flag) => ['/usr/bin/osascript', '-e', `tell application "Terminal" to do script "zsh '${path.join(STATE, 'run.sh').replace(/'/g, "'\\\\''")}' ${flag}; exit"`];
const protectedPlace = (p) => [path.join(HOME, 'Documents'), path.join(HOME, 'Desktop'), path.join(HOME, 'Downloads'), path.join(HOME, 'Library', 'Mobile Documents'), path.join(HOME, 'Library', 'CloudStorage'), '/Volumes'].find((d) => p === d || p.startsWith(d + path.sep));

function table(times) {
  for (const k of cat.kinds) if (times[k.id]?.length) say(`  ${k.name.padEnd(20)} ${times[k.id].join('  ')}`);
}

async function answers() {
  const ask = !YES && process.stdin.isTTY;
  const rl = ask ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  const q = async (text, def) => { if (!rl) return def; const a = (await rl.question(`${text}${def !== undefined && def !== '' ? ` [${def}]` : ''}: `)).trim(); return a || def; };
  const a = {};
  // What onboarding recorded (profile/config.json, scheduled) is the starting answer to each question below; an option
  // on the command line wins, and so does what you type.
  const saved = readJson(path.join(WS, 'profile', 'config.json'), {}).scheduled || {};
  const [savedFrom, savedTo] = /^\d\d:\d\d-\d\d:\d\d$/.test(saved.window || '') ? saved.window.split('-') : [];
  const savedKinds = Array.isArray(saved.kinds) && saved.kinds.length ? saved.kinds.filter((k) => cat.kinds.some((c) => c.id === k)) : null;
  const liNow = readJson(path.join(WS, 'answer-board', 'settings.json'), {}).linkedin || {};
  try {
    // 1. The plan: it sets how many runs a day are suggested.
    a.plan = opt('--plan') || (!ask && cat.plans[saved.plan] ? saved.plan : undefined);
    if (!a.plan) {
      if (!ask) fail('say which Claude plan you are on: --plan pro, --plan max5 or --plan max20.');
      say('\nWhich Claude plan are you on? Runs use your plan while you are away, so the timetable is sized to it.');
      Object.entries(cat.plans).forEach(([id, p], i) => say(`  ${i + 1}. ${p.name}  (${cat.kinds.filter((k) => k.claude).map((k) => `${k.per_day[id]} ${k.id}`).join(', ')} a day)`));
      const pick = await q('Plan (1, 2 or 3)', String(Math.max(1, Object.keys(cat.plans).indexOf(saved.plan) + 1)));
      a.plan = Object.keys(cat.plans)[Number(pick) - 1] || pick;
    }
    if (!cat.plans[a.plan]) fail(`unknown plan: ${a.plan}. Use pro, max5 or max20.`);

    // 2. Which kinds of run.
    const all = cat.kinds.map((k) => k.id);
    if (opt('--runs')) a.kinds = opt('--runs').split(',').map((s) => s.trim()).filter(Boolean);
    else if (ask) {
      say('\nWhich runs do you want? Each is described; answer y or n.');
      a.kinds = [];
      for (const k of cat.kinds) { say(`  ${k.name}: ${k.says}`); if (/^y/i.test(await q('    Turn it on? (y/n)', savedKinds ? (savedKinds.includes(k.id) ? 'y' : 'n') : k.id === 'linkedin' || (k.id === 'sites' && !opts('--site').length) || (k.id === 'bookmarks' && !opts('--x-folder').length) ? 'n' : 'y'))) a.kinds.push(k.id); }
    } else a.kinds = savedKinds ? [...new Set([...savedKinds, ...(opts('--site').length ? ['sites'] : []), ...(opts('--x-folder').length ? ['bookmarks'] : [])])] : all.filter((k) => k !== 'linkedin' && (k !== 'sites' || opts('--site').length) && (k !== 'bookmarks' || opts('--x-folder').length));
    for (const k of a.kinds) if (!all.includes(k)) fail(`unknown kind of run: ${k}. Kinds: ${all.join(', ')}.`);
    if (!a.kinds.length) fail('no runs chosen, so there is nothing to install.');

    // 3. The hours the Mac is on.
    a.from = opt('--from') || (ask ? await q('\nRuns only start while your Mac is awake and you are signed in.\nFirst run of the day (24-hour clock)', savedFrom || '08:00') : savedFrom || '08:00');
    a.to = opt('--to') || (ask ? await q('Last run of the day ends by', savedTo || '22:00') : savedTo || '22:00');
    a.counts = Object.fromEntries(opts('--count').map((c) => { const [k, v] = c.split('='); return [k, Number(v)]; }));

    // 4. Mail reading: off unless chosen.
    const mail = opt('--mail');
    a.mail = mail ? mail === 'on' : ask ? /^y/i.test(await q('\nMail reading: let runs read replies about your applications from your mailbox (read only: nothing is sent, moved or deleted)?\nIt needs the mail watcher set up first (inbox/config.json and a Keychain password you add yourself). (y/n)', saved.mail === true ? 'y' : 'n')) : saved.mail === true;

    // 5. LinkedIn actions: off unless chosen, after a plain warning.
    // An action already on (from onboarding or the Settings page) stays on: it is turned off on the Settings page.
    a.linkedin = Object.entries({ invites: 'invites', messages: 'messages', 'easy-apply': 'easyApply' }).filter(([, key]) => liNow[key] === true).map(([k]) => k);
    if (a.kinds.includes('linkedin')) {
      const L = cat.linkedin_limits, known = ['invites', 'messages', 'easy-apply'];
      const warning = `\nLinkedIn actions. LinkedIn's rules forbid automation, and it can restrict or close an account for it. With an action on,\nruns act from your own signed-in account at a person's pace, within low limits, and stop at the first warning LinkedIn shows.\nThat lowers the risk; it does not remove it. Searching for jobs stays on either way.\n  invites     connection invites to the hiring side of roles you applied to (${L.invites.per_run} a run, ${L.invites.per_day} a day)\n  messages    a short message to the hiring team named on a posting (${L.messages.per_day} a day; you approve the first ${L.messages.first_need_approval})\n  easy-apply  LinkedIn Easy Apply for roles posted nowhere else (${L.easy_apply.per_day} a day, ${L.easy_apply.hours_between} hours apart)`;
      if (opt('--linkedin-actions')) {
        a.linkedin = opt('--linkedin-actions').split(',').map((s) => s.trim()).filter(Boolean);
        for (const k of a.linkedin) if (!known.includes(k)) fail(`unknown LinkedIn action: ${k}. Actions: ${known.join(', ')}.`);
        if (a.linkedin.length && !has('--accept-linkedin-risk')) { say(warning); fail('LinkedIn actions were asked for without --accept-linkedin-risk. Read the warning above; add the option only if you accept it.'); }
      } else if (ask) {
        say(warning);
        if (a.linkedin.length) say(`  On already: ${a.linkedin.join(', ')} (the board's Settings page turns one off).`);
        const more = [];
        for (const k of known.filter((x) => !a.linkedin.includes(x))) if (/^y/i.test(await q(`  Turn on ${k}? (y/n)`, 'n'))) more.push(k);
        if (more.length && (await q('  Type "I accept the risk" to turn these on, or press Enter to leave them off', '')).toLowerCase() !== 'i accept the risk') say('  Left off.'); else a.linkedin.push(...more);
      }
    }
    // 6. Job sites of your own: none unless you add them, after a plain warning.
    a.sites = [];
    const have = listSites(path.join(WS, 'answer-board')), maxSites = siteLimits().max_sites[a.plan] ?? 1;
    const parse = (text) => { const i = String(text).indexOf('='); if (i < 1) fail(`--site takes "Name=https://site/jobs" (got: ${text}).`); try { return checkSite(text.slice(0, i), text.slice(i + 1)); } catch (e) { fail(`${text}: ${e.message}`); } };
    if (opts('--site').length) {
      if (!a.kinds.includes('sites')) fail('--site was given, but "sites" is not among the runs chosen (--runs).');
      a.sites = opts('--site').map(parse);
      if (!has('--accept-site-risk')) { say(`\n${SITE_WARNING}`); fail('job sites were given without --accept-site-risk. Read the warning above; add the option only if you accept it.'); }
    } else if (ask && a.kinds.includes('sites')) {
      say(`\nJob sites of your own. ${SITE_WARNING}\nYour plan's runs can read up to ${maxSites} ${maxSites === 1 ? 'site' : 'sites'} at least once a day.${have.length ? ` On your list now: ${have.map((s) => s.name).join(', ')}.` : ''}`);
      while (have.length + a.sites.length < maxSites) {
        const name = await q('  Name of a job site to add (Enter when done)', ''); if (!name) break;
        try { const c = checkSite(name, await q('  Its address (the page where you search for jobs)', '')); if ([...have, ...a.sites].some((s) => s.id === c.id)) say('  That site is already on your list.'); else a.sites.push(c); } catch (e) { say(`  ${e.message}`); }
      }
      if (a.sites.length && (await q('  Type "I accept the risk" to add these, or press Enter to add none', '')).toLowerCase() !== 'i accept the risk') { a.sites = []; say('  None added.'); }
    }
    a.sites = a.sites.filter((c, i, l) => l.findIndex((x) => x.id === c.id) === i && !have.some((s) => s.id === c.id));
    if (have.length + a.sites.length > maxSites) fail(`${cat.plans[a.plan].name} runs can read ${maxSites} job ${maxSites === 1 ? 'site' : 'sites'} at least once a day; ${have.length + a.sites.length} were given. Remove some (npm run sites) or add fewer.`);
    a.sitesAll = [...have.map((s) => s.name), ...a.sites.map((s) => s.name)]; a.maxSites = maxSites;
    // 7. X bookmark folders of your own: read only, and off unless you name a folder and accept the warning.
    const xNow = getBookmarks(path.join(WS, 'answer-board')), xMax = xLimits().max_folders;
    a.xFolders = []; a.xOn = xNow.on;
    const folder = (text) => { try { return checkFolder(text); } catch (e) { fail(`--x-folder ${text}: ${e.message}`); } };
    if (opts('--x-folder').length) {
      if (!a.kinds.includes('bookmarks')) fail('--x-folder was given, but "bookmarks" is not among the runs chosen (--runs).');
      a.xFolders = opts('--x-folder').map(folder);
      if (!has('--accept-x-risk')) { say(`\n${X_WARNING}`); fail('X bookmark folders were given without --accept-x-risk. Read the warning above; add the option only if you accept it.'); }
      a.xOn = true;
    } else if (ask && a.kinds.includes('bookmarks') && !xNow.on) {
      say(`\nX bookmarks. ${X_WARNING}\n\n${X_GUIDE}\n${xNow.folders.length ? `Named already: ${xNow.folders.map((x) => `"${x}"`).join(', ')}.` : ''}`);
      while (xNow.folders.length + a.xFolders.length < xMax) {
        const name = await q('  Name of a bookmark folder to read, exactly as X shows it (Enter when done)', ''); if (!name) break;
        try { const n = checkFolder(name); if ([...xNow.folders, ...a.xFolders].some((x) => x.toLowerCase() === n.toLowerCase())) say('  That folder is already on your list.'); else a.xFolders.push(n); } catch (e) { say(`  ${e.message}`); }
      }
      if (xNow.folders.length + a.xFolders.length && (await q('  Type "I accept the risk" to turn the reading on, or press Enter to leave it off', '')).toLowerCase() === 'i accept the risk') a.xOn = true; else { a.xFolders = []; say('  Left off.'); }
    }
    a.xFolders = a.xFolders.filter((n, i, l) => l.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i && !xNow.folders.some((x) => x.toLowerCase() === n.toLowerCase()));
    if (xNow.folders.length + a.xFolders.length > xMax) fail(`runs read up to ${xMax} X bookmark folders; ${xNow.folders.length + a.xFolders.length} were given. Remove some (npm run bookmarks) or name fewer.`);
    a.xAll = [...xNow.folders, ...a.xFolders];
    a.model = opt('--model') || cat.plans[a.plan].model;
    a.confirm = async (text) => (DRY ? false : YES ? true : rl ? /^y/i.test(await q(text, 'n')) : false);
    a.close = () => rl?.close();
    return a;
  } catch (e) { rl?.close(); throw e; }
}

function checks() {
  const out = [];
  if (process.platform !== 'darwin') fail('scheduled runs use macOS tools (launchd). On another system, start runs yourself.');
  const claude = which('claude') || [path.join(HOME, '.local/bin/claude')].find(existsSync) || '';
  if (!claude) out.push('Claude Code was not found on this Mac ("claude"). Install it and sign in first.');
  const python = which('python3'); if (!python) out.push('python3 was not found. Install the Xcode command line tools: xcode-select --install');
  for (const f of ['run.sh', 'watch.py', 'sites.mjs', 'bookmarks.mjs', 'catalogue.json', ...cat.kinds.filter((k) => k.prompt).map((k) => `prompts/${k.prompt}`)]) if (!existsSync(path.join(HERE, f))) out.push(`kit/runs/${f} is missing from this folder.`);
  if (!existsSync(path.join(WS, 'profile', 'config.json'))) out.push('No profile yet (profile/config.json). Do onboarding first: runs need to know who they work for.');
  return { claude, python, problems: out };
}

// ---------- commands ----------
async function install() {
  const { claude, python, problems } = checks();
  if (problems.length) { say('Not ready yet:'); problems.forEach((p) => say(`  - ${p}`)); process.exit(1); }
  const a = await answers();
  let t;
  try { t = suggest({ plan: a.plan, kinds: a.kinds, from: a.from, to: a.to, counts: a.counts }); } catch (e) { a.close(); fail(e.message); }
  // Exact times for a kind (--times apply=08:00,12:30, or the Settings page's "edit times"): they replace the suggested
  // ones for that kind. Up to 12 a kind, 24-hour clock; a kind that was not chosen cannot be given times.
  const custom = {};
  for (const c of opts('--times')) {
    const i = c.indexOf('='), k = c.slice(0, i), list = c.slice(i + 1).split(',').map((s) => s.trim()).filter(Boolean);
    if (i < 1 || !cat.kinds.some((x) => x.id === k)) { a.close(); fail(`--times takes "kind=HH:MM,HH:MM" (got: ${c}).`); }
    if (!a.kinds.includes(k)) { a.close(); fail(`--times ${k}: that kind of run is not among the runs chosen.`); }
    if (list.length > 12 || list.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) { a.close(); fail(`--times ${k}: up to 12 times, each on the 24-hour clock like 08:30.`); }
    custom[k] = [...new Set(list)].sort();
    if (custom[k].length) t.times[k] = custom[k]; else delete t.times[k];
  }
  // The days a kind runs (--days apply=mon,tue,wed): every day unless given. At least one day; a kind not chosen cannot have days.
  const days = {};
  for (const c of opts('--days')) {
    const i = c.indexOf('='), k = c.slice(0, i), list = c.slice(i + 1).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (i < 1 || !cat.kinds.some((x) => x.id === k)) { a.close(); fail(`--days takes "kind=mon,tue" (got: ${c}).`); }
    if (!a.kinds.includes(k)) { a.close(); fail(`--days ${k}: that kind of run is not among the runs chosen.`); }
    if (!list.length || list.some((d) => !DAYS.includes(d))) { a.close(); fail(`--days ${k}: one or more of ${DAYS.join(', ')}.`); }
    const set = DAYS.filter((d) => list.includes(d)); if (set.length < 7) days[k] = set;
  }
  // No --days at all (a reinstall from the terminal): the days set before stay, for kinds still chosen, and it says so.
  if (!opts('--days').length) {
    const before = readJson(path.join(WS, 'answer-board', 'timetable.json'), {}).days || {};
    for (const [k, d] of Object.entries(before)) if (a.kinds.includes(k) && Array.isArray(d) && d.length && d.length < 7 && d.every((x) => DAYS.includes(x))) days[k] = d;
    if (Object.keys(days).length) say(`Keeping the days set before (${Object.keys(days).join(', ')}). To run a kind every day: --days <kind>=mon,tue,wed,thu,fri,sat,sun.`);
  }
  const board = path.join(WS, 'answer-board'), inbox = path.join(WS, 'inbox');
  const where = protectedPlace(WS);
  const mailReady = a.mail && existsSync(path.join(inbox, 'config.json')) && !where;
  const by = launcher(where);
  const jobs = [
    ...cat.kinds.filter((k) => t.times[k.id]?.length).map((k) => [`${PREFIX}.${k.id}`, plist(`${PREFIX}.${k.id}`, by.start(k.flag), { times: t.times[k.id], days: days[k.id], log: 'launchd.log' })]),
    [`${PREFIX}.watch`, plist(`${PREFIX}.watch`, [python, path.join(STATE, 'watch.py')], { every: 300, atLoad: true, log: 'watch.log' })],
    [`${PREFIX}.launch`, plist(`${PREFIX}.launch`, by.start('--queued'), { log: 'launchd.log' })],
    ...(mailReady ? [[MAIL, plist(MAIL, [python, path.join(WS, 'skills', 'job-applications', 'scripts', 'inbox-watch.py'), '--workspace', WS, '--data-dir', inbox], { every: 300, atLoad: true, log: 'mail.log' })]] : []),
  ];

  say(`\nTimetable for ${cat.plans[a.plan].name}, ${t.from} to ${t.to}, every day:`);
  table(t.times); t.notes.forEach((n) => say(`  Note: ${n}`));
  for (const [k, d] of Object.entries(days)) say(`  ${cat.kinds.find((x) => x.id === k).name} runs only on ${d.map((x) => x[0].toUpperCase() + x.slice(1)).join(', ')}.`);
  say(`\nModel for every run: ${a.model}. Mail reading: ${a.mail ? 'on' : 'off'}. LinkedIn actions: ${a.linkedin.length ? a.linkedin.join(', ') : 'none'}.`);
  if (a.kinds.includes('sites')) say(`Job sites of your own: ${a.sitesAll.length ? a.sitesAll.join(', ') : 'none yet. Site Reader does not start Claude until you add one, on the board\'s Settings page or with "npm run sites -- add"'}.`);
  if (a.kinds.includes('bookmarks')) say(`X bookmarks: ${a.xOn && a.xAll.length ? `reading ${a.xAll.map((x) => `"${x}"`).join(', ')}` : 'off. Bookmark Reader does not start Claude until you name a folder and turn the reading on, on the board\'s Settings page or with "npm run bookmarks -- guide"'}.`);
  say('The counts are a starting point, not a measurement of your usage. The board shows when a limit stops a run; run this again to change the times.');
  say('\nThis installs, under your account only:');
  jobs.forEach(([label]) => say(`  ${path.join(AGENTS, `${label}.plist`)}`));
  say(`  ${STATE}/ (run.sh, watch.py, catalogue.json, config.json)`);
  say('\nWhat runs need from you (macOS asks the first time; say yes, or the run stops and tells you):');
  say(by.how === 'app' ? `  - runs start from the Grind app (${by.app}), with no window. Grind may ask once to control your browser, so it can close finished tabs${where ? ', and to read this folder' : ''};` : by.how === 'shell' ? '  - runs start in the background, with no window. Without the Grind app, finished tabs in other browser windows may be left open;' : '  - Terminal may control itself and send notifications, and may read this folder (a window opens for each run);');
  say('  - the Claude extension is installed and signed in in your browser, and its site access is not limited;');
  say('  - the Mac is awake and you are signed in at those times (System Settings, Energy or Lock Screen).');
  say('Each run obeys the gate and your approval level: until you give standing permission, nothing is submitted or sent without you.');
  if (where) say(`\nNote: this folder is inside ${where}, which background jobs cannot read. Timed runs still work (${by.how === 'app' ? 'the Grind app starts them and asks to read the folder' : 'they go through Terminal'}).\nThe mail watcher cannot, so it is not installed${a.mail ? '; mail reading stays off' : ''}. Moving the folder to your home folder (for example ~/Grind) fixes that.`);
  else if (a.mail && !mailReady) say('\nNote: mail reading was chosen, but inbox/config.json is not there yet, so the mail watcher is not installed and mail reading stays off.\nSet up the mail watcher (ONBOARDING.md, optional features), then run this again.');
  if (DRY) { a.close(); say('\nDry run: nothing was written or loaded.'); return; }
  if (!(await a.confirm('\nInstall this? (y/n)'))) { a.close(); say('Nothing was installed.'); return; }
  a.close();

  const later = [], text = new Map(jobs), file = (label) => path.join(AGENTS, `${label}.plist`), before = waiting();
  const same = new Set(jobs.filter(([l, x]) => !before.includes(l) && existsSync(file(l)) && readFileSync(file(l), 'utf8') === x && loaded(l)).map(([l]) => l));
  const old = [...new Set([...ownPlists().map((f) => f.replace(/\.plist$/, '')), ...before])].filter((l) => !same.has(l)), timed = (l) => l !== `${PREFIX}.watch` && l !== MAIL;
  const list = (labels) => { if (!labels.length) return rmSync(RELOAD, { force: true }); writeFileSync(`${RELOAD}.new`, `${labels.join('\n')}\n`); renameSync(`${RELOAD}.new`, RELOAD); };
  mkdirSync(STATE, { recursive: true }); list([...new Set([...old, ...text.keys()])].filter((l) => timed(l) && !same.has(l)));
  for (const label of old) {
    if (!text.has(label)) rmSync(file(label), { force: true });
    if (timed(label) && going(label)) later.push(label); else launchctl('bootout', `gui/${uid}/${label}`);
  }
  for (const d of [STATE, AGENTS, LOGS, board]) mkdirSync(d, { recursive: true });
  // Put in place by renaming: zsh reads run.sh as it goes, and a run that is going keeps the file it started with.
  for (const f of ['run.sh', 'watch.py', 'catalogue.json']) { const to = path.join(STATE, f), tmp = `${to}.new`; copyFileSync(path.join(HERE, f), tmp); if (f === 'run.sh') chmodSync(tmp, 0o755); renameSync(tmp, to); }
  writeJson(path.join(STATE, 'config.json'), { workspace: WS, board, inbox, claude, model: a.model, plan: a.plan, launcher: by.how, ...(by.app ? { app: by.app } : {}), kinds: a.kinds, counts: Object.fromEntries(cat.kinds.filter((k) => a.kinds.includes(k.id)).map((k) => [k.id, t.times[k.id]?.length || 0])), custom, from: t.from, to: t.to, applyAt: t.times.apply || [], installed: new Date().toISOString() });
  for (const [label, x] of jobs) if (!same.has(label)) writeFileSync(file(label), x);
  // The board: its switches match what was chosen, and it shows the timetable.
  const sf = path.join(board, 'settings.json'), s = readJson(sf, {}), xWasOn = s.bookmarks?.on === true;
  // --keep-switches (the Settings page): a switch the person already set on the board stays as they set it.
  const chosen = { apply: a.kinds.includes('apply'), search: a.kinds.includes('search') || a.kinds.includes('feeds'), linkedin: a.kinds.includes('linkedin'), sites: a.kinds.includes('sites'), skipped: a.kinds.includes('wrapup') };
  s.runs = has('--keep-switches') ? { ...chosen, ...(s.runs || {}) } : { ...(s.runs || {}), ...chosen };
  s.sites = [...(Array.isArray(s.sites) ? s.sites : []), ...a.sites.map((c) => ({ id: c.id, name: c.name, url: c.url, on: true, added: new Date().toISOString().slice(0, 10) }))];
  s.bookmarks = { ...(s.bookmarks || {}), folders: a.xAll, on: a.kinds.includes('bookmarks') && a.xOn && a.xAll.length > 0, ...(a.xFolders.length || (a.xOn && !xWasOn) ? { accepted: new Date().toISOString().slice(0, 10) } : {}) };
  if (s.bookmarks.on) delete s.bookmarks.paused;
  s.linkedin = { invites: a.linkedin.includes('invites'), messages: a.linkedin.includes('messages'), easyApply: a.linkedin.includes('easy-apply') };
  s.mail = { ...(s.mail || {}), reading: Boolean(mailReady) };
  s.updated = new Date().toISOString();
  writeJson(sf, s);
  const kinds = {};
  for (const k of cat.kinds) if (t.times[k.id]?.length) kinds[k.setting] = [...new Set([...(kinds[k.setting] || []), ...t.times[k.id]])].sort();
  writeJson(path.join(board, 'timetable.json'), { updated: new Date().toISOString(), plan: cat.plans[a.plan].name, planId: a.plan, from: t.from, to: t.to, kinds, byKind: t.times, custom: Object.keys(custom), days, sitesMax: a.maxSites });
  const pf = path.join(WS, 'profile', 'config.json'), p = readJson(pf, null);
  if (p) { p.mode = 'scheduled'; p.scheduled = { ...(p.scheduled || {}), installed: true, wanted: true, plan: a.plan, window: `${t.from}-${t.to}`, installed_on: new Date().toISOString().slice(0, 10) }; writeJson(pf, p); }
  // A load fails when the check has just loaded the job, perhaps with its old times: unloaded and loaded again. One that
  // still fails stays on the list. The check itself ("watch") starts as it loads, so it goes last, after the list is right.
  const bad = [], load = (label) => {
    const go = () => launchctl('bootstrap', `gui/${uid}`, file(label));
    let r = go(); if (r.status !== 0 && going(label)) return later.push(label);
    if (r.status !== 0) { launchctl('bootout', `gui/${uid}/${label}`); r = go(); }
    if (r.status !== 0) { bad.push(label); say(`  could not load ${label}: ${(r.stderr || '').trim()}`); }
  };
  const todo = CTL ? jobs.map(([l]) => l).filter((l) => !same.has(l) && !later.includes(l)) : [];
  todo.filter((l) => l !== `${PREFIX}.watch`).forEach(load); list([...later, ...bad.filter(timed)]); todo.filter((l) => l === `${PREFIX}.watch`).forEach(load);
  say(`\nInstalled ${jobs.length} jobs${bad.length ? `, ${bad.length} not loaded (see above)` : !CTL ? ' (scratch home: written, not loaded)' : ', all loaded'}.`);
  if (later.length) say(`  Note: going now: ${later.map((l) => cat.kinds.find((k) => `${PREFIX}.${k.id}` === l)?.name || 'a waiting run').join(', ')}. It carries on, and the change starts when it has ended.`);
  say('Next: "npm run runs -- test" starts one short test run now, so macOS asks for its permissions while you are here.');
  say('To stop everything: "npm run runs -- uninstall". To change the times: run install again.');
}

function status() {
  const files = ownPlists(), cfg = readJson(path.join(STATE, 'config.json'), null);
  if (!files.length) { say('Scheduled runs are not installed. Nothing starts on its own. "npm run runs -- plan" shows a suggested timetable.'); return; }
  say(`Scheduled runs are installed${cfg?.plan ? ` (${cat.plans[cfg.plan]?.name || cfg.plan}, ${cfg.from} to ${cfg.to})` : ''}.`);
  const settings = readJson(path.join(BOARD(), 'settings.json'), {});
  for (const f of files) {
    const label = f.replace(/\.plist$/, ''), text = readFileSync(path.join(AGENTS, f), 'utf8');
    const times = [...text.matchAll(/<key>Hour<\/key><integer>(\d+)<\/integer><key>Minute<\/key><integer>(\d+)<\/integer>/g)].map((m) => `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}`);
    const kind = cat.kinds.find((k) => `${PREFIX}.${k.id}` === label);
    const off = kind && (kind.id === 'bookmarks' ? settings.bookmarks?.on !== true : settings.runs?.[kind.setting] === false) ? '  (off in Settings on the board)' : '';
    say(`  ${(kind?.name || label).padEnd(22)} ${loaded(label) ? 'loaded    ' : 'NOT loaded'} ${times.join('  ')}${off}`);
  }
  const stale = ['run.sh', 'watch.py', 'catalogue.json'].filter((f) => !existsSync(path.join(STATE, f)) || readFileSync(path.join(STATE, f), 'utf8') !== readFileSync(path.join(HERE, f), 'utf8'));
  if (stale.length) say(`  The installed copy of ${stale.join(', ')} is older than this folder's. Run "npm run runs -- install" again to update it.`);
  const sites = listSites(BOARD());
  if (sites.length) say(`  Job sites of your own: ${sites.map((x) => `${x.name} (${x.paused ? 'paused by a run' : x.on ? 'on' : 'off'})`).join(', ')}.${files.includes(`${PREFIX}.sites.plist`) ? '' : ' Site Reader is not installed: run "npm run runs -- install" and choose it.'}`);
  const xb = getBookmarks(BOARD());
  if (xb.folders.length || xb.paused) say(`  X bookmarks: ${xb.on ? 'on' : xb.paused ? `paused by a run (${xb.paused.why})` : 'off'}${xb.folders.length ? `, folders ${xb.folders.map((x) => `"${x}"`).join(', ')}` : ''}.${files.includes(`${PREFIX}.bookmarks.plist`) ? '' : ' Bookmark Reader is not installed: run "npm run runs -- install" and choose it.'}`);
  if (cfg?.workspace && path.resolve(cfg.workspace) !== WS) say(`  Installed for another folder: ${cfg.workspace}`);
  const st = readJson(path.join(BOARD(), 'runs-status.json'), {});
  if (st.limit) say(`  Claude's 5-hour limit is in force: runs start again at ${st.limit.resets.slice(11)}.`);
  if (st.hold) say(`  A hold is on until ${st.hold.slice(11)}.`);
  say(`  Logs: ${LOGS}`);
}

function uninstall() {
  const files = ownPlists();
  if (!files.length) { say('Scheduled runs are not installed; nothing to remove.'); return; }
  if (DRY) { say('Dry run. Would unload and delete:'); files.forEach((f) => say(`  ${path.join(AGENTS, f)}`)); return; }
  // Unloaded, its file deleted, unloaded again: a check at that moment may have loaded it back while the file was there.
  for (const f of files) { const out = () => launchctl('bootout', `gui/${uid}/${f.replace(/\.plist$/, '')}`); out(); rmSync(path.join(AGENTS, f)); out(); say(`removed ${f}`); }
  for (const l of waiting()) launchctl('bootout', `gui/${uid}/${l}`);
  for (const f of ['launch-queue', 'limit-until', 'pause-until', 'hold', 'held.json', 'reload']) rmSync(path.join(STATE, f), { force: true });
  const board = BOARD(); rmSync(path.join(board, 'timetable.json'), { force: true }); rmSync(path.join(board, 'runs-status.json'), { force: true });
  const pf = path.join(WS, 'profile', 'config.json'), p = readJson(pf, null);
  if (p) { p.mode = 'manual'; p.scheduled = { ...(p.scheduled || {}), installed: false }; writeJson(pf, p); }
  say(`Nothing starts on its own now. Your data, the logs (${LOGS}) and the settings in ${STATE} were left as they are.`);
}

const passToWatch = (...a) => { if (!existsSync(path.join(STATE, 'watch.py'))) fail('scheduled runs are not installed.'); process.exit(spawnSync(which('python3') || 'python3', [path.join(STATE, 'watch.py'), ...a], { stdio: 'inherit' }).status ?? 1); };

if (cmd === 'plan') {
  let t; try { t = suggest({ plan: opt('--plan') || 'pro', kinds: opt('--runs')?.split(','), from: opt('--from') || '08:00', to: opt('--to') || '22:00', counts: Object.fromEntries(opts('--count').map((c) => { const [k, v] = c.split('='); return [k, Number(v)]; })) }); } catch (e) { fail(e.message); }
  if (has('--json')) say(JSON.stringify(t, null, 2));
  else { say(`Suggested for ${cat.plans[t.plan].name}, ${t.from} to ${t.to}:`); table(t.times); t.notes.forEach((n) => say(`  Note: ${n}`)); say('Nothing was changed. "npm run runs -- install" asks before installing.'); }
} else if (cmd === 'install') await install();
else if (cmd === 'status') status();
else if (cmd === 'uninstall') uninstall();
else if (cmd === 'test') { if (!existsSync(path.join(STATE, 'run.sh'))) fail('scheduled runs are not installed.'); say('Starting one test run (it starts Claude, lists the browser\'s tabs and stops). Allow what macOS asks for.');
  // Started the way timed runs are, so macOS asks its questions of the program that will start them, not of this terminal.
  const how = readJson(path.join(STATE, 'config.json'), {}).launcher || 'terminal';
  if (how !== 'terminal' && !SCRATCH && loaded(`${PREFIX}.launch`)) {
    const q = path.join(STATE, 'launch-queue'), waiting = existsSync(q) ? readFileSync(q, 'utf8') : '';
    if (!/^--test /m.test(waiting)) writeFileSync(q, `${waiting}--test 0\n`);
    launchctl('kickstart', `gui/${uid}/${PREFIX}.launch`);
    say(`It runs in the background${how === 'app' ? ', started by the Grind app' : ''}: a notification tells you how it ended, and so does the last line of ${path.join(LOGS, 'runs.log')}.`); process.exit(0);
  }
  process.exit(spawnSync('/bin/zsh', [path.join(STATE, 'run.sh'), '--test'], { stdio: 'inherit' }).status ?? 1); }
else if (cmd === 'hold') passToWatch('--hold', args[1] || '2');
else if (cmd === 'release') passToWatch('--release');
else fail(`unknown command: ${cmd}. Commands: plan, install, status, test, hold, release, uninstall.`);
