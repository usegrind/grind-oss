#!/usr/bin/env node
// Answer board server. Serves the board and saves every answer the moment it is given.
//
//   node serve.mjs --workspace <dir> [--dir <board data dir>] [--port 8795]
//
// Reads <workspace>/answer-board/questions.json, writes <workspace>/answer-board/answers.json (and answers.md for
// reading), and saves uploads under <workspace>/answer-board/files/<question-id>/. Listens on 127.0.0.1 only.
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, statSync, mkdtempSync, rmSync, readdirSync, copyFileSync, realpathSync, unlinkSync, chmodSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { runClaude, jsonIn, CLAUDE, setPay } from './claude.mjs';
import { AGENTS, CODEX, AGY, codexStarts, CHOICES, EFFORTS, TOOL_WORDS, pickOf, startAgent, promptFor, planIn, withoutPlan } from './chat.mjs';
import { connectStatus, setClientConnection } from './agents-connect.mjs';
import { getAgentsUsage } from './usage.mjs';
import { DEFAULT_ORDER, normalizeOrder, lineup, askInTurn, atLimit, limitUntil, modelNow } from './agent-router.mjs';
import { addressOk, sendIMessage, phoneDue, lastLines } from './phone.mjs';
import { listCalendars, addEvent, moveEvent, eventOf } from './calendar.mjs';
import { driveFolders, rootOk as driveRootOk, FOLDER as DRIVE_FOLDER } from './drive.mjs';
import { cardOver, soonestDay } from './closing.mjs';
import { placed as mailPlaced } from './mail-verdicts.mjs';
import { getsPick } from './pickable.mjs';
import { tokenOk as notionTokenOk, tokenRead as notionTokenRead, tokenWrite as notionTokenWrite, tokenDrop as notionTokenDrop, sharedPages as notionPages, sync as notionSync, csvRows } from './notion.mjs';
import { xaiKeyOk, xaiKeyRead, xaiKeyWrite, xaiKeyDrop, grokModels, forgetGrokModels, grokModelName, startGrokKey, promptForGrok, voiceRules } from './grok.mjs';
import { keyStore } from './keys.mjs';
import { enqueue as actEnqueue, readQueue as actQueue } from './act.mjs';
import { goToTab } from './tabs.mjs';
import { BUNDLE, isLinkedIn, openUrl, pageState, readBrowsers, runsIn } from './browsers.mjs';
import { decide as onceDecide, draftHash as onceDraftHash, sentNote as onceSentNote } from './once.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : def; };
const WS = path.resolve(arg('workspace', '.'));
const DIR = path.resolve(arg('dir', path.join(WS, 'answer-board'))); // --dir: board data outside the workspace (a login item can't read an external drive)
const QUESTIONS = path.join(DIR, 'questions.json');
const ANSWERS = path.join(DIR, 'answers.json');
const FILES = path.join(DIR, 'files');
const ROOT = path.join(HERE, '..');
const BOARD = path.join(ROOT, 'board');
const buildOf = () => { try { const st = statSync(path.join(BOARD, 'index.html')); return `${Math.round(st.mtimeMs)}-${st.size}`; } catch { return ''; } };   // the page's version
const PORT = Number(arg('port', readConfig().port || 8795));
const MAX_BODY = 15 * 1024 * 1024;
const LEADS = path.join(DIR, 'leads.json'), LEAD_STATE = path.join(DIR, 'leads-state.json');
const PICKS = path.join(DIR, 'picks.json'), CONTEXT = path.join(DIR, 'context');
const RESUME = path.join(DIR, 'resume.json');
const INTERVIEWS = path.join(DIR, 'interviews.json'), IV_STATE = path.join(DIR, 'interviews-state.json'), PRACTICE = path.join(DIR, 'practice.json');
// Results: what came back after a test or
// an interview, added on its page (screenshots, a link, notes). Saved here at once, in interviews-state.json and <dir>/results/<id>/;
// an act item (card result:<interview>:<result>) asks the next run to copy it into the role's folder (applications/<role>/results/
// and interview.json "results") and to write a short read for the role. interviews.mjs brings recorded ones back with their images.
const RESULTS = path.join(DIR, 'results');
const RES_IMG = { 'image/png': '.png', 'image/jpeg': '.jpg' };   // only endings the records gate takes as a record
const resId = (v) => (/^r[a-z0-9]{4,20}$/.test(String(v || '')) ? String(v) : '');
const resDir = (id) => path.join(RESULTS, String(id).replace(/[^a-z0-9-]/gi, '-').slice(0, 120));
const resFile = (rid) => new RegExp(`^${rid}-[a-z0-9]{1,16}\\.(png|jpg)$`);
const SETTINGS = path.join(DIR, 'settings.json');
const COUNTRIES = new Set('Afghanistan|Albania|Algeria|Andorra|Angola|Antigua and Barbuda|Argentina|Armenia|Australia|Austria|Azerbaijan|Bahamas|Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia and Herzegovina|Botswana|Brazil|Brunei|Bulgaria|Burkina Faso|Burundi|Cabo Verde|Cambodia|Cameroon|Canada|Central African Republic|Chad|Chile|China|Colombia|Comoros|Congo|Costa Rica|Croatia|Cuba|Cyprus|Czechia|Democratic Republic of the Congo|Denmark|Djibouti|Dominica|Dominican Republic|Ecuador|Egypt|El Salvador|Equatorial Guinea|Eritrea|Estonia|Eswatini|Ethiopia|Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Grenada|Guatemala|Guinea|Guinea-Bissau|Guyana|Haiti|Honduras|Hong Kong|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy|Ivory Coast|Jamaica|Japan|Jordan|Kazakhstan|Kenya|Kiribati|Kosovo|Kuwait|Kyrgyzstan|Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein|Lithuania|Luxembourg|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Marshall Islands|Mauritania|Mauritius|Mexico|Micronesia|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar|Namibia|Nauru|Nepal|Netherlands|New Zealand|Nicaragua|Niger|Nigeria|North Korea|North Macedonia|Norway|Oman|Pakistan|Palau|Palestine|Panama|Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Qatar|Romania|Russia|Rwanda|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Samoa|San Marino|Sao Tome and Principe|Saudi Arabia|Senegal|Serbia|Seychelles|Sierra Leone|Singapore|Slovakia|Slovenia|Solomon Islands|Somalia|South Africa|South Korea|South Sudan|Spain|Sri Lanka|Sudan|Suriname|Sweden|Switzerland|Syria|Taiwan|Tajikistan|Tanzania|Thailand|Timor-Leste|Togo|Tonga|Trinidad and Tobago|Tunisia|Turkey|Turkmenistan|Tuvalu|Uganda|Ukraine|United Arab Emirates|United Kingdom|United States|Uruguay|Uzbekistan|Vanuatu|Vatican City|Venezuela|Vietnam|Yemen|Zambia|Zimbabwe'.split('|'));   // Country Scout: the countries a person may pick
const SETTING_OK = [[/^appearance\.nav$/, (v) => v === 'side' || v === 'rail'], [/^browser\.links$/, (v) => v === 'default' || (typeof v === 'string' && BUNDLE.test(v))], [/^browser\.runs$/, (v) => v === 'auto' || (typeof v === 'string' && BUNDLE.test(v))], [/^runAgents\.(apply|search|linkedin|sites|skipped)$/, (v) => ['claude', 'codex'].includes(v)], [/^agentRouting\.autoFallback$/, (v) => typeof v === 'boolean'], [/^agentRouting\.order$/, (v) => Array.isArray(v) && v.length === DEFAULT_ORDER.length && new Set(v).size === v.length && v.every((x) => DEFAULT_ORDER.includes(x))],
  [/^scout\.countries$/, (v) => Array.isArray(v) && v.length <= 195 && new Set(v).size === v.length && v.every((c) => COUNTRIES.has(c))], [/^dailyGoal$/, (v) => Number.isInteger(v) && v >= 5 && v <= 120], [/^runs\.(apply|search|linkedin|sites|skipped|backToBack|actNow|lowPower)$/, (v) => typeof v === 'boolean'], [/^runs\.perApplyRun$/, (v) => [1, 2, 3].includes(v)], [/^spaces\.(leads|grants|scholarships|hackathons)\.on$/, (v) => typeof v === 'boolean'], [/^spaces\.(jobs|leads|grants|scholarships|hackathons)\.hue$/, (v) => [248, 268, 288, 320, 350, 158, 185, 205].includes(v)], [/^leadGroups\.[a-z]{2,20}$/, (v) => typeof v === 'boolean'], [/^linkedin\.(invites|messages|easyApply)$/, (v) => typeof v === 'boolean'], [/^mail\.reading$/, (v) => typeof v === 'boolean']];
const PROFILE = path.join(DIR, 'profile.json');
const WHISPER = [process.env.GRIND_WHISPER, '/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].find((p) => p && existsSync(p)) || '', FFMPEG = process.env.GRIND_WHISPER ? '' : ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find((p) => existsSync(p)) || '';   // inside the app every Mac behaves the same: no Homebrew tool is used
const AFCONVERT = existsSync('/usr/bin/afconvert') ? '/usr/bin/afconvert' : '';
const WMODELS = [process.env.GRIND_SPEECH_MODEL, path.join(os.homedir(), 'Library/Application Support/Grind/whisper/ggml-small.en.bin'), path.join(os.homedir(), 'Library/Application Support/Grind/whisper/ggml-small.en.bin')].filter(Boolean);
const wmodel = () => WMODELS.find((p) => existsSync(p)) || '';   // looked up each time: the app may fetch the model while the board runs
const speechReady = () => Boolean(WHISPER && (FFMPEG || AFCONVERT) && wmodel());
const ME = readConfig().person || {};
const NAME = ME.name || 'the person';
const [SUBJ, OBJ, POSS] = Array.isArray(ME.pronouns) && ME.pronouns.length === 3 ? ME.pronouns : ['they', 'them', 'their'];
const cap = (w) => w[0].toUpperCase() + w.slice(1);
const SUBJ_C = cap(SUBJ), POSS_C = cap(POSS);
const V = (one, many) => (SUBJ === 'they' ? many : one);
const WORK_EG = Array.isArray(ME.work) && ME.work.length ? ` (for example ${ME.work.join(', ')})` : '';   // their projects and employers
const ROLE_FAMILY = ME.headline ? ME.headline.toLowerCase() : 'their kind of';
// Names whisper should spell right ("Northwind" came back as "Z-Crest" without it): the person's own list.
const WPROMPT = ME.spell || '';
const MAIL = path.resolve(arg('inbox', path.join(os.homedir(), 'Library/Application Support/Grind/inbox')), 'mail');
// Emailed codes on their cards, from the mail watcher's codes.json: the
// company named in the email's subject ("... your application to Example Labs"; the file's own company field is not reliable,
// so a code whose subject names no application is left out), the code, when it came, and new, used or expired (unused for 48
// hours counts as expired). The last 7 days only.
// Only this Mac's board reads them; the phone messages still never carry a code.
const CODES = path.join(path.dirname(MAIL), 'codes.json');
function codesRead() {
  const all = readJson(CODES, []); if (!Array.isArray(all)) return [];
  const since = Date.now() - 7 * 864e5;
  return all.map((c) => {
    const raw = String(c.received || '').trim(), utc = Date.parse(raw.replace(/\s*UTC$/i, 'Z').replace(' ', 'T')), at = Number.isFinite(utc) ? utc : Date.parse(raw);
    const co = (/application to (.+?)\s*$/i.exec(String(c.subject || '')) || [])[1] || '';
    const status = c.status === 'used' ? 'used' : c.status === 'expired' || (Number.isFinite(at) && Date.now() - at > 48 * 3600e3) ? 'expired' : 'new';
    return { co: co.trim().slice(0, 120), code: String(c.code || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 12), at: Number.isFinite(at) ? new Date(at).toISOString() : '', status };
  }).filter((c) => c.code && c.co && Date.parse(c.at) > since);
}
const LEAD_STAGES = ['new', 'replied', 'talks', 'won', 'passed'];

// Claude: Grind works through Claude Code on this Mac, signed in by the person. What it reports (signed in, account, plan,
// how it is paid for) is read with "claude auth status", kept for a minute, and shown on the Settings page.
let claudeSeen = { found: Boolean(CLAUDE), signedIn: false, checked: '' }, claudeAt = 0, claudeBusy = null;
function checkClaude(force) {
  if (!CLAUDE) { claudeSeen = { found: false, signedIn: false, checked: new Date().toISOString() }; return Promise.resolve(claudeSeen); }
  if (!force && Date.now() - claudeAt < 60000) return Promise.resolve(claudeSeen);
  if (claudeBusy) return claudeBusy;
  claudeBusy = new Promise((ok) => execFile(CLAUDE, ['auth', 'status', '--json'], { timeout: 15000, env: { ...process.env, HOME: os.homedir() } }, (e, out) => {
    let j = {}; try { j = JSON.parse(String(out || '{}')); } catch { /* not signed in prints no JSON on some versions */ }
    claudeSeen = { found: true, signedIn: j.loggedIn === true, email: typeof j.email === 'string' ? j.email : '', plan: String(j.planTier || j.subscriptionType || ''), paidBy: j.authMethod === 'claude.ai' ? 'plan' : j.loggedIn ? 'api' : '', checked: new Date().toISOString() };
    claudeAt = Date.now(); claudeBusy = null; ok(claudeSeen);
  }));
  return claudeBusy;
}
checkClaude(true);

// Paying per use: the person's own Anthropic API key, kept in the computer's own password store and nowhere else
// (keys.mjs), read only when an ask is about to start, and never sent to the page. settings.json holds the choice, the cap per ask and the key's last 4.
const keyOk = (k) => typeof k === 'string' && /^sk-ant-[A-Za-z0-9_-]{24,300}$/.test(k);
const { read: keyRead, write: keyWrite, drop: keyDrop } = keyStore(process.env.GRIND_KEY_SERVICE || 'Grind Source Anthropic API key', 'grind', keyOk);   // another name only for the board's own checks
const payNow = () => { const c = readJson(SETTINGS, {}).claude || {}; return { billing: c.billing === 'api' ? 'api' : 'plan', budget: [1, 2, 5, 10, 20].includes(c.budget) ? c.budget : 2, last4: typeof c.last4 === 'string' ? c.last4 : '' }; };
setPay(() => { const p = payNow(); if (p.billing !== 'api') return null; const k = keyRead(); return k ? { apiKey: k, budget: p.budget } : null; });
const sameOrigin = (req) => { const o = req.headers.origin; return !o || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(o); };   // a page on another site may not touch the key

// The Node the other apps start Grind's tool server with: a path that lasts. Not a shell's short-lived link, and not
// Homebrew's numbered folder, which is gone after its next upgrade, when one of the two usual links leads to the same Node.
const NODE_REAL = (() => { const real = (f) => { try { return realpathSync(f); } catch { return ''; } }, me = real(process.execPath) || process.execPath; return ['/opt/homebrew/bin/node', '/usr/local/bin/node'].find((f) => real(f) === me) || me; })();
const MCP_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mcp.mjs');   // the read-only MCP server beside this file
function readConfig() { try { return JSON.parse(readFileSync(path.join(DIR, 'config.json'), 'utf8')); } catch { return {}; } }
let actTimer = null;
function actNow(card, text) {
  if (readJson(SETTINGS, {}).runs?.actNow === false) return null;
  const item = actEnqueue(DIR, card, text);
  const a = readConfig().act, own = (() => { try { return Boolean(a?.dir) && realpathSync(a.dir) === realpathSync(DIR); } catch { return false; } })();
  if (a?.queue && a?.job && own) {
    clearTimeout(actTimer);
    actTimer = setTimeout(() => {
      try {
        let lines = []; try { lines = readFileSync(a.queue, 'utf8').split('\n').filter(Boolean); } catch { /* no queue yet */ }
        if (!lines.some((l) => l.split(' ')[0] === '--act')) writeFileSync(a.queue, [...lines, '--act 0'].join('\n') + '\n');
        execFile('/bin/launchctl', ['kickstart', `gui/${process.getuid()}/${a.job}`], () => {});
      } catch { /* the next timed run, or the scheduler's own check, picks the item up */ }
    }, 20000);
  }
  return item;
}
const readJson = (p, fallback) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fallback; } };
const RUNS_CLI = path.join(WS, 'kit', 'runs', 'runs.mjs'), RUNS_CAT = path.join(WS, 'kit', 'runs', 'catalogue.json');
const RUNS_HOME = process.env.GRIND_HOME || os.homedir();   // GRIND_HOME: a scratch home for the board's own checks; nothing is loaded then
const RUNS_STATE = path.join(RUNS_HOME, 'Library', 'Application Support', 'grind', 'runs');
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/, WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
function autoRuns() {
  if (!existsSync(RUNS_CLI)) return null;
  let cfgNow = {}; try { cfgNow = JSON.parse(readFileSync(path.join(DIR, 'config.json'), 'utf8')); } catch { /* no config */ }
  if (cfgNow.autoRuns === false) return null;
  const cat = readJson(RUNS_CAT, null); if (!cat) return null;
  const inst = readJson(path.join(RUNS_STATE, 'config.json'), null), tt = readJson(path.join(DIR, 'timetable.json'), null);
  const on = Boolean(inst && tt && existsSync(path.join(RUNS_HOME, 'Library', 'LaunchAgents', `${cat.label_prefix}.watch.plist`)));
  const st = readJson(SETTINGS, {});
  const eligible = (k) => k.id === 'linkedin' ? st.runs?.linkedin === true : k.id === 'sites' ? (st.sites || []).length > 0 : k.id === 'bookmarks' ? (st.bookmarks?.folders || []).length > 0 : true;
  return { on, launcher: on ? inst.launcher || 'terminal' : '', plan: (on && (tt.planId || inst.plan)) || '', plans: Object.entries(cat.plans).map(([id, v]) => [id, v.name]),
    lowPower: cat.low_power ? { on: typeof st.runs?.lowPower === 'boolean' ? st.runs.lowPower : cat.low_power.on_by_default?.[(on && (tt.planId || inst.plan)) || ''] === true, per: cat.low_power.per_apply_run.includes(st.runs?.perApplyRun) ? st.runs.perApplyRun : cat.low_power.default_per_run, choices: cat.low_power.per_apply_run } : null,   // low-power mode: only where this folder's runs know it
    from: (on && tt.from) || '08:00', to: (on && tt.to) || '22:00', custom: (on && tt.custom) || [],
    kinds: cat.kinds.map((k) => ({ id: k.id, name: k.name, setting: k.setting, says: k.says || '', eligible: eligible(k), suggested: k.per_day || {}, times: (on && tt.byKind?.[k.id]) || [], days: (on && tt.days?.[k.id]) || [], when: (on && st.schedule?.[k.id]) || null })) };
}
function refreshRuns() {
  const from = path.dirname(RUNS_CLI), files = ['watch.py', 'run.sh', 'catalogue.json'], fresh = (f) => path.join(RUNS_STATE, `${f}.new`);
  try {
    for (const f of files) { copyFileSync(path.join(from, f), fresh(f)); if (f === 'run.sh') chmodSync(fresh(f), 0o755); }
    const cfg = path.join(RUNS_STATE, 'config.json'), inst = JSON.parse(readFileSync(cfg, 'utf8')), tt = readJson(path.join(DIR, 'timetable.json'), {});
    writeAtomic(cfg, JSON.stringify({ ...inst, from: inst.from || tt.from, to: inst.to || tt.to, applyAt: tt.byKind?.apply || [] }, null, 2) + '\n');
    for (const f of files) renameSync(fresh(f), path.join(RUNS_STATE, f));
    return '';
  } catch (e) {
    for (const f of files) rmSync(fresh(f), { force: true });
    return e.code === 'ENOENT' ? `${path.basename(e.path || '').replace(/\.new$/, '')} is missing` : e.code === 'ENOSPC' ? 'this Mac is out of space' : e.code ? `${path.basename(e.path || '').replace(/\.new$/, '') || 'a file'} could not be ${e.syscall === 'copyfile' || e.syscall === 'read' ? 'copied' : 'written'}` : e.message.split('\n')[0];
  }
}
function runsFollowFolder() {
  const from = path.dirname(RUNS_CLI), same = (f) => { try { return readFileSync(path.join(from, f)).equals(readFileSync(path.join(RUNS_STATE, f))); } catch { return false; } }, real = (p) => { try { return realpathSync(p); } catch { return p; } };
  if (!autoRuns()?.on || ['run.sh', 'watch.py', 'catalogue.json'].every(same)) return;
  const ws = readJson(path.join(RUNS_STATE, 'config.json'), {}).workspace; if (ws && real(ws) !== real(WS)) return;
  const error = refreshRuns(); console.log(error ? `The runs were not brought up to this folder's version: ${error}. They carry on as they were.` : 'The runs were brought up to this folder\'s version.');
}
function autoRunsSave(input) {
  const cat = readJson(RUNS_CAT, null), now = autoRuns();
  if (!cat || !now) return { code: 400, error: 'Automatic runs are not part of this board.' };
  const run = (args) => spawnSync(process.execPath, [RUNS_CLI, ...args], { cwd: WS, encoding: 'utf8', timeout: 90000, env: process.env });
  const said = (r) => ((r.stderr || '').trim().split('\n').filter(Boolean).at(-1) || (r.stdout || '').trim().split('\n').filter(Boolean).at(-1) || 'the installer stopped').replace(/^runs: /, '');
  if (input.action === 'off') { const r = run(['uninstall']); return r.status === 0 ? { code: 200 } : { code: 500, error: said(r) }; }
  if (input.action !== 'on') return { code: 400, error: 'not an action' };
  const plan = String(input.plan || now.plan || ''); if (!cat.plans[plan]) return { code: 400, error: 'Pick your Claude plan first.' };
  const from = String(input.from || now.from), to = String(input.to || now.to); if (!CLOCK.test(from) || !CLOCK.test(to)) return { code: 400, error: 'Times are on the 24-hour clock, like 08:30.' };
  const kinds = now.kinds.filter((k) => k.eligible), args = ['install', '--yes', '--keep-switches', '--plan', plan, '--from', from, '--to', to, '--runs', kinds.map((k) => k.id).join(','), '--mail', readJson(SETTINGS, {}).mail?.reading === true ? 'on' : 'off'];
  const counts = input.counts && typeof input.counts === 'object' ? input.counts : {}, times = input.times && typeof input.times === 'object' ? input.times : {};
  for (const k of kinds) {
    if (Array.isArray(times[k.id])) { const list = times[k.id].map(String); if (list.length > 12 || list.some((t) => !CLOCK.test(t))) return { code: 400, error: 'Up to 12 times for a kind of run, each like 08:30.' }; args.push('--times', `${k.id}=${list.join(',')}`); continue; }
    if (counts[k.id] !== undefined) { const n = Number(counts[k.id]); if (!Number.isInteger(n) || n < 0 || n > 12) return { code: 400, error: 'A count from 0 to 12.' }; args.push('--count', `${k.id}=${n}`); continue; }
    if (now.on && now.custom.includes(k.id) && times[k.id] !== null) args.push('--times', `${k.id}=${k.times.join(',')}`);
    else if (now.on) args.push('--count', `${k.id}=${k.times.length}`);
  }
  const days = input.days && typeof input.days === 'object' ? input.days : {};
  for (const k of kinds) {
    const d = Array.isArray(days[k.id]) ? days[k.id].map(String) : days[k.id] === null || !k.days.length ? WEEK : k.days;
    if (!d.length || d.length > 7 || d.some((x) => !WEEK.includes(x))) return { code: 400, error: 'Days are mon to sun, at least one.' };
    args.push('--days', `${k.id}=${d.join(',')}`);
  }
  // A run's own window and frequency, as the person chose them in its sheet, kept to show them again (the installer
  // only knows the times). Exact times or a count given without one replace it.
  const when = input.when && typeof input.when === 'object' ? input.when : {};
  for (const [id, w] of Object.entries(when)) {
    if (!kinds.some((k) => k.id === id) || !w || typeof w !== 'object') return { code: 400, error: 'Not a run on this board.' };
    if (id === 'wrapup' && w.count !== 1) return { code: 400, error: 'Day Wrap-up runs once a day.' };
    if (!Array.isArray(times[id]) || times[id].length > w.count) return { code: 400, error: 'Send the times with the window.' };
    if (!(w.all === true || (CLOCK.test(String(w.from)) && CLOCK.test(String(w.to)))) || !Number.isInteger(w.count) || w.count < 1 || w.count > 12) return { code: 400, error: 'A window like 08:00 to 22:00, or round the clock, and 1 to 12 a day.' };
  }
  const r = run(args);
  if (r.status === 0) {
    const s = readJson(SETTINGS, {}); s.schedule = { ...(s.schedule || {}) };
    for (const k of kinds) { if (when[k.id]) s.schedule[k.id] = { all: when[k.id].all === true, ...(when[k.id].all === true ? {} : { from: String(when[k.id].from), to: String(when[k.id].to) }), count: when[k.id].count }; else if (times[k.id] !== undefined || counts[k.id] !== undefined) delete s.schedule[k.id]; }
    s.updated = new Date().toISOString(); writeAtomic(SETTINGS, JSON.stringify(s, null, 2) + '\n');
  }
  return r.status === 0 ? { code: 200, notes: (r.stdout || '').split('\n').filter((l) => /^\s+Note: /.test(l)).map((l) => l.replace(/^\s+Note: /, '')) } : { code: 400, error: said(r) };
}
const LINKS_FILE = path.join(WS, 'profile', 'links.md'), LINKS_TEMPLATE = path.join(WS, 'kit', 'templates', 'profile', 'links.md');
// A board kept outside the workspace (a login item cannot read an external drive) reads the copy the runs place in its
// context folder; an edit there is marked waiting, and the next run writes it into profile/links.md.
const LINKS_CTX = path.join(DIR, 'context', 'links.md'), LINKS_WAITING = path.join(DIR, 'context', 'links.waiting');
const linksTarget = () => (existsSync(LINKS_FILE) ? LINKS_FILE : existsSync(LINKS_CTX) ? LINKS_CTX : LINKS_FILE);
const linksText = () => { for (const f of [LINKS_FILE, LINKS_CTX, LINKS_TEMPLATE]) { try { return readFileSync(f, 'utf8'); } catch {} } return null; };
const LINK_KINDS = [['linkedin', 'LinkedIn', /(^|\.)(linkedin\.com|lnkd\.in)$/], ['x', 'X', /(^|\.)(x|twitter)\.com$/], ['behance', 'Behance', /(^|\.)behance\.net$/], ['dribbble', 'Dribbble', /(^|\.)dribbble\.com$/],
  ['figma', 'Figma Community', /(^|\.)figma\.com$/], ['loom', 'Loom', /(^|\.)loom\.com$/], ['github', 'GitHub', /(^|\.)github\.com$/], ['portfolio', 'Portfolio', null], ['cv', 'CV', null]];
function linksSection(text) {   // [start, end) of the lines under "## Links" (the first heading with that exact name)
  const lines = text.split('\n'), at = lines.findIndex((l) => /^##\s+Links\s*$/.test(l)); if (at < 0) return null;
  let end = lines.findIndex((l, i) => i > at && /^##\s/.test(l)); if (end < 0) end = lines.length;
  return { lines, at, end };
}
function linksRead() {
  const text = linksText(); if (text === null) return null;
  const sec = linksSection(text), out = {};
  if (sec) for (const l of sec.lines.slice(sec.at + 1, sec.end)) { const m = /^-\s+([^:]+):\s*(\S+)\s*$/.exec(l); const k = m && LINK_KINDS.find(([, label]) => label.toLowerCase() === m[1].trim().toLowerCase()); if (k) out[k[0]] = m[2]; }
  return { links: out, kinds: LINK_KINDS.map(([id, label]) => [id, label]), waiting: existsSync(LINKS_WAITING) };   // waiting: an edit not yet in profile/links.md
}
function linksSave(input) {
  let text = linksText(); if (text === null) return { code: 400, error: 'This board cannot read your profile, so links are kept in profile/links.md by hand.' };
  const kind = input && typeof input === 'object' && LINK_KINDS.find(([id]) => id === input.kind); if (!kind) return { code: 400, error: 'Not a kind of link.' };
  const raw = String(input.url ?? '').trim(); let url = '';
  if (raw) {
    let u; try { u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return { code: 400, error: 'That is not a web address.' }; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return { code: 400, error: 'Use a plain https address.' };
    if (kind[2] && !kind[2].test(u.hostname.toLowerCase())) return { code: 400, error: `That is not a ${kind[1]} address.` };
    if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(u.hostname)) return { code: 400, error: 'Use the public address.' };
    u.hash = ''; url = u.toString().replace(/\/$/, ''); if (url.length > 300) return { code: 400, error: 'That address is too long.' };
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'; text = text.replace(/\r\n/g, '\n');   // a Windows file stays a Windows file
  let sec = linksSection(text);
  if (!sec) { text = text.replace(/\s*$/, '') + '\n\n## Links\n'; sec = linksSection(text); }
  const body = sec.lines.slice(sec.at + 1, sec.end), re = (l) => { const m = /^-\s+([^:]+):/.exec(l); return m && m[1].trim().toLowerCase() === kind[1].toLowerCase(); };
  const i = body.findIndex(re);
  if (i >= 0) { if (url) body[i] = `- ${kind[1]}: ${url}`; else body.splice(i, 1); }
  else if (url) { let last = body.length; while (last > 0 && !body[last - 1].trim()) last--; body.splice(last, 0, `- ${kind[1]}: ${url}`); }
  const lines = [...sec.lines.slice(0, sec.at + 1), ...body, ...sec.lines.slice(sec.end)];
  const to = linksTarget(); mkdirSync(path.dirname(to), { recursive: true }); writeAtomic(to, lines.join('\n').replace(/\n/g, eol));
  if (to === LINKS_CTX) writeFileSync(LINKS_WAITING, new Date().toISOString() + '\n');
  return { code: 200 };
}
const AI_TOOLS = ['codex', 'grok', 'gemini'];
function setupSave(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { code: 400, error: 'Answers are a JSON object.' };
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 80) return { code: 400, error: 'Your name, up to 80 letters.' };
  const dob = input.dob ? String(input.dob) : '';
  if (dob && (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) || new Date(`${dob}T00:00:00Z`).toISOString().slice(0, 10) !== dob || dob > new Date().toISOString().slice(0, 10) || dob < '1900-01-01')) return { code: 400, error: 'A date of birth like 1994-05-20, or skip it.' };
  if (!['stays-on', 'laptop'].includes(input.computer)) return { code: 400, error: 'Pick the kind of computer.' };
  const all = input.all === true, from = all ? '00:00' : String(input.from || ''), to = all ? '00:00' : String(input.to || '');
  if (!all && (!CLOCK.test(from) || !CLOCK.test(to) || from === to)) return { code: 400, error: 'Two different times, like 08:00 and 22:00, or round the clock.' };
  const days = Array.isArray(input.days) ? [...new Set(input.days.map(String))] : [];
  if (!days.length || days.some((d) => !WEEK.includes(d))) return { code: 400, error: 'At least one day, mon to sun.' };
  const cat = readJson(RUNS_CAT, null), plan = String(input.plan || '');
  if (!['pro', 'max5', 'max20'].includes(plan) || (cat && !cat.plans[plan])) return { code: 400, error: 'Pick your Claude plan.' };
  const tools = Array.isArray(input.aiTools) ? [...new Set(input.aiTools.map(String))] : [];
  if (tools.some((t) => !AI_TOOLS.includes(t))) return { code: 400, error: 'Other AI tools are Codex, Grok or Gemini.' };
  const auto = input.automations === true;
  const s = readJson(SETTINGS, {});
  s.setup = { done: true, at: new Date().toISOString(), computer: input.computer, hours: all ? { all: true } : { all: false, from, to }, days: WEEK.filter((d) => days.includes(d)), plan, aiTools: tools, automations: auto, ...(dob ? { dob } : {}) };
  s.updated = new Date().toISOString(); writeAtomic(SETTINGS, JSON.stringify(s, null, 2) + '\n');
  writeAtomic(PROFILE, JSON.stringify({ ...readJson(PROFILE, {}), name, updated: new Date().toISOString() }, null, 2) + '\n');
  if (!auto) return { code: 200, notes: [] };
  const now = autoRuns(); if (!now) return { code: 200, notes: ['Automatic runs are not part of this board; nothing was installed.'] };
  const dayList = days.length < 7 ? Object.fromEntries(now.kinds.filter((k) => k.eligible).map((k) => [k.id, WEEK.filter((d) => days.includes(d))])) : {};
  const r = autoRunsSave({ action: 'on', plan, from, to, days: dayList });
  return r.code === 200 ? { code: 200, notes: r.notes || [] } : { code: 200, notes: [`Your answers are saved, but the runs were not installed: ${r.error}. Try again from Settings, Automatic runs.`] };
}
const CHATS = path.join(DIR, 'chats.json');
// The conversations file; a damaged one is kept beside it (never silently replaced) and the chat starts afresh.
function readChats() {
  let raw; try { raw = readFileSync(CHATS, 'utf8'); } catch { return { chats: [] }; }
  try { const j = JSON.parse(raw); if (j && Array.isArray(j.chats)) return { ...j, chats: j.chats.filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages)) }; } catch {}   // a chat missing its messages is left out
  try { renameSync(CHATS, `${CHATS}.damaged-${Date.now()}`); } catch {}
  return { chats: [] };
}
// The board's cards as an agent sees them: open ones first, each with whether it is answered.
function chatCards() {
  const q = readJson(QUESTIONS, { questions: [] }).questions, a = readJson(ANSWERS, {});
  return q.map((x) => ({ id: x.id, text: x.text, type: x.type, options: Array.isArray(x.options) ? x.options.map(String) : [], help: x.help || '', roles: Array.isArray(x.roles) ? x.roles.map((r) => ({ company: r.company, title: r.title })) : [], answered: Boolean(a[x.id] && (a[x.id].value || a[x.id].skip)) }));
}
const chatFacts = () => { for (const f of [path.join(DIR, 'context', 'facts.md'), path.join(WS, 'profile', 'facts.md')]) { try { return readFileSync(f, 'utf8'); } catch {} } return ''; };
// Phone notifications by iMessage (phone.mjs): settings.json "phone": { on, to }. Checked every minute while it is on.
const PHONE_SENT = path.join(DIR, 'phone-sent.json');
const phoneSet = () => { const p = readJson(SETTINGS, {}).phone || {}; return { on: p.on === true && addressOk(p.to), to: addressOk(p.to) ? p.to : '' }; };
const RUNS_LOGS = [process.env.GRIND_RUNS_LOG, path.join(RUNS_HOME, 'Library', 'Logs', 'grind', 'runs.log')].filter(Boolean);
let phoneBusy = false;
async function phoneCheck() {
  const p = phoneSet(); if (!p.on || phoneBusy) return;
  phoneBusy = true;
  try {
    const inbox = path.dirname(MAIL), runsLog = RUNS_LOGS.find((f) => existsSync(f));
    const { messages, sent } = phoneDue({ activity: readJson(path.join(DIR, 'activity.json'), []), codes: readJson(path.join(inbox, 'codes.json'), []), verdicts: readJson(path.join(DIR, 'mail-verdicts.json'), []), runLines: runsLog ? lastLines(runsLog) : [], sent: readJson(PHONE_SENT, {}) });
    // What is about to go is saved first: if the record cannot be written (a full disk, a permission), nothing is sent,
    // so the same message can never go out again at the next check.
    writeAtomic(PHONE_SENT, JSON.stringify(sent, null, 1) + '\n');
    if (!messages.length) return;
    for (const m of messages) { const r = await sendIMessage(p.to, m); sent.lastError = r.ok ? '' : r.error; if (r.ok) sent.lastSent = new Date().toISOString(); }
    try { writeAtomic(PHONE_SENT, JSON.stringify(sent, null, 1) + '\n'); } catch { /* the marks are already saved; only the card's last-sent line is lost */ }
  } catch (err) {   // the next check tries again; the Phone card shows why this one did not send
    try { const ps = readJson(PHONE_SENT, {}), o = ps && typeof ps === 'object' && !Array.isArray(ps) ? ps : {}; o.lastError = `Grind could not check what to send: ${String(err?.message || err).slice(0, 120)}`; writeAtomic(PHONE_SENT, JSON.stringify(o, null, 1) + '\n'); } catch {}
  } finally { phoneBusy = false; }
}
setInterval(phoneCheck, 60000).unref();
const phoneState = () => { const p = phoneSet(), s = readJson(PHONE_SENT, {}) || {}; return { ...p, to: (readJson(SETTINGS, {}).phone || {}).to || '', lastSent: s.lastSent || '', lastError: s.lastError || '' }; };
// The Mac's Calendar (calendar.mjs): settings.json "calendar": { name }; calendar-events.json records what was added.
const CAL_EVENTS = path.join(DIR, 'calendar-events.json');
const calAdded = () => { const a = readJson(CAL_EVENTS, {}); return a && typeof a === 'object' && !Array.isArray(a) ? a : {}; };
// For each interview with a date: 'added' (this time is in the calendar), 'moved' (an earlier time is; the interview was
// rescheduled), 'none', and whether it is over. The page shows the button from this, never from the id alone.
const calState = () => {
  const added = calAdded(), now = Date.now(), ivs = {};
  for (const iv of readJson(INTERVIEWS, { interviews: [] }).interviews || []) {
    const ev = eventOf(iv); if (!ev) continue;
    const here = added[`${iv.id}|${ev.start.toISOString()}`], before = Object.entries(added).find(([k, x]) => x?.id === iv.id && k !== `${iv.id}|${ev.start.toISOString()}`);
    ivs[iv.id] = { state: here ? 'added' : before ? 'moved' : 'none', calendar: (here || before?.[1])?.calendar || '', past: ev.end.getTime() < now };
  }
  return { name: String((readJson(SETTINGS, {}).calendar || {}).name || ''), count: Object.keys(added).length, ivs };
};
const calBusy = new Set();
const NOTION_SYNC = path.join(DIR, 'notion-sync.json');
const notionSet = () => { const n = readJson(SETTINGS, {}).notion || {}; return { page: String(n.page || ''), pageTitle: String(n.pageTitle || ''), want: { apps: n.want?.apps !== false, notes: n.want?.notes !== false, reports: n.want?.reports !== false }, auto: n.auto === true, last4: String(n.last4 || '') }; };
let notionBusy = false;
const notionState = () => { const n = notionSet(), s = readJson(NOTION_SYNC, {}) || {}; return { ...n, tokenSet: !!n.last4, busy: notionBusy, lastSync: s.lastSync || '', lastError: s.lastError || '', done: s.done || 0, left: s.left || 0 }; };
function notionData() {
  let apps = []; try { apps = csvRows(readFileSync(path.join(WS, 'tracker.csv'), 'utf8')); } catch {}
  const st = readJson(IV_STATE, {}) || {}, interviews = (readJson(INTERVIEWS, { interviews: [] }).interviews || []).map((iv) => ({ id: iv.id, company: iv.company, role: iv.role, notes: st[iv.id]?.notes || '' }));
  const dir = path.join(WS, 'applications', '_search'); let reports = [];
  try { reports = readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d-daily-report\.md$/.test(f)).sort().slice(-14).map((f) => ({ date: f.slice(0, 10), md: readFileSync(path.join(dir, f), 'utf8') })); } catch {}
  return { apps, interviews, reports };
}
async function notionRun() {
  const n = notionSet(); if (notionBusy || !n.page || !n.last4) return;
  const token = notionTokenRead(); if (!token) { writeAtomic(NOTION_SYNC, JSON.stringify({ ...(readJson(NOTION_SYNC, {}) || {}), lastError: 'The Notion token is not in the Keychain any more. Save it again.' }, null, 1) + '\n'); return; }
  notionBusy = true;
  try {
    const prev = readJson(NOTION_SYNC, {}) || {}, maps = { ...(prev.maps || {}), ...(prev.map?.root && !prev.maps?.[prev.map.root] ? { [prev.map.root]: prev.map } : {}) };
    const r = await notionSync({ token, root: n.page, map: maps[n.page] || {}, want: n.want, ...notionData() });
    maps[n.page] = r.map;
    writeAtomic(NOTION_SYNC, JSON.stringify({ maps, lastSync: r.ok ? new Date().toISOString() : prev.lastSync || '', lastError: r.ok ? '' : r.error, done: r.done, left: r.left }, null, 1) + '\n');
  } catch (err) { try { writeAtomic(NOTION_SYNC, JSON.stringify({ ...(readJson(NOTION_SYNC, {}) || {}), lastError: String(err?.message || err).replace(/(ntn_|secret_)[A-Za-z0-9]{6,}/g, '$1…').slice(0, 200) }, null, 1) + '\n'); } catch {} }
  finally { notionBusy = false; }
}
setInterval(() => { if (notionSet().auto) notionRun(); }, 30 * 60e3).unref();
const driveState = () => { const d = readJson(SETTINGS, {}).drive || {}; return { root: String(d.root || ''), account: String(d.account || ''), ok: driveRootOk(d.root), folder: DRIVE_FOLDER }; };

// Grok (grok.mjs): how the person chose to reach it, from settings.json. The key itself is only in the Keychain.
const GROK_CAPS = [10, 30, 100];
const grokSet = () => { const g = readJson(SETTINGS, {}).grok || {}; return { last4: typeof g.last4 === 'string' ? g.last4 : '', cap: GROK_CAPS.includes(g.cap) ? g.cap : 30 }; };
const grokState = () => { const g = grokSet(); return { ...g, keySet: Boolean(g.last4) }; };
const grokReady = () => Boolean(grokSet().last4);
// Company names from the person's own tracker: a voice line that names one is left out of what Grok gets.
const trackerCompanies = () => {   // from the board's own records (status.json) and, where there is one, the tracker
  const out = new Set(); const add = (c) => { c = String(c || '').trim(); if (c.length >= 3 && c.length <= 60) out.add(c); };
  try { const st = readJson(path.join(DIR, 'status.json'), {}); for (const x of Array.isArray(st.applications) ? st.applications : []) add(x?.company); const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}); for (const c of Object.keys(obj(st.companies))) add(c); for (const r of Object.values(obj(st.roles))) add(r?.company); } catch {}
  try { for (const l of readFileSync(path.join(WS, 'tracker.csv'), 'utf8').split('\n').slice(1)) add(l.startsWith('"') ? l.slice(1, l.indexOf('"', 1)) : l.split(',')[0]); } catch {}
  return [...out].slice(0, 5000);
};
const chatVoice = () => { for (const f of [path.join(DIR, 'context', 'voice.md'), path.join(WS, 'profile', 'voice.md')]) { try { return readFileSync(f, 'utf8'); } catch {} } return ''; };
async function grokModelsNow() { forgetGrokModels(); const k = grokSet().last4 ? xaiKeyRead() : ''; if (!k) { CHOICES.grok.models = []; CHOICES.grok.model = ''; return; } const list = await grokModels(k); if (list.length) { CHOICES.grok.models = list.map((id) => [id, grokModelName(id)]); if (!list.includes(CHOICES.grok.model)) CHOICES.grok.model = list[0]; } }
grokModelsNow();
// Answers Grok gave today, in the chat and as a stand-in on the board's own asks, against the daily cap the person set.
const GROK_USES = path.join(DIR, 'grok-uses.json'), dayOf = (t) => new Date(t).toLocaleDateString('en-CA');
const grokExtra = () => { const g = readJson(GROK_USES, {}); return g.day === dayOf(Date.now()) ? Number(g.n) || 0 : 0; };
const grokToday = (all) => all.chats.reduce((n, c) => n + c.messages.filter((m) => m.agent === 'grok' && m.role === 'agent' && !m.error && m.via === 'key' && dayOf(m.at) === dayOf(Date.now())).length, 0) + grokExtra();

// Replies being written: chat id -> { agent, model, effort, text, tools, started, run }. A reply streams into here and is
// read by the page every half second; when it ends it is saved to the conversation. At most two at once.
const chatLive = new Map();
// A board that stopped while an answer was being written: the question gets a note instead of hanging, and the empty
// folders those runs left are removed.
try {
  const all = readChats(); let changed = false;
  for (const c of all.chats) { const last = c.messages.at(-1); if (last?.role === 'user') { c.messages.push({ role: 'agent', agent: last.agent || c.agent, error: true, text: 'Interrupted: the board restarted before the answer finished. Send it again.', at: new Date().toISOString() }); changed = true; } }
  if (changed) writeAtomic(CHATS, JSON.stringify(all, null, 1) + '\n');
  for (const f of readdirSync(os.tmpdir())) if (f.startsWith('grind-chat-')) { try { const d = path.join(os.tmpdir(), f); if (Date.now() - statSync(d).mtimeMs > 6 * 3600e3) rmSync(d, { recursive: true, force: true }); } catch {} }   // only ones older than any reply (another board's may be in use)
} catch { /* nothing to tidy */ }
const chatPrefs = (all) => Object.fromEntries(Object.keys(AGENTS).map((a) => [a, pickOf(a, all.prefs?.[a])]));
function chatLiveOf(id) { const l = chatLive.get(id); return l ? { agent: l.agent, model: l.model, effort: l.effort, text: l.text, tools: l.tools, started: l.started } : null; }
// Who can answer. Claude is the one Grind is built on; the others are the person's to attach in Settings: Codex and
// Antigravity by connecting them to the board, Grok by its key.
const clientsNow = () => readConfig().mcp === false ? [] : connectStatus({ nodePath: NODE_REAL, mcpScript: MCP_SCRIPT, codex: CODEX });
const agentsConnected = () => { const on = new Set(clientsNow().filter((c) => c.connected).map((c) => c.id)); return DEFAULT_ORDER.filter((id) => id === 'claude' ? CLAUDE : id === 'codex' ? on.has('codex') && codexStarts() : id === 'agy' ? AGY && on.has('agy') : grokReady()); };
const modelsOf = (prefs) => Object.fromEntries(Object.entries(prefs).map(([id, p]) => [id, p.model]));
const standing = (id, { connected, usage, prefs }) => {
  const models = modelsOf(prefs), { order, autoSwitch } = agentRouting(), model = modelNow(id, models[id], usage), limited = atLimit(id, model, usage);
  const first = limited ? lineup({ preferred: id, order, autoSwitch, connected: connected.filter((x) => x !== 'grok'), models, usage })[0] : null;
  return { limited, until: limited ? limitUntil(id, model, usage) : '', standIn: first && first.agent !== id ? first.agent : '' };
};
const agentHere = (id, connected = agentsConnected()) => id === 'codex' ? Boolean(CODEX) : connected.includes(id);
const agentMissing = (id) => id === 'grok' ? 'Set Grok up first: Settings, Integrations, Grok.' : id === 'agy' && AGY ? 'Connect Antigravity first: Settings, Connect AI agents.' : `${AGENTS[id].name} is not on this Mac.`;
const agentRouting = () => { const r = readJson(SETTINGS, {}).agentRouting || {}; return { autoSwitch: r.autoFallback !== false, order: normalizeOrder(r.order) }; };
const usageNow = (more = {}) => { const all = readChats(), cfg = readConfig(); return getAgentsUsage({ snapshotPath: cfg.usageSnapshot || process.env.GRIND_USAGE_SNAPSHOT || '', agyBin: AGY, agyModel: chatPrefs(all).agy.model, chats: all, grok: { on: grokReady(), usedToday: grokToday(all), cap: grokSet().cap }, runsStatus: readJson(path.join(DIR, 'runs-status.json'), null), ...more }); };
const grokFull = () => grokToday(readChats()) + [...chatLive.values()].filter((l) => l.agent === 'grok').length >= grokSet().cap;
const grokFullSay = () => `Grok has answered ${grokSet().cap} times today, the daily cap set in Settings. It starts again tomorrow.`;
// The board's own asks (a pick, feedback, a set in the person's voice): the first connected agent in their order, and the
// next when it is at its limit. Grok takes part only where it has a message of its own (forGrok), which holds nothing but
// their voice rules and facts: never an answer, a letter or a company they applied to.
async function runBoardAgent(prompt, { cwd, timeoutMs = 240000, forGrok = '' } = {}) {
  const { order, autoSwitch } = agentRouting(), connected = agentsConnected().filter((id) => id !== 'grok' || forGrok), prefs = chatPrefs(readChats()), usage = await usageNow({ wait: false });
  const line = lineup({ preferred: order.find((id) => connected.includes(id)) || 'claude', order, autoSwitch, connected, models: { agy: prefs.agy.model, grok: prefs.grok.model }, usage });
  return askInTurn(line, async ({ agent, model }) => {
    if (agent === 'claude') return runClaude(prompt, { cwd, timeoutMs });
    if (agent !== 'grok') return startAgent(agent, prompt, { model, effort: 'medium', port: PORT, board: false, timeoutMs }).done;
    if (grokFull()) return { ok: false, error: grokFullSay() };
    const r = await startGrokKey(forGrok, { key: xaiKeyRead(), model: model || 'grok-4', timeoutMs: Math.min(timeoutMs, 120000) }).done;
    if (r.ok) writeAtomic(GROK_USES, JSON.stringify({ day: dayOf(Date.now()), n: grokExtra() + 1 }) + '\n');
    return r;
  }, usage);
}
function chatSend(input, usage = {}) {
  if (!input || typeof input !== 'object') return { code: 400, error: 'not a message' };
  const agent = Object.hasOwn(AGENTS, String(input.agent)) ? input.agent : 'claude', text = String(input.text ?? '').trim();
  if (!text || text.length > 8000) return { code: 400, error: 'Write a message (up to 8,000 characters).' };
  const connected = agentsConnected(); if (!agentHere(agent, connected)) return { code: 400, error: agentMissing(agent) };
  let all = readChats(), c = input.id ? all.chats.find((x) => x.id === input.id) : null;
  if (input.id && !c) return { code: 404, error: 'no such conversation' };
  if (c && chatLive.has(c.id)) return { code: 409, error: 'Still answering the last message.', chat: c };
  if (chatLive.size >= 2) return { code: 429, error: 'Two answers are being written already. Try again in a moment.', chat: c || undefined };   // at most two agents at once
  const pick = pickOf(agent, { ...(all.prefs?.[agent] || {}), ...(input.model ? { model: input.model } : {}), ...(input.effort ? { effort: input.effort } : {}) }); all.prefs = { ...(all.prefs || {}), [agent]: pick };
  const { order, autoSwitch } = agentRouting(), prefs = chatPrefs(all);
  let line = lineup({ preferred: agent, order, autoSwitch, connected: connected.filter((id) => id !== 'grok'), models: { ...modelsOf(prefs), [agent]: pick.model }, usage });
  if (grokFull()) line = line.filter((x) => x.agent !== 'grok');
  if (!line.length) return { code: 429, error: grokFullSay(), chat: c || undefined };
  const now = new Date().toISOString(), cards = chatCards(), about = input.about ? cards.find((q) => q.id === String(input.about)) || null : null;
  if (!c) { c = { id: `chat-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`, title: text.replace(/\s+/g, ' ').slice(0, 70), agent, created: now, updated: now, messages: [] }; all.chats.push(c); }
  c.messages.push({ role: 'user', text, at: now, agent, ...(about ? { about: { id: about.id, text: String(about.text).slice(0, 140) } } : {}) }); c.updated = now; c.agent = agent;
  writeAtomic(CHATS, JSON.stringify(all, null, 1) + '\n');
  const live = { agent: line[0].agent, model: line[0].model, effort: pick.effort, text: '', tools: [], started: now, run: null };
  const onText = (t, replace) => { live.text = (replace ? t : live.text + t).slice(-60000); };
  const onTool = (n) => { const w = TOOL_WORDS[n] || n; if (live.tools.at(-1) !== w) live.tools.push(w); if (live.tools.length > 12) live.tools.shift(); };
  const person = readConfig().person?.name || '', facts = chatFacts(), history = c.messages; let turn = null, off = false;
  const ask = ({ agent: id, model }) => {
    if (off) return { ok: false, stopped: true, error: 'Stopped' };
    Object.assign(live, { agent: id, model, effort: id === agent ? pick.effort : prefs[id].effort, text: '', tools: [] });
    turn = id === 'grok' ? startGrokKey(promptForGrok({ person, voice: chatVoice(), facts, history, avoid: trackerCompanies() }), { key: xaiKeyRead(), model: model || 'grok-4', onText })
      : startAgent(id, promptFor({ agent: id, person, facts, cards, about, history }), { model, effort: live.effort, port: PORT, onText, onTool });
    return turn.done;
  };
  live.run = { done: askInTurn(line, ask, usage), stop() { off = true; turn?.stop(); } };
  chatLive.set(c.id, live);
  const id = c.id;
  live.run.done.then((r) => {
    chatLive.delete(id);
    const all2 = readChats(), target = all2.chats.find((x) => x.id === id); if (!target) return;
    const by = r.agent || agent, meta = { agent: by, model: r.model || pick.model, effort: live.effort, ...(by === 'grok' ? { via: 'key' } : {}), ...(r.ok && by !== agent ? { insteadOf: agent } : {}), at: new Date().toISOString(), ms: r.ms, ...(live.tools.length ? { tools: [...new Set(live.tools)] } : {}) };
    const plan = by === 'grok' ? null : planIn(r.text, chatCards());   // Grok never proposes a plan: it cannot see the cards
    const reply = r.ok ? { role: 'agent', ...meta, text: (by === 'grok' ? r.text : withoutPlan(r.text)) || 'Here is a plan.', ...(plan ? { plan } : {}) }
      : r.stopped ? { role: 'agent', ...meta, stopped: true, text: live.text.trim() ? withoutPlan(live.text) : 'Stopped before an answer.' }
      : { role: 'agent', ...meta, error: true, text: `${AGENTS[by].name} could not answer: ${r.error}` };
    target.messages.push(reply); target.updated = reply.at;
    writeAtomic(CHATS, JSON.stringify(all2, null, 1) + '\n');
  }).catch(() => { chatLive.delete(id); });
  return { code: 202, chat: c, live: chatLiveOf(c.id) };
}
async function openTab(cardId, role) {
  const q = readJson(QUESTIONS, { questions: [] }).questions.find((x) => x.id === cardId), web = (u) => /^https:\/\//i.test(String(u || ''));
  const own = (q?.roles || []).map((r) => r?.url).filter(web), page = role ? own.find((u) => u === role) : [q?.open, ...own].find(web);
  if (!page) return { code: 400, error: role && q ? 'That role is no longer on this card. Refresh the board.' : 'This card has no page to open.' };
  if (!isLinkedIn(page)) {
    let app = ''; try { app = String(JSON.parse(readFileSync(path.join(WS, 'profile', 'config.json'), 'utf8')).browser?.app || ''); } catch {}   // the browser a person named before there was a setting
    const r = await goToTab(runsIn(readJson(SETTINGS, {}), await readBrowsers(5000, DIR), app), page);
    if (r.error) return { code: 500, error: r.error };
    if (r.found) return { code: 200, ...r };
  }
  return { found: false, ...(await openOutside(page, true)) };   // the button says which browser it was
}
async function openOutside(url, named) {
  const said = readJson(SETTINGS, {}).browser || {}, none = { ok: false, all: [], def: '' };
  const b = named || BUNDLE.test(said.links || '') ? await Promise.race([readBrowsers(60000, DIR), new Promise((r) => setTimeout(r, 2000, none).unref())]) : none;
  let r; try { r = await openUrl(url, { browser: said }, b); } catch { return { code: 500, error: 'That page could not be opened from here.' }; }
  const tell = r.gone && said.goneSaid !== said.links;
  if (tell || (!r.gone && said.goneSaid)) { const all = readJson(SETTINGS, {}); all.browser = { ...all.browser, goneSaid: r.gone ? said.links : '' }; writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n'); }
  return { code: 200, browser: r.browser, ...(tell ? { gone: r.gone } : {}) };
}
// Whether the runs on this Mac follow the choice of browser: their script asks browsers.mjs before it starts. Runs put in
// before the choice existed do not; Grind's own are brought up to date when one is made (refreshRuns), and a script set
// up by hand is not touched, so the page then shows which browser they use and offers no choice.
const asksBrowser = (f) => { try { return /browsers\.mjs"? --runs/.test(readFileSync(f, 'utf8')); } catch { return false; } };
const RUN_OWN = path.join(RUNS_HOME, 'Library', 'Application Support', 'job-applications', 'run-applications.sh'), RUN_KIT = path.join(RUNS_STATE, 'run.sh');
const runsFollow = () => (existsSync(RUN_OWN) ? asksBrowser(RUN_OWN) : !existsSync(RUN_KIT) || asksBrowser(RUN_KIT) || asksBrowser(path.join(path.dirname(RUNS_CLI), 'run.sh')));
function nameRunsBrowser(name) {
  const f = path.join(WS, 'profile', 'config.json'), cfg = readJson(f, null), b = cfg?.browser, { runsBefore, runsName } = readJson(SETTINGS, {}).browser || {};
  if (!b || typeof b !== 'object') return name ? runsBefore : undefined;
  const now = b.app ?? null, before = runsBefore && now === runsName ? runsBefore : { app: now }, to = name || (before.app ?? null);
  if (to !== now) { if (to === null) delete b.app; else b.app = to; try { writeAtomic(f, JSON.stringify(cfg, null, 2) + '\n'); } catch {} }
  return name ? before : undefined;
}
// A choice of browser, checked against what is on this Mac now. Returns what else to keep with it, or { error }.
async function browserChoice(key, value) {
  if (value === 'default') return { linksName: '', goneSaid: '' };
  if (value === 'auto') return { runsName: '', runsBefore: nameRunsBrowser('') };
  const b = await readBrowsers(0, DIR), hit = b.all.find((x) => x.id === value);
  if (!hit) return { error: 'that browser is not on this Mac' };
  if (key === 'browser.links') return { linksName: hit.name, goneSaid: '' };
  if (!hit.extension) return { error: `Claude's extension is not in ${hit.name}, so runs cannot work there` };
  if (!runsFollow()) return { error: 'the runs on this Mac do not follow a choice of browser yet' };
  if (!existsSync(RUN_OWN) && existsSync(RUN_KIT) && !asksBrowser(RUN_KIT)) { const error = refreshRuns(); if (error) return { error: `your runs could not be updated for it: ${error}; they carry on as they were` }; }
  return { runsName: hit.name, runsBefore: nameRunsBrowser(hit.name) };
}
// A job site a person adds on the Settings page: the same rules as the kit's own check (kit/runs/sites.mjs).
const SITE_REFUSED = [[/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn has its own kind of run, with its own limits. It is not added here.'], [/^(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|mail\.proton\.me)$/, 'That is a mailbox, not a job site.']];
function checkSite(name, address) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' '), raw = String(address ?? '').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .&'()+-]{1,39}$/u.test(n)) throw new Error('Give the site a name of 2 to 40 letters or numbers.');
  let u; try { u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error('That is not a web address. Use the page where you search for jobs.'); }
  if (u.protocol !== 'https:') throw new Error('The address has to start with https://.');
  if (u.username || u.password || u.port) throw new Error('Use a plain web address, with no sign-in details or port in it.');
  const host = u.hostname.toLowerCase();
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) throw new Error('Use the site\'s public address (a name such as example.com).');
  for (const [re, why] of SITE_REFUSED) if (re.test(host)) throw new Error(why);
  u.hash = ''; const url = u.toString();
  if (url.length > 300) throw new Error('That address is too long. Use the site\'s jobs page, not a long search link.');
  return { id: host.replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').slice(0, 60), name: n, url, host };
}
function writeAtomic(p, text) { const tmp = `${p}.tmp-${process.pid}`; writeFileSync(tmp, text); renameSync(tmp, p); }

function answersMarkdown(questions, answers) {
  const lines = ['# Answers from the answer board', '', 'Written by serve.mjs on every save. answers.json is the source.', ''];
  for (const q of questions) {
    const a = answers[q.id];
    if (!a) continue;
    const value = a.skip ? `SKIP${a.skipReason ? `: ${a.skipReason}` : ''}`
      : Array.isArray(a.value) ? a.value.join('; ') : typeof a.value === 'object' && a.value ? JSON.stringify(a.value) : String(a.value ?? '');
    lines.push(`## ${q.text}`, '', `- Card: ${q.id} (${(q.roles || []).length} role${(q.roles || []).length === 1 ? '' : 's'})`, `- Answer: ${value}`);
    if (a.note) lines.push(`- Note: ${a.note}`);
    lines.push(`- Saved: ${a.updated}`, '');
  }
  return lines.join('\n');
}

function body(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const TYPES = { '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
// gzip for text answers (HTML, JSON, SVG, CSS, JS) when the browser accepts it.
// The page is mostly repeated markup and shrinks to about a sixth. Files are compressed once per version and kept.
const ZIPPABLE = /^(text\/|application\/json|application\/javascript|image\/svg\+xml)/i;
const gzKept = new Map();   // file -> { tag, gz }
function acceptsGzip(req) {
  return String(req?.headers?.['accept-encoding'] || '').split(',').some((part) => {
    const [enc, ...params] = part.trim().split(';').map((s) => s.trim().toLowerCase());
    const q = params.find((p) => p.startsWith('q='));
    return (enc === 'gzip' || enc === '*') && (!q || Number(q.slice(2)) > 0);
  });
}
function reply(res, code, headers, body, file) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const zippable = ZIPPABLE.test(headers['Content-Type'] || '');
  if (zippable && buf.length >= 1024 && acceptsGzip(res.req)) {
    let gz;
    if (file) { const st = statSync(file), tag = `${st.mtimeMs}-${st.size}`, kept = gzKept.get(file); gz = kept?.tag === tag ? kept.gz : gzipSync(buf); gzKept.set(file, { tag, gz }); }
    else gz = gzipSync(buf);
    res.writeHead(code, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': gz.length, Vary: 'Accept-Encoding' });
    return res.end(gz);
  }
  res.writeHead(code, zippable ? { ...headers, Vary: 'Accept-Encoding' } : headers);
  res.end(buf);
}
const send = (res, code, data, type = 'application/json; charset=utf-8', file) =>
  reply(res, code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data), file);
// An SVG opened on its own runs as a page on this origin: no scripts, fetches or frames, only its own inline styles.
const SVG_CSP = { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" };
const safeName = (s) => String(s).replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'file';

// ---- Claude's pick ---------------------------------------------------------------------------------------------
const hasVal = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '');
const isOpen = (a) => !a || !(a.skip || hasVal(a.value));
const overNow = () => { const roles = readJson(path.join(DIR, 'status.json'), {})?.roles, ticks = readJson(path.join(DIR, 'applied.json'), {}); return (q) => cardOver(q, roles, ticks); };   // its job has closed: nothing to prepare, and nothing to act on
const pickable = (q, answers, any = false) => getsPick(q) && (any || isOpen(answers[q.id]));
const optsFor = (q) => (q.type === 'yesno' ? ['Yes', 'No'] : q.options || []);
const pickHash = (q) => createHash('sha1').update(JSON.stringify([q.text, q.help || '', optsFor(q), q.max || 0])).digest('hex').slice(0, 12);
const ctxFile = (n) => { try { return readFileSync(path.join(CONTEXT, n), 'utf8'); } catch { return ''; } };
function pickPrompt(q) {
  const roles = (q.roles || []).map((r) => `${r.company}, ${r.title}`).join('; ');
  const facts = ctxFile('facts.md'), proof = ctxFile('proof.md');
  return `You help ${NAME} answer one question on a job application form. Choose the answer that fits ${OBJ} best, using only what ${POSS} own files below say.

Rules:
- ${q.type === 'multi' ? `Choose every option that is true for ${OBJ}${q.max ? `, at most ${q.max}` : ''}, each copied exactly as written.` : 'Choose exactly one option, copied exactly as written.'}
- Use only the facts in ${POSS} files. Never invent experience, numbers, tools, employers or dates.
- "why": 2 or 3 short sentences to ${OBJ} ("you"), saying why this option fits and why the nearest other option fits less.
- "examples": 2 or 3 pieces of ${POSS} real work that back the choice. "from" is the project or employer${WORK_EG}, "detail" is one sentence on what ${SUBJ} did there, taken from the files.
- If the files don't settle it, still pick the closest true option and say what is uncertain in "careful". Otherwise leave "careful" empty.
- Plain, simple English. No em dashes. No mention of AI or Claude in the examples unless the files do.
Reply with JSON only, no other text:
{"pick": ${q.type === 'multi' ? '["option", "..."]' : '"option"'}, "why": "...", "examples": [{"from": "...", "detail": "..."}], "confidence": "high | medium | low", "careful": ""}

The question (for ${roles || 'a role'}):
${q.text}
${q.help ? `\nWhat the board says about it:\n${q.help}\n` : ''}
Options:
${optsFor(q).map((o, i) => `${i + 1}. ${o}`).join('\n')}

=== ${POSS_C} facts (profile/facts.md) ===
${facts || '(missing)'}

=== ${POSS_C} proof stories (profile/proof.md) ===
${proof || '(missing)'}
`;
}
const pickQueue = []; let pickBusy = false; const pickTimes = []; const fbQueue = [];
function savePick(id, rec) { const all = readJson(PICKS, {}); all[id] = rec; writeAtomic(PICKS, JSON.stringify(all, null, 2) + '\n'); }
function queuePick(id, front = false) {
  if (pickQueue.includes(id)) { if (!front) return; pickQueue.splice(pickQueue.indexOf(id), 1); }
  front ? pickQueue.unshift(id) : pickQueue.push(id);
  const prev = readJson(PICKS, {})[id];
  savePick(id, { ...(prev || {}), status: 'queued', queuedAt: new Date().toISOString() });
  setImmediate(pickNext);
}
async function pickNext() {
  if (pickBusy) return;
  if (fbQueue.length) return feedbackNext();
  if (vQueue.length) return voiceNext();
  if (!pickQueue.length) return;
  const hourAgo = Date.now() - 36e5; while (pickTimes.length && pickTimes[0] < hourAgo) pickTimes.shift();
  if (pickTimes.length >= 30) { setTimeout(pickNext, 60e3); return; }
  pickBusy = true; const id = pickQueue.shift(); pickTimes.push(Date.now());
  try {
    const q = (readJson(QUESTIONS, { questions: [] }).questions || []).find((x) => x.id === id);
    if (!q) return;
    if (!existsSync(path.join(CONTEXT, 'facts.md'))) { savePick(id, { status: 'error', error: 'Your profile files have not been copied to the board yet; the next run copies them.', at: new Date().toISOString() }); return; }
    const prev = readJson(PICKS, {})[id] || {};
    savePick(id, { ...prev, status: 'working', startedAt: new Date().toISOString() });
    const r = await runBoardAgent(pickPrompt(q), { cwd: CONTEXT });
    const j = r.ok ? jsonIn(r.text) : null, opts = optsFor(q);
    const pick = j && (q.type === 'multi' ? (Array.isArray(j.pick) ? j.pick.filter((x) => opts.includes(x)) : []) : opts.includes(j.pick) ? j.pick : '');
    if (!j || !hasVal(pick)) { savePick(id, { ...prev, status: 'error', error: r.ok ? 'The reply did not name one of the options' : r.error, at: new Date().toISOString() }); return; }
    savePick(id, { status: 'ready', by: r.agent, pick, why: String(j.why || '').replace(/\u2014/g, ','), examples: (Array.isArray(j.examples) ? j.examples : []).slice(0, 3).map((e) => ({ from: String(e.from || ''), detail: String(e.detail || '').replace(/\u2014/g, ',') })),
      confidence: ['high', 'medium', 'low'].includes(j.confidence) ? j.confidence : '', careful: String(j.careful || '').replace(/\u2014/g, ','), hash: pickHash(q), at: new Date().toISOString(), ms: r.ms });
  } catch (e) { savePick(id, { status: 'error', error: String(e.message || e).slice(0, 200), at: new Date().toISOString() }); }
  finally { pickBusy = false; setImmediate(pickNext); }
}
function queueJob(kind, id) {   // feedback on a practice answer; it goes ahead of the picks
  if (kind !== 'feedback') return;
  if (!fbQueue.includes(id)) fbQueue.push(id);
  setAttempt(id, { feedback: { status: 'queued', at: new Date().toISOString() } }); setImmediate(pickNext);
}
function setAttempt(id, patch) { const doc = readJson(PRACTICE, { attempts: [] }); doc.attempts = (doc.attempts || []).map((a) => (a.id === id ? { ...a, ...patch } : a)); writeAtomic(PRACTICE, JSON.stringify(doc, null, 2) + '\n'); }
function feedbackPrompt(iv, q, a) {
  const words = a.text.split(/\s+/).filter(Boolean).length;
  const talk = iv.kind === 'talk';
  return `${talk ? `You coach ${NAME} for a live talk: ${SUBJ} ${V('is', 'are')} the guest speaker at ${iv.company}'s session "${iv.topic || iv.stage}", a moderated discussion for students, professionals and innovators. Grade one practice answer the way the moderator and the audience would hear it, then help ${OBJ} do better next time.` : `You coach ${NAME} for a recorded video interview at ${iv.company} for ${iv.role} (${iv.stage}). Grade one practice answer the way their talent team would, then help ${OBJ} do better next time.`}

The question (${q.topic}):
${q.ask}

What they listen for: ${q.listen}

${POSS_C} material on file for this question:
${q.material.map((m) => `- ${m}`).join('\n')}
Known gaps:
${q.gaps.map((g) => `- ${g}`).join('\n') || '- none'}

${POSS_C} answer (${a.source === 'speech' ? 'transcribed from speech; ignore transcription slips and filler words' : 'typed'}; ${words} words, about ${Math.max(1, Math.round(words / 140))} min spoken; the target is about ${talk ? '2 minutes, a panel answer' : '3 minutes'}):
<answer>
${a.text}
</answer>

Rules:
- Judge what ${SUBJ} ${V('says', 'say')} and how it is built (a clear point, a real example, a result, ${talk ? 'a link to the session\'s theme' : `a link to ${iv.company}`}), not ${POSS} accent or style.
- Check every claim against ${POSS} files below. List any claim the files don't support in "unsupported", so ${SUBJ} can check it before the real ${talk ? 'talk' : 'interview'}.
- Never invent experience, numbers or employers, and never write a script for ${OBJ}.
- Be specific and kind. Plain English. No em dashes. Speak to ${OBJ} as "you".
Reply with JSON only, no other text:
{"rating": "good | acceptable | poor", "score": 0-100, "landed": ["what worked"], "fix": ["what to change"], "next": "the one thing to do on the next try", "unsupported": ["claims not in ${POSS} files"]}

=== ${POSS_C} facts (profile/facts.md) ===
${ctxFile('facts.md') || '(missing)'}

=== ${POSS_C} proof stories (profile/proof.md) ===
${ctxFile('proof.md') || '(missing)'}
`;
}
async function feedbackNext() {
  pickBusy = true; const id = fbQueue.shift();
  try {
    const a = (readJson(PRACTICE, { attempts: [] }).attempts || []).find((x) => x.id === id); if (!a) return;
    const iv = (readJson(INTERVIEWS, { interviews: [] }).interviews || []).find((x) => x.id === a.interview), q = iv?.questions.find((x) => x.id === a.qid);
    if (!iv || !q) { setAttempt(id, { feedback: { status: 'error', error: 'That question is no longer in the interview.', at: new Date().toISOString() } }); return; }
    setAttempt(id, { feedback: { status: 'working', at: new Date().toISOString() } });
    const r = await runBoardAgent(feedbackPrompt(iv, q, a), { cwd: existsSync(CONTEXT) ? CONTEXT : os.tmpdir() });
    const j = r.ok ? jsonIn(r.text) : null;
    if (!j || !['good', 'acceptable', 'poor'].includes(j.rating)) { setAttempt(id, { feedback: { status: 'error', error: r.ok ? 'The feedback came back in a shape the board could not read' : r.error, at: new Date().toISOString() } }); return; }
    const clean = (v) => (Array.isArray(v) ? v : []).slice(0, 6).map((x) => String(x).replace(/\u2014/g, ',').slice(0, 600));
    setAttempt(id, { feedback: { status: 'ready', rating: j.rating, score: Math.max(0, Math.min(100, Math.round(Number(j.score) || 0))), landed: clean(j.landed), fix: clean(j.fix), next: String(j.next || '').replace(/\u2014/g, ',').slice(0, 600), unsupported: clean(j.unsupported), at: new Date().toISOString(), ms: r.ms } });
  } catch (e) { setAttempt(id, { feedback: { status: 'error', error: String(e.message || e).slice(0, 200), at: new Date().toISOString() } }); }
  finally { pickBusy = false; setImmediate(pickNext); }
}
const VOICE = path.join(DIR, 'voice.json'), VSTATE = path.join(DIR, 'voice-state.json');
const VONB_IDS = ['from', 'tone', 'open', 'close', 'never', 'explain', 'why', 'built'];
const VKIND_IDS = ['why', 'about', 'work', 'style', 'logistics', 'outreach'];
const vday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const vread = () => { const s = readJson(VSTATE, {}); return { onboard: s.onboard || {}, sets: s.sets || {}, tries: s.tries || [] }; };
const vwrite = (st) => writeAtomic(VSTATE, JSON.stringify(st, null, 2) + '\n');
function vmatch(a, b) {
  const w = (t) => String(t).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean), grams = (x) => [...x, ...x.slice(1).map((t, i) => `${x[i]} ${t}`)];
  const A = grams(w(a)), B = grams(w(b)); if (!A.length || !B.length) return 0;
  const left = new Map(); for (const g of A) left.set(g, (left.get(g) || 0) + 1);
  let hit = 0; for (const g of B) { const n = left.get(g); if (n) { hit++; left.set(g, n - 1); } }
  const p = hit / B.length, r = hit / A.length; return p + r ? Math.round(((2 * p * r) / (p + r)) * 100) : 0;
}
const vQueue = [];
function queueVoice(kind, id) {
  if (vQueue.some((j) => j.kind === kind && j.id === id)) return;
  vQueue.push({ kind, id });
  const st = vread();
  if (kind === 'set') { st.sets[id] = { ...(st.sets[id] && !st.sets[id].items?.length ? {} : {}), status: 'queued', at: new Date().toISOString(), items: [], answers: {} }; vwrite(st); }
  setImmediate(pickNext);
}
const vPrinciples = () => { const t = ctxFile('voice-training.md'), a = t.indexOf('## Principles'), b = t.indexOf('\n## ', a + 5); return a < 0 ? '' : t.slice(a, b < 0 ? undefined : b); };
function vContext(withBank) {   // kept small enough to answer in a minute or two: the rules, the principles, a sample of approved answers, the facts
  return `=== How ${SUBJ} ${V('writes', 'write')} (profile/voice.md) ===\n${ctxFile('voice.md') || '(missing)'}\n\n=== What ${POSS} sentence training taught (profile/voice-training.md) ===\n${vPrinciples() || '(missing)'}\n\n${withBank ? `=== Some of ${POSS} approved answers (profile/answer-bank.md) ===\n${(ctxFile('answer-bank.md') || '').slice(0, 12000)}\n\n` : ''}=== ${POSS_C} facts (profile/facts.md) ===\n${ctxFile('facts.md') || '(missing)'}\n`;
}
// The same for Grok: the voice rules as the chat gives them to it (voiceRules), and the facts.
const vForGrok = () => `=== How ${SUBJ} ${V('writes', 'write')} ===\n${voiceRules(ctxFile('voice.md') || '', { avoid: trackerCompanies() }) || '(missing)'}\n\n=== ${POSS_C} facts ===\n${ctxFile('facts.md') || '(missing)'}\n`;
function vSetPrompt(st) {
  const seen = new Set(Object.values(st.sets).flatMap((s) => (s.items || []).map((i) => i.q)));
  const qs = (readJson(QUESTIONS, { questions: [] }).questions || []).filter((q) => (!q.type || q.type === 'text') && !q.draft && !q.blocker && q.kind !== 'decision' && (q.roles || []).length && !seen.has(q.text) && !/how many years|years of (work )?experience|salary|notice period/i.test(q.text))
    .sort((a, b) => String(b.created || '').localeCompare(String(a.created || ''))).slice(0, 30);
  const mine = Object.values(st.sets).flatMap((s) => (s.items || []).map((i) => [i, s.answers?.[i.id]])).filter(([, a]) => a && a.text).slice(-12).map(([i, a]) => `- Q: ${i.q}\n  Your guess was: ${i.guess}\n  He wrote: ${a.text}`).join('\n');
  const used = [...seen].slice(-40).map((q) => `- ${q.slice(0, 160)}`).join('\n');
  return `You train ${NAME}'s writing voice. Pick exactly 5 questions (at least 3 different kinds), and for each write the answer ${SUBJ} would most likely give, in ${POSS} own voice, the way ${SUBJ} would type it into that form or message.
Take them from the candidates below first, this week's questions from ${POSS} applications, skipping any that are not a writing question (a link to open, a task, a file). When fewer than 5 good ones are left, add questions that ${ROLE_FAMILY} roles often ask (why this company, about you, a project and its result, how you work, a short note to a recruiter or hiring manager), with company and role left empty. Never repeat a question ${SUBJ} ${V('has', 'have')} already had (listed under Used).

Rules:
- Use only facts from ${POSS} files. Never invent experience, numbers, tools, employers or dates.
- Follow how ${SUBJ} ${V('writes', 'write')} (Keep, Never, ${POSS} principles). 2 or 3 sentences unless the question asks for less. Plain English. No em dashes.
- Learn from the lines ${SUBJ} ${V('has', 'have')} already corrected (below): write closer to what ${SUBJ} wrote than to what was guessed.
- kind is one of: why (why this company), about (about you), work (your work and results), style (how you work), logistics (pay, location, availability), outreach (a message to a person).
Reply with JSON only, no other text:
{"items": [{"q": "<the question exactly as given>", "company": "<company>", "role": "<role>", "kind": "why|about|work|style|logistics|outreach", "guess": "<${POSS} answer, in ${POSS} voice>"}]}

Candidates:
${qs.map((q, i) => `${i + 1}. [${(q.roles || [])[0]?.company || ''}, ${(q.roles || [])[0]?.title || ''}] ${q.text}`).join('\n') || '(none left this week)'}

Used:
${used || '(none yet)'}

Lines ${SUBJ} ${V('has', 'have')} corrected so far (newest last):
${mine || '(none yet)'}

${vContext(true)}`;
}
async function voiceNext() {
  pickBusy = true; const job = vQueue.shift();
  try {
    const st = vread();
    if (job.kind === 'set') {
      st.sets[job.id] = { ...(st.sets[job.id] || {}), status: 'working' }; vwrite(st);
      let r = await runBoardAgent(vSetPrompt(st), { cwd: CONTEXT, timeoutMs: 600000 }), j = r.ok ? jsonIn(r.text) : null;
      if (r.ok && !(j?.items || []).length) {
        try { writeFileSync(path.join(DIR, 'voice-last-reply.txt'), r.text.slice(0, 200000), { mode: 0o600 }); } catch {}
        r = await runBoardAgent(`${vSetPrompt(st)}\n\nYour reply must be the JSON object only: no words before or after it, no code fence, and every quote inside a string escaped.`, { cwd: CONTEXT, timeoutMs: 600000 }); j = r.ok ? jsonIn(r.text) : null;
      }
      const items = (j?.items || []).filter((x) => x && x.q && x.guess).slice(0, 5).map((x, i) => ({ id: `${job.id}-${i + 1}`, q: String(x.q).slice(0, 1200), company: String(x.company || '').slice(0, 120), role: String(x.role || '').slice(0, 200), kind: VKIND_IDS.includes(x.kind) ? x.kind : 'about', guess: String(x.guess).replace(/\u2014/g, ',').slice(0, 2000) }));
      const now = vread(); now.sets[job.id] = items.length >= 3 ? { status: 'ready', items, answers: {}, at: new Date().toISOString(), ms: r.ms } : { status: 'error', error: r.ok ? 'The set came back in a shape the board could not read' : r.error, items: [], answers: {}, at: new Date().toISOString() }; vwrite(now);
    } else if (job.kind === 'try') {
      const t = st.tries.find((x) => x.id === job.id); if (!t) return;
      t.status = 'working'; vwrite(st);
      const ask = (context) => `Write how ${NAME} would answer this, in ${POSS} own voice, as ${SUBJ} would type it. Use only facts from ${POSS} files; never invent anything. 2 to 4 sentences unless it needs less. Plain English, no em dashes.\nReply with JSON only: {"guess": "<${POSS} answer>", "note": "<one short line on anything ${POSS} files don't settle, or empty>"}\n\nThe question or message:\n${t.q}\n\n${context}`;
      const r = await runBoardAgent(ask(vContext(false)), { cwd: CONTEXT, timeoutMs: 240000, forGrok: ask(vForGrok()) });
      const j = r.ok ? jsonIn(r.text) : null, now = vread(), tt = now.tries.find((x) => x.id === job.id);
      if (tt) Object.assign(tt, j?.guess ? { status: 'ready', guess: String(j.guess).replace(/\u2014/g, ',').slice(0, 2000), note: String(j.note || '').replace(/\u2014/g, ',').slice(0, 400), done: new Date().toISOString() } : { status: 'error', error: r.ok ? 'No answer came back' : r.error });
      vwrite(now);
    }
  } catch (e) { const now = vread(); if (job.kind === 'set') now.sets[job.id] = { status: 'error', error: String(e.message || e).slice(0, 200), items: [], answers: {} }; vwrite(now); }
  finally { pickBusy = false; setImmediate(pickNext); }
}
function scanVoice() {
  if (!CLAUDE || arg('picks', 'off') !== 'on' || new Date().getHours() < 5 || !existsSync(path.join(CONTEXT, 'voice.md'))) return;
  const d = vday(), cur = vread().sets[d];
  if (!cur || (cur.status === 'error' && Date.now() - Date.parse(cur.at || 0) > 2 * 36e5) || ((cur.status === 'queued' || cur.status === 'working') && !vQueue.length && !pickBusy)) queueVoice('set', d);
}
setTimeout(scanVoice, 8000); setInterval(scanVoice, 15 * 60e3);

function scanPicks() {   // every open choice question gets a pick, most-unlocking first; a changed question gets a fresh one
  if (!CLAUDE || arg('picks', 'off') !== 'on') return;
  const qs = (readJson(QUESTIONS, { questions: [] }).questions || []), answers = readJson(ANSWERS, {}), have = readJson(PICKS, {}), over = overNow();
  qs.filter((q) => pickable(q, answers) && !over(q)).filter((q) => { const p = have[q.id]; return !p || (p.status === 'ready' && p.hash !== pickHash(q)) || (p.status === 'error' && Date.now() - Date.parse(p.at || 0) > 6 * 36e5) || ((p.status === 'queued' || p.status === 'working') && !pickQueue.includes(q.id) && !pickBusy); })
    .sort((a, b) => (b.roles || []).length - (a.roles || []).length || soonestDay(a).localeCompare(soonestDay(b)))
    .forEach((q) => queuePick(q.id));
}
setTimeout(scanPicks, 5000); setInterval(scanPicks, 10 * 60e3);

const PAGE_TOKEN = randomBytes(24).toString('base64url'), OWN_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    // The board answers only requests addressed to itself, and a change must carry the token its own page was given
    // when this server started. Reading (the page, the Mac app, the MCP server) needs no token.
    if (!OWN_HOSTS.has(String(req.headers.host || '').toLowerCase())) return send(res, 403, { error: 'host' });
    if (req.method !== 'GET' && req.headers['x-grind-token'] !== PAGE_TOKEN) return send(res, 403, { error: 'token' });
    // Same-origin only: refuse writes from other sites open in the same browser.
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      if (origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`) return send(res, 403, { error: 'origin' });
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      const q = readJson(QUESTIONS, { questions: [] }), cfg = readConfig();
      const files = [SETTINGS, LINKS_FILE, path.join(DIR, 'timetable.json'), path.join(RUNS_STATE, 'config.json'), QUESTIONS, ANSWERS, path.join(DIR, 'status.json'), path.join(DIR, 'activity.json'), path.join(DIR, 'logos', 'index.json'), path.join(DIR, 'config.json'), LEADS, PICKS, INTERVIEWS, IV_STATE, PRACTICE, RESUME, VOICE, VSTATE, PROFILE, path.join(BOARD, 'index.html')];
      const logDay = new Date(), logOf = (d) => path.join(path.dirname(MAIL), `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.md`);
      files.push(path.join(DIR, 'mail-verdicts.json'), logOf(logDay), logOf(new Date(logDay - 864e5)));   // what Inbox Watch read, and what a run wrote after reading it
      files.push(NOTION_SYNC, CAL_EVENTS, CODES);   // a sync that finished, an event added, a code that came: the page must hear of it
      // the codes shown and their statuses go into the tag too: a code turning 48 hours old, or 7 days, changes no file
      const codesTag = codesRead().map((c) => `${c.status[0]}${Date.parse(c.at).toString(36)}`).join('');
      const tag = '"' + codesTag + '.' + files.map((f) => { try { const st = statSync(f); return `${st.mtimeMs}-${st.size}`; } catch { return '0'; } }).join('.') + (notionBusy ? '.n' : '') + '"';
      if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-cache' }); return res.end(); }
      res.setHeader('ETag', tag);
      return send(res, 200, { ...q, codes: codesRead(), build: buildOf(), codexHere: codexStarts(), profile: readJson(PROFILE, {}), links: linksRead(), settings: readJson(SETTINGS, {}), timetable: readJson(path.join(DIR, 'timetable.json'), null), autoRuns: autoRuns(), runsStatus: readJson(path.join(DIR, 'runs-status.json'), null), linkedinNotes: cfg.linkedinNotes || null, claude: (checkClaude(false), claudeSeen), mcp: cfg.mcp === false ? null : { script: MCP_SCRIPT, node: NODE_REAL, clients: clientsNow() }, agentsOn: agentsConnected(), claudePay: cfg.claudeApi === false ? null : { ...payNow(), keySet: Boolean(payNow().last4) }, grok: grokState(), calendar: calState(), drive: driveState(), notion: notionState(), phone: phoneState(), jobSites: cfg.jobSites !== false, xBookmarks: cfg.xBookmarks !== false, sitesRead: readJson(path.join(DIR, 'sites-read.json'), {}), picks: readJson(PICKS, {}), interviews: readJson(INTERVIEWS, { interviews: [] }).interviews || [], resume: readJson(RESUME, null), voice: readJson(VOICE, null), vstate: vread(), ivState: readJson(IV_STATE, {}), practice: readJson(PRACTICE, { attempts: [] }).attempts || [], speech: speechReady(), speechMp4: !FFMPEG, answers: readJson(ANSWERS, {}), status: readJson(path.join(DIR, 'status.json'), { roles: {} }), logos: readJson(path.join(DIR, 'logos', 'index.json'), {}), applied: readJson(path.join(DIR, 'applied.json'), {}), activity: readJson(path.join(DIR, 'activity.json'), []).slice(0, 100), mailVerdicts: mailPlaced({ verdicts: readJson(path.join(DIR, 'mail-verdicts.json'), []).slice(0, 100), applications: readJson(path.join(DIR, 'status.json'), {}).applications || [], inbox: path.dirname(MAIL) }), mailMarks: readJson(path.join(DIR, 'mail-marks.json'), {}), actQueue: actQueue(DIR).slice(0, 30), actReady: Boolean(cfg.act?.job), countryScout: cfg.countryScout === true, countries: [...COUNTRIES], leads: readJson(LEADS, null), person: cfg.person || null, dailyGoal: Number(cfg.dailyGoal) > 0 ? Number(cfg.dailyGoal) : 60, workspace: path.basename(WS), served: new Date().toISOString() });
    }
    if (req.method === 'GET' && url.pathname === '/api/build') return send(res, 200, { build: buildOf() });   // the page's version alone
    if (req.method === 'POST' && url.pathname === '/api/reclog') {
      const input = JSON.parse((await body(req)).toString('utf8') || '{}'), f = path.join(DIR, 'recorder.log');
      const line = JSON.stringify({ at: String(input.at || new Date().toISOString()).slice(0, 30), step: String(input.step || '').slice(0, 40), detail: String(input.detail || '').slice(0, 300) }) + '\n';
      try { const old = existsSync(f) ? readFileSync(f, 'utf8') : ''; writeAtomic(f, (old.length > 200000 ? old.slice(-100000).replace(/^[^\n]*\n/, '') : old) + line); } catch {}
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/autoruns') {   // { action: "on" | "off", plan, from, to, counts: { apply: 3 }, times: { apply: ["08:00"] }, days: { apply: ["mon"] }, when: { apply: { all, from, to, count } } }
      const out = autoRunsSave(JSON.parse((await body(req)).toString('utf8') || '{}'));
      return send(res, out.code, out.code === 200 ? { ok: true, notes: out.notes || [], autoRuns: autoRuns(), settings: readJson(SETTINGS, {}), timetable: readJson(path.join(DIR, 'timetable.json'), null) } : { error: out.error });
    }
    if (req.method === 'POST' && url.pathname === '/api/bug') {   // Settings, Report a bug: { text, place }
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const text = String(input.text ?? '').trim().slice(0, 4000), place = String(input.place ?? '').slice(0, 80);
      if (text.length < 10) return send(res, 400, { error: 'Say a little more about what went wrong.' });
      const version = process.env.GRIND_APP_VERSION || readJson(path.join(WS, 'package.json'), {}).version || '';
      const file = path.join(DIR, 'bug-reports.json'), all = readJson(file, []);
      all.unshift({ at: new Date().toISOString(), version, place, text });
      writeAtomic(file, JSON.stringify(all.slice(0, 200), null, 2) + '\n');
      return send(res, 200, { ok: true, kept: 'here' });
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {   // one setting at a time: { key: "runs.apply", value: false }
      const input = JSON.parse((await body(req)).toString('utf8') || '{}'), rule = SETTING_OK.find(([re]) => re.test(String(input.key || '')));
      if (!rule || !rule[1](input.value)) return send(res, 400, { error: 'not a setting, or not a value it takes' });
      // Runs installed before Low-power mode existed do not know it: an app update brings this folder's files, not the
      // installed copies. Turning it on puts the new copies in place first.
      if (input.key === 'runs.lowPower' && input.value && autoRuns()?.on && !readJson(path.join(RUNS_STATE, 'catalogue.json'), {}).low_power) {
        const error = refreshRuns(); if (error) return send(res, 400, { error: `Your runs could not be updated for it: ${error}. Your runs carry on as they were.` });
      }
      const more = input.key.startsWith('browser.') ? await browserChoice(input.key, input.value) : {};
      if (more.error) return send(res, 400, { error: more.error });
      const all = readJson(SETTINGS, {}), parts = input.key.split('.'); let o = all;
      for (const k of parts.slice(0, -1)) o = (o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {});
      o[parts.at(-1)] = input.value; Object.assign(o, more); all.updated = new Date().toISOString();
      writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
      return send(res, 200, { ok: true, settings: all });
    }
    if (req.method === 'POST' && url.pathname === '/api/sites') {   // a person's own job sites: { action: add|on|off|remove, name, url, sure, id }
      const input = JSON.parse((await body(req)).toString('utf8') || '{}'), all = readJson(SETTINGS, {});
      let sites = (Array.isArray(all.sites) ? all.sites : []).filter((x) => x && typeof x.id === 'string');
      const max = Math.min(5, Number(readJson(path.join(DIR, 'timetable.json'), {}).sitesMax) || 5);
      if (readConfig().jobSites === false) return send(res, 400, { error: 'This board has no Site Reader run.' });
      if (input.action === 'add') {
        let c; try { c = checkSite(input.name, input.url); } catch (e) { return send(res, 400, { error: e.message }); }
        if (sites.some((x) => x.id === c.id)) return send(res, 400, { error: `${c.host} is already on your list.` });
        if (sites.length >= max) return send(res, 400, { error: `Your list is full: ${max} on your plan. Remove one first.` });
        if (input.sure !== true) return send(res, 200, { ok: true, check: c });   // checked, not added: the page shows the warning next
        sites = [...sites, { id: c.id, name: c.name, url: c.url, on: true, added: new Date().toISOString().slice(0, 10) }];
      } else if (['on', 'off', 'remove'].includes(input.action) && sites.some((x) => x.id === input.id)) {
        sites = input.action === 'remove' ? sites.filter((x) => x.id !== input.id) : sites.map((x) => { if (x.id !== input.id) return x; const { paused, ...rest } = x; return input.action === 'on' ? { ...rest, on: true } : { ...x, on: false }; });
      } else return send(res, 400, { error: 'not a site on your list, or not something to do with one' });
      all.sites = sites; all.updated = new Date().toISOString();
      writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
      return send(res, 200, { ok: true, settings: all });
    }
    if (req.method === 'POST' && url.pathname === '/api/claude/check') return send(res, 200, { ok: true, claude: await checkClaude(true) });   // the Settings page's "Check again"
    if (req.method === 'POST' && url.pathname === '/api/claude/pay') {   // { key } saves a key; { remove: true } deletes it; { billing: 'plan'|'api', sure } chooses; { budget } caps one ask
      if (readConfig().claudeApi === false) return send(res, 400, { error: 'This board uses the Claude plan only.' });
      if (!sameOrigin(req)) return send(res, 403, { error: 'not from this board' });
      const input = JSON.parse((await body(req)).toString('utf8') || '{}'), all = readJson(SETTINGS, {}), c = { ...(all.claude || {}) };
      if (input.key !== undefined) {
        const k = String(input.key).trim();
        if (!keyOk(k)) return send(res, 400, { error: 'That does not look like an Anthropic API key. It starts with sk-ant- and has no spaces.' });
        if (!keyWrite(k)) return send(res, 500, { error: 'The Keychain did not take the key. Unlock your Mac\'s Keychain and try again.' });
        c.last4 = k.slice(-4);
      } else if (input.remove === true) {
        if (!keyDrop()) return send(res, 500, { error: 'The key could not be removed from the Keychain.' });
        delete c.last4; c.billing = 'plan';
      } else if (input.billing === 'plan') c.billing = 'plan';
      else if (input.billing === 'api') {
        if (!c.last4 || !keyRead()) return send(res, 400, { error: 'Save your API key first.' });
        if (input.sure !== true) return send(res, 200, { ok: true, ask: true });   // not on yet: the page shows the spending warning next
        c.billing = 'api';
      } else if ([1, 2, 5, 10, 20].includes(input.budget)) c.budget = input.budget;
      else return send(res, 400, { error: 'not something to do with how Claude is paid for' });
      all.claude = c; all.updated = new Date().toISOString();
      writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
      return send(res, 200, { ok: true, settings: all, claudePay: { ...payNow(), keySet: Boolean(payNow().last4) } });
    }
    if (req.method === 'POST' && url.pathname === '/api/mailmark') {
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (!input || typeof input !== 'object') return send(res, 400, { error: 'not a mark' });
      const id = String(input.messageId || ''), v = readJson(path.join(DIR, 'mail-verdicts.json'), []).find((x) => x && x.messageId && x.messageId === id);
      if (!v) return send(res, 404, { error: 'That email is not in what Inbox Watch read.' });
      const KINDS = ['rejection', 'interview', 'assessment', 'offer', 'received', 'not-application', 'unsure'];
      const marks = readJson(path.join(DIR, 'mail-marks.json'), {});
      if (input.mark === 'clear') delete marks[id];
      else if (input.mark === 'right') marks[id] = { mark: 'right', kind: v.kind, company: v.company, quote: String(v.quote || '').slice(0, 300), at: new Date().toISOString() };
      else if (input.mark === 'wrong' && KINDS.includes(input.correct) && input.correct !== v.kind) marks[id] = { mark: 'wrong', kind: v.kind, correct: input.correct, company: v.company, quote: String(v.quote || '').slice(0, 300), at: new Date().toISOString() };
      else return send(res, 400, { error: 'not a mark' });
      writeAtomic(path.join(DIR, 'mail-marks.json'), JSON.stringify(marks, null, 2) + '\n');
      return send(res, 200, { ok: true, mailMarks: marks });
    }
    if (req.method === 'POST' && url.pathname === '/api/phone') {   // { to } the address; { on: true|false }; { test: true } sends one now
      if (!sameOrigin(req)) return send(res, 403, { error: 'not from this board' });
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (!input || typeof input !== 'object') return send(res, 400, { error: 'not JSON' });
      const all = readJson(SETTINGS, {}), p = { ...(all.phone || {}) };
      if (input.to !== undefined) { const t = String(input.to).trim(); if (t && !addressOk(t)) return send(res, 400, { error: 'Type the Apple ID email, or the phone number on that Apple ID (with its country code, such as +234).' }); p.to = t; if (!t) p.on = false; }
      else if (typeof input.on === 'boolean') { if (input.on && !addressOk(p.to)) return send(res, 400, { error: 'Add your Apple ID email or phone number first.' }); p.on = input.on; if (input.on) { const r0 = readJson(PHONE_SENT, {}), sent = r0 && typeof r0 === 'object' && !Array.isArray(r0) ? r0 : {}; delete sent.started; writeAtomic(PHONE_SENT, JSON.stringify(sent, null, 1) + '\n'); } }
      else if (input.test === true) { if (!addressOk(p.to)) return send(res, 400, { error: 'Add your Apple ID email or phone number first.' }); const r = await sendIMessage(p.to, 'Grind: a test message. Notifications that need you will reach you here.'); { const p0 = readJson(PHONE_SENT, {}), ps = p0 && typeof p0 === 'object' && !Array.isArray(p0) ? p0 : {}; if (r.ok) { ps.lastSent = new Date().toISOString(); ps.lastError = ''; } else ps.lastError = r.error; writeAtomic(PHONE_SENT, JSON.stringify(ps, null, 1) + '\n'); } return r.ok ? send(res, 200, { ok: true, phone: phoneState() }) : send(res, 502, { error: `Messages could not send it: ${r.error}. Check that Messages on this Mac is signed in to iMessage.` }); }
      else return send(res, 400, { error: 'not something to do with the phone' });
      all.phone = p; all.updated = new Date().toISOString(); writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
      if (input.on === true) await phoneCheck();   // the starting point is the moment it is switched on: what is there now counts as sent
      return send(res, 200, { ok: true, phone: phoneState() });
    }
    if (req.method === 'POST' && url.pathname === '/api/notion') {   // { token } | { remove } | { pages } | { page } | { want } | { auto } | { sync }
      if (!sameOrigin(req)) return send(res, 403, { error: 'not from this board' });
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (!input || typeof input !== 'object') return send(res, 400, { error: 'not JSON' });
      const all = readJson(SETTINGS, {}), nn = { ...(all.notion || {}) };
      if (input.token !== undefined) {
        const t = String(input.token).trim();
        if (!notionTokenOk(t)) return send(res, 400, { error: 'That does not look like a Notion token. It starts with ntn_ and has no spaces.' });
        const probe = await notionPages(t); if (!probe.ok && probe.status === 401) return send(res, 400, { error: 'Notion did not accept that token. Copy the secret again from your Grind integration.' });   // checked before it is kept
        if (!notionTokenWrite(t)) return send(res, 500, { error: "The Keychain did not take the token. Unlock your Mac's Keychain and try again." });
        nn.last4 = t.slice(-4);
      } else if (input.remove === true) {
        if (!notionTokenDrop()) return send(res, 500, { error: 'The token could not be removed from the Keychain.' });
        delete nn.last4; delete nn.page; delete nn.pageTitle; nn.auto = false;
      } else if (input.pages === true) {
        const token = notionTokenRead(); if (!token) return send(res, 400, { error: 'Save your Notion token first.' });
        const r = await notionPages(token); return r.ok ? send(res, 200, { pages: r.pages }) : send(res, 502, { error: r.status === 401 ? 'Notion did not accept the token. Make a new one and save it again.' : r.error });
      } else if (typeof input.page === 'string') {
        const token = notionTokenRead(); if (!token) return send(res, 400, { error: 'Save your Notion token first.' });
        const r = await notionPages(token); if (!r.ok) return send(res, 502, { error: r.error });
        const pg = r.pages.find((x) => x.id === input.page); if (!pg) return send(res, 400, { error: 'Notion does not share that page with Grind.' });
        nn.page = pg.id; nn.pageTitle = pg.title;
      } else if (input.want && typeof input.want === 'object') {
        nn.want = { ...(nn.want || {}) }; for (const k of ['apps', 'notes', 'reports']) if (typeof input.want[k] === 'boolean') nn.want[k] = input.want[k];
      } else if (typeof input.auto === 'boolean') nn.auto = input.auto;
      else if (input.sync === true) { if (!nn.page || !nn.last4) return send(res, 400, { error: 'Save the token and choose a page first.' }); notionRun(); return send(res, 200, { ok: true, notion: { ...notionState(), busy: true } }); }
      else return send(res, 400, { error: 'nothing to do' });
      const fresh = readJson(SETTINGS, {});   // read again: Notion may have taken a while, and another change may have been saved meanwhile
      fresh.notion = nn; fresh.updated = new Date().toISOString(); writeAtomic(SETTINGS, JSON.stringify(fresh, null, 2) + '\n');
      return send(res, 200, { ok: true, notion: notionState() });
    }
    if (req.method === 'POST' && url.pathname === '/api/drive') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'not from this board' });
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (!input || typeof input !== 'object') return send(res, 400, { error: 'not JSON' });
      const found = driveFolders();
      if (input.list === true) return send(res, 200, { folders: found.map((f) => f.account) });
      const all = readJson(SETTINGS, {});
      if (input.off === true) delete all.drive;
      else if (typeof input.account === 'string') { const f = found.find((x) => x.account === input.account); if (!f) return send(res, 400, { error: 'That Google account has no Drive folder on this Mac.' }); all.drive = { root: f.root, account: f.account }; }
      else return send(res, 400, { error: 'nothing to do' });
      all.updated = new Date().toISOString(); writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
      return send(res, 200, { ok: true, drive: driveState() });
    }
    if (req.method === 'POST' && url.pathname === '/api/calendar') {   // { list: true } the calendars; { name } the one to use; { add: <interview id> } add its event
      if (!sameOrigin(req)) return send(res, 403, { error: 'not from this board' });
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (!input || typeof input !== 'object') return send(res, 400, { error: 'not JSON' });
      if (input.list === true) { const r = await listCalendars(); return r.ok ? send(res, 200, { calendars: r.calendars }) : send(res, 502, { error: `Calendar did not answer: ${r.error}. If macOS asked to let Grind use Calendar, allow it and try again.` }); }
      if (typeof input.name === 'string') {
        const r = await listCalendars(); if (!r.ok) return send(res, 502, { error: r.error });
        if (input.name && !r.calendars.includes(input.name)) return send(res, 400, { error: 'That calendar is not on this Mac.' });
        const all = readJson(SETTINGS, {}); all.calendar = { name: input.name }; all.updated = new Date().toISOString(); writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
        return send(res, 200, { ok: true, calendar: calState() });
      }
      if (typeof input.add === 'string') {
        const cal = calState(); if (!cal.name) return send(res, 400, { error: 'Choose a calendar first: Settings, Integrations, Calendar.' });
        const iv = (readJson(INTERVIEWS, { interviews: [] }).interviews || []).find((x) => x.id === input.add); if (!iv) return send(res, 404, { error: 'unknown interview' });
        const ev = eventOf(iv); if (!ev) return send(res, 400, { error: 'This interview has no date yet.' });
        const key = `${iv.id}|${ev.start.toISOString()}`, added = calAdded(); if (added[key]) return send(res, 200, { ok: true, already: true, calendar: cal });
        if (calBusy.has(iv.id)) return send(res, 409, { error: 'Calendar is still adding this one.' });
        calBusy.add(iv.id);
        try {
          // Rescheduled: move the event Grind added before, in the calendar it went to; if it was deleted there, add it again.
          const [oldKey, old] = Object.entries(added).find(([k, x]) => x?.id === iv.id && x?.uid) || [];
          if (old) {
            const m = await moveEvent(old.calendar || cal.name, old.uid, ev);
            if (m.ok) { delete added[oldKey]; added[key] = { ...old, at: new Date().toISOString(), moved: true }; writeAtomic(CAL_EVENTS, JSON.stringify(added, null, 2) + '\n'); return send(res, 200, { ok: true, moved: true, calendar: calState() }); }
          }
          const title = `${ev.label === 'closes' ? 'Closes' : iv.kind === 'talk' ? 'Talk' : 'Interview'}: ${iv.company}${iv.role ? `, ${iv.role}` : ''}`;
          const r = await addEvent(cal.name, title, ev, `Added by Grind. ${ev.label === 'closes' ? 'The recorded interview closes at the end of this event.' : ''}`.trim());
          if (!r.ok) return send(res, 502, { error: `Calendar did not add it: ${r.error}` });
          if (oldKey) delete added[oldKey];
          added[key] = { id: iv.id, uid: r.uid, calendar: cal.name, at: new Date().toISOString() }; writeAtomic(CAL_EVENTS, JSON.stringify(added, null, 2) + '\n');
          return send(res, 200, { ok: true, calendar: calState() });
        } finally { calBusy.delete(iv.id); }
      }
      return send(res, 400, { error: 'not something to do with the calendar' });
    }
    if (req.method === 'POST' && url.pathname === '/api/grok') {   // { key } saves an xAI key; { remove: true } deletes it; { cap }
      if (!sameOrigin(req)) return send(res, 403, { error: 'not from this board' });
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const all = readJson(SETTINGS, {}), g = { ...(all.grok || {}) };
      if (input.key !== undefined) {
        const k = String(input.key).trim();
        if (!xaiKeyOk(k)) return send(res, 400, { error: 'That does not look like an xAI API key. It starts with xai- and has no spaces.' });
        if (!xaiKeyWrite(k)) return send(res, 500, { error: 'The Keychain did not take the key. Unlock your Mac\'s Keychain and try again.' });
        g.last4 = k.slice(-4);
      } else if (input.remove === true) {
        if (!xaiKeyDrop()) return send(res, 500, { error: 'The key could not be removed from the Keychain.' });
        delete g.last4; all.grok = g; writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n'); await grokModelsNow();
      } else if (GROK_CAPS.includes(input.cap)) g.cap = input.cap;
      else return send(res, 400, { error: 'not something to do with Grok' });
      all.grok = g; all.updated = new Date().toISOString();
      writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
      if (input.key !== undefined) await grokModelsNow();
      return send(res, 200, { ok: true, settings: all, grok: grokState() });
    }
    if (req.method === 'POST' && url.pathname === '/api/bookmarks') {   // X bookmark folders a run reads: { action: add|remove|on|off, name, sure }
      const input = JSON.parse((await body(req)).toString('utf8') || '{}'), all = readJson(SETTINGS, {}), cur = all.bookmarks && typeof all.bookmarks === 'object' ? all.bookmarks : {};
      if (readConfig().xBookmarks === false) return send(res, 400, { error: 'This board has no Bookmark Reader run.' });
      let folders = (Array.isArray(cur.folders) ? cur.folders : []).filter((x) => typeof x === 'string' && x), next = { ...cur };
      const same = (a, b) => a.toLowerCase() === b.toLowerCase();
      if (input.action === 'add') {   // the same rules as the kit's own check (kit/runs/bookmarks.mjs)
        let n = String(input.name ?? '').replace(/\s+/g, ' ').trim();
        if (!n || n.length > 40 || /[\p{C}]/u.test(n)) return send(res, 400, { error: 'Give the folder\'s name as X shows it, up to 40 characters.' });
        if (/^https?:\/\//i.test(n)) return send(res, 400, { error: 'Give the folder\'s name, not its address.' });
        if (same(n, 'All Bookmarks')) n = 'All Bookmarks';
        if (folders.some((x) => same(x, n))) return send(res, 400, { error: `"${n}" is already on your list.` });
        if (folders.length >= 3) return send(res, 400, { error: 'Your list is full: 3 folders. Remove one first.' });
        folders = [...folders, n];
      } else if (input.action === 'remove' && folders.some((x) => same(x, String(input.name ?? '')))) {
        folders = folders.filter((x) => !same(x, String(input.name))); if (!folders.length) next.on = false;
      } else if (input.action === 'on') {
        if (!folders.length) return send(res, 400, { error: 'Name a folder first.' });
        if (input.sure !== true) return send(res, 200, { ok: true, ask: true });   // not on yet: the page shows the warning next
        next.on = true; next.accepted = new Date().toISOString().slice(0, 10); delete next.paused;
      } else if (input.action === 'off') next.on = false;
      else return send(res, 400, { error: 'not a folder on your list, or not something to do with one' });
      all.bookmarks = { ...next, folders, on: next.on === true }; all.updated = new Date().toISOString();
      writeAtomic(SETTINGS, JSON.stringify(all, null, 2) + '\n');
      return send(res, 200, { ok: true, settings: all });
    }
    if (req.method === 'POST' && url.pathname === '/api/links') {   // { kind, url } (an empty url removes it)
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const out = linksSave(input);
      return send(res, out.code, out.code === 200 ? { ok: true, links: linksRead() } : { error: out.error });
    }
    // The floating chat: conversations with Claude, Codex, Antigravity or Grok, kept in chats.json on this Mac.
    if (req.method === 'GET' && url.pathname === '/api/agents/usage') {
      return send(res, 200, { ok: true, usage: await usageNow({ force: url.searchParams.get('force') === '1' }) });
    }
    if (req.method === 'GET' && url.pathname === '/api/agents/connect') {
      return send(res, 200, { ok: true, clients: clientsNow() });
    }
    if (req.method === 'POST' && url.pathname === '/api/agents/connect') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'origin' });
      if (readConfig().mcp === false) return send(res, 400, { error: 'Board MCP is disabled.' });
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const out = setClientConnection(String(input.client || ''), input.connect !== false, { nodePath: NODE_REAL, mcpScript: MCP_SCRIPT, codex: CODEX });
      if (!out.ok) return send(res, 400, { error: out.error });
      return send(res, 200, { ok: true, clients: clientsNow(), agentsOn: agentsConnected() });
    }
    if (req.method === 'GET' && url.pathname === '/api/chats') {
      const allData = readChats(), all = allData.chats, connected = agentsConnected(), usage = await usageNow({ wait: false });
      return send(res, 200, { choices: CHOICES, efforts: EFFORTS, prefs: chatPrefs(allData), busy: [...chatLive.keys()], usage, agents: Object.entries(AGENTS).map(([id, a]) => ({ id, ...a, here: agentHere(id, connected), connected: connected.includes(id), missing: agentHere(id, connected) ? '' : agentMissing(id), usage: usage[id] || null, ...standing(id, { connected, usage, prefs: chatPrefs(allData) }) })), chats: all.map((c) => ({ id: c.id, title: c.title, agent: c.agent, updated: c.updated, count: c.messages.length })).sort((a, b) => String(b.updated).localeCompare(String(a.updated))).slice(0, 50) });
    }
    if (req.method === 'GET' && url.pathname === '/api/chat') {
      const c = readChats().chats.find((x) => x.id === url.searchParams.get('id'));
      return c ? send(res, 200, { chat: c, live: chatLiveOf(c.id) }) : send(res, 404, { error: 'no such conversation' });
    }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const out = chatSend(input, await usageNow({ wait: false }));
      return send(res, out.code, out.code === 202 ? { chat: out.chat, live: out.live } : { error: out.error, chat: out.chat });
    }
    if (req.method === 'POST' && url.pathname === '/api/chat/stop') {   // { id }: stop the reply being written
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const l = chatLive.get(String(input?.id || '')); if (!l) return send(res, 404, { error: 'nothing is being written there' });
      l.run.stop(); return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/chat/prefs') {   // { agent, model, effort }: an agent's model and effort, kept
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (!Object.hasOwn(AGENTS, String(input?.agent))) return send(res, 400, { error: 'no such agent' });
      const all = readChats(), was = all.prefs?.[input.agent] || {}; all.prefs = { ...(all.prefs || {}), [input.agent]: pickOf(input.agent, { ...was, ...(input.model ? { model: input.model } : {}), ...(input.effort ? { effort: input.effort } : {}) }) }; writeAtomic(CHATS, JSON.stringify(all, null, 1) + '\n');
      return send(res, 200, { prefs: chatPrefs(all) });
    }
    if (req.method === 'POST' && url.pathname === '/api/chat/plan') {   // { id, at, status: "done" | "dismissed", note }
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const all = readChats(), c = all.chats.find((x) => x.id === input?.id), m = c?.messages[Number(input?.at)];
      if (!m?.plan || !['done', 'dismissed'].includes(input.status) || m.plan.status !== 'waiting') return send(res, 400, { error: 'no plan waiting there' });
      m.plan.status = input.status; m.plan.note = String(input.note || '').slice(0, 300); m.plan.at = new Date().toISOString(); c.updated = m.plan.at;
      writeAtomic(CHATS, JSON.stringify(all, null, 1) + '\n');
      return send(res, 200, { chat: c });
    }
    if (req.method === 'POST' && url.pathname === '/api/open-tab') {   // { card, role? }: bring the card's page, or one role's, to the front: the tab a run left, or the page in the person's own browser
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const out = await openTab(String(input?.card || ''), String(input?.role || ''));
      return send(res, out.code, out.code === 200 ? { ok: true, found: out.found, browser: out.browser, gone: out.gone } : { error: out.error });
    }
    if (req.method === 'POST' && url.pathname === '/api/open-link') {   // { url }: a link the person clicked, opened in their own browser
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (!/^https?:\/\//i.test(String(input?.url || ''))) return send(res, 400, { error: 'Only web pages open from here.' });
      const out = await openOutside(String(input.url));
      return send(res, out.code, out.code === 200 ? { ok: true, browser: out.browser, gone: out.gone } : { error: out.error });
    }
    // What is on this Mac now, for Settings, Browsers; the Mac app reads links.id from it for a link opened from its menus.
    if (req.method === 'GET' && url.pathname === '/api/browsers') { const b = pageState(readJson(SETTINGS, {}), await readBrowsers(3000, DIR)); b.runs.follows = runsFollow(); return send(res, 200, b); }
    if (req.method === 'POST' && url.pathname === '/api/setup') {   // the first-run questions: they preload Settings
      let input; try { input = JSON.parse((await body(req)).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'not JSON' }); }
      const out = setupSave(input);
      return send(res, out.code, out.code === 200 ? { ok: true, notes: out.notes || [], settings: readJson(SETTINGS, {}), profile: readJson(PROFILE, {}), autoRuns: autoRuns(), timetable: readJson(path.join(DIR, 'timetable.json'), null) } : { error: out.error });
    }
    if (req.method === 'POST' && url.pathname === '/api/profile') {
      const input = JSON.parse((await body(req)).toString('utf8') || '{}'), a = input.avatar;
      const KEYS = ['head', 'clothes', 'hair', 'eyes', 'brows', 'nose', 'mouth', 'facial', 'glasses', 'earrings', 'headwear', 'accessory', 'skin', 'hairColor', 'clothColor', 'bg'];
      if (a !== null && (typeof a !== 'object' || Array.isArray(a) || !KEYS.every((k) => typeof a[k] === 'string' && /^[a-z0-9]{1,12}$/.test(a[k])))) return send(res, 400, { error: 'not a face' });
      const profile = { ...readJson(PROFILE, {}), avatar: a ? Object.fromEntries(KEYS.map((k) => [k, a[k]])) : null, updated: new Date().toISOString() };
      writeAtomic(PROFILE, JSON.stringify(profile, null, 2) + '\n');
      return send(res, 200, { ok: true, profile });
    }
    if (req.method === 'POST' && url.pathname === '/api/interview') {
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const iv = (readJson(INTERVIEWS, { interviews: [] }).interviews || []).find((x) => x.id === input.id);
      if (!iv) return send(res, 404, { error: 'unknown interview' });
      const st = readJson(IV_STATE, {}), cur = st[iv.id] || { steps: {}, setup: {} };
      if (input.where != null) { if (!['home', 'cowork', 'other'].includes(input.where)) return send(res, 400, { error: 'unknown place' }); cur.where = input.where; }
      if (input.step != null) { if (!iv.steps.some((x) => x.id === input.step)) return send(res, 400, { error: 'unknown step' }); cur.steps = { ...(cur.steps || {}), [input.step]: !!input.done }; }
      if (input.setup != null) cur.setup = { ...(cur.setup || {}), [String(input.setup).slice(0, 80)]: !!input.done };
      if (input.notes != null) cur.notes = String(input.notes).slice(0, 20000);
      if (input.taken != null) { if (input.taken) cur.taken = new Date().toISOString(); else delete cur.taken; }
      cur.updated = new Date().toISOString(); st[iv.id] = cur; writeAtomic(IV_STATE, JSON.stringify(st, null, 2) + '\n');
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/interview/result-file') {   // one screenshot for a result, PNG or JPEG
      const iv = (readJson(INTERVIEWS, { interviews: [] }).interviews || []).find((x) => x.id === url.searchParams.get('id')), rid = resId(url.searchParams.get('rid'));
      if (!iv || !rid) return send(res, 404, { error: 'unknown interview' });
      const ext = RES_IMG[String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()];
      if (!ext) return send(res, 415, { error: 'PNG or JPEG only' });
      const buf = await body(req); if (!buf.length) return send(res, 400, { error: 'empty file' });
      const magic = ext === '.png' ? buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) : buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
      if (!magic) return send(res, 415, { error: 'that file is not the picture it says it is' });
      const dir = resDir(iv.id); mkdirSync(dir, { recursive: true });
      if (readdirSync(dir).filter((f) => resFile(rid).test(f)).length >= 8) return send(res, 400, { error: 'eight screenshots at most for one result' });
      const name = `${rid}-${Date.now().toString(36)}${randomBytes(2).toString('hex')}${ext}`;
      writeFileSync(path.join(dir, name), buf);
      return send(res, 200, { ok: true, name });
    }
    if (req.method === 'POST' && url.pathname === '/api/interview/result') {   // save a result (or remove one not yet in the role's folder)
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const iv = (readJson(INTERVIEWS, { interviews: [] }).interviews || []).find((x) => x.id === input.id), rid = resId(input.rid);
      if (!iv || !rid) return send(res, 404, { error: 'unknown interview' });
      const st = readJson(IV_STATE, {}), cur = st[iv.id] || { steps: {}, setup: {} }, list = Array.isArray(cur.results) ? cur.results : [], dir = resDir(iv.id);
      const recorded = (iv.results || []).some((r) => r.id === rid);
      if (input.remove) {
        if (recorded) return send(res, 409, { error: 'This one is already in your folder. Ask in a chat to take it out.' });
        // Every screenshot of this result goes, saved or not (a form closed with Cancel leaves its uploads behind otherwise).
        if (existsSync(dir)) for (const f of readdirSync(dir)) { if (resFile(rid).test(f)) { try { unlinkSync(path.join(dir, f)); } catch { /* already gone */ } } }
        if (!list.some((r) => r.id === rid)) return send(res, 200, { ok: true });
        cur.results = list.filter((r) => r.id !== rid); cur.updated = new Date().toISOString(); st[iv.id] = cur; writeAtomic(IV_STATE, JSON.stringify(st, null, 2) + '\n');
        return send(res, 200, { ok: true });
      }
      if (recorded) return send(res, 409, { error: 'This one is already in your folder.' });
      const clean = (v, n) => String(v ?? '').replace(/\s*\u2014\s*/g, ', ').trim().slice(0, n);
      const files = [...new Set(Array.isArray(input.files) ? input.files : [])].filter((f) => resFile(rid).test(String(f)) && existsSync(path.join(dir, String(f)))).slice(0, 8);
      let link = clean(input.link, 600); if (link) { try { const u = new URL(link); if (!/^https?:$/.test(u.protocol)) throw 0; link = u.href; } catch { return send(res, 400, { error: 'That link is not a web address.' }); } }
      const title = clean(input.title, 140), note = clean(input.note, 8000);
      if (!files.length && !link && !note) return send(res, 400, { error: 'Add a screenshot, a link or a note.' });
      const now = new Date().toISOString(), prev = list.find((r) => r.id === rid);
      const entry = { id: rid, at: prev?.at || now, title, note, link, files, updated: now };
      cur.results = [...list.filter((r) => r.id !== rid), entry]; cur.updated = now; st[iv.id] = cur; writeAtomic(IV_STATE, JSON.stringify(st, null, 2) + '\n');
      const card = `result:${iv.id}:${rid}`, text = `Results added: ${iv.company}${title ? `, ${title}` : ''}`;
      const item = actNow(card, text) || actEnqueue(DIR, card, text);
      return send(res, 200, { ok: true, entry, act: item?.id || null });
    }
    if (req.method === 'POST' && url.pathname === '/api/practice') {   // one practice answer, typed or spoken
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const iv = (readJson(INTERVIEWS, { interviews: [] }).interviews || []).find((x) => x.id === input.interview);
      if (!iv || !iv.questions.some((x) => x.id === input.qid)) return send(res, 404, { error: 'unknown question' });
      const text = String(input.text || '').trim().slice(0, 20000); if (!text) return send(res, 400, { error: 'empty answer' });
      const doc = readJson(PRACTICE, { attempts: [] }), id = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      doc.attempts = [...(doc.attempts || []), { id, interview: iv.id, qid: input.qid, text, source: input.source === 'speech' ? 'speech' : 'typed', at: new Date().toISOString() }];
      writeAtomic(PRACTICE, JSON.stringify(doc, null, 2) + '\n');
      if (input.feedback) queueJob('feedback', id);
      return send(res, 200, { ok: true, id });
    }
    if (req.method === 'POST' && url.pathname === '/api/practice/feedback') {   // "Get feedback" on a saved answer
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      if (!(readJson(PRACTICE, { attempts: [] }).attempts || []).some((a) => a.id === input.id)) return send(res, 404, { error: 'unknown answer' });
      queueJob('feedback', input.id); return send(res, 202, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/transcribe') {   // a spoken answer to text, on this Mac
      if (!speechReady()) return send(res, 503, { error: 'speech is not set up on this Mac' });
      const kind = String(req.headers['content-type'] || '').split(';')[0];
      if (!FFMPEG && !/^audio\/(mp4|m4a|x-m4a|aac|wav|x-wav|wave|aiff|x-aiff|x-caf)$/.test(kind)) return send(res, 415, { error: 'this recording format needs ffmpeg, which is not on this Mac' });
      if (!/^audio\//.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'audio only' });
      const audio = await body(req); if (!audio.length) return send(res, 400, { error: 'no audio' });
      const tmp = mkdtempSync(path.join(os.tmpdir(), 'grind-speech-'));
      try {
        const src = path.join(tmp, /mp4|m4a|aac/.test(kind) ? 'in.m4a' : /wav/.test(kind) ? 'src.wav' : /aiff/.test(kind) ? 'in.aiff' : /caf/.test(kind) ? 'in.caf' : 'in.audio'), wav = path.join(tmp, 'in.wav'); writeFileSync(src, audio);
        const run = (bin, a, ms) => new Promise((ok, no) => execFile(bin, a, { timeout: ms, maxBuffer: 8e6 }, (e, out) => (e ? no(e) : ok(String(out)))));
        if (FFMPEG) await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], 120000);
        else await run(AFCONVERT, ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', src, wav], 120000);
        // Timestamps stay on while decoding and are cut from the text here. With them off (-nt) whisper moves on by a fixed
        // 30 seconds, and a sentence that crosses that mark loses its first words.
        // config.json keepSpeechAudio: true keeps the WAV in the board's own folder (speech-audio/), for comparing speech models on
        // the person's own voice. Off unless set; nothing leaves this Mac.
        if (readConfig().keepSpeechAudio === true) { try { const keep = path.join(DIR, 'speech-audio'); mkdirSync(keep, { recursive: true, mode: 0o700 }); copyFileSync(wav, path.join(keep, `${new Date().toISOString().replace(/[:.]/g, '-')}.wav`)); } catch { /* keeping the sound is never worth failing the answer */ } }
        const out = await run(WHISPER, ['-m', wmodel(), '-f', wav, '-np', '-l', 'en', '--prompt', WPROMPT], 300000);
        return send(res, 200, { text: out.split('\n').map((l) => l.replace(/^\s*\[\d[\d:.]* --> \d[\d:.]*\]\s*/, '').trim()).filter(Boolean).join(' ')
          .replace(/\[[A-Z_ ]{3,30}\]|\((?:[a-z]+ ){0,3}(?:music|noise|silence|applause|laughing|laughs|coughing|coughs|sighs|static|beeping|chirping|wind)\)/gi, '')
          .replace(/\s+/g, ' ').trim() });
      } catch { return send(res, 500, { error: 'could not transcribe that recording' }); }
      finally { rmSync(tmp, { recursive: true, force: true }); }
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/voice/')) {
      const input = JSON.parse((await body(req)).toString('utf8') || '{}'), st = vread(), what = url.pathname.slice(11);
      if (what === 'onboard') { if (!VONB_IDS.includes(input.qid)) return send(res, 400, { error: 'unknown question' }); st.onboard[input.qid] = { value: String(input.value ?? '').slice(0, 4000), at: new Date().toISOString() }; vwrite(st); return send(res, 200, { ok: true }); }
      if (what === 'answer') {
        const set = st.sets[input.date], item = set?.items?.find((x) => x.id === input.id); if (!item) return send(res, 404, { error: 'unknown line' });
        set.answers = set.answers || {};
        if (input.skip) set.answers[item.id] = { skip: true, at: new Date().toISOString() };
        else { const text = String(input.text || '').trim().slice(0, 6000); if (!text) return send(res, 400, { error: 'empty' }); set.answers[item.id] = { text, source: input.source === 'speech' ? 'speech' : 'typed', score: vmatch(item.guess, text), at: new Date().toISOString() }; }
        vwrite(st); return send(res, 200, { ok: true, score: set.answers[item.id].score ?? null });
      }
      if (what === 'set') { const d = vday(), cur = st.sets[d]; if (cur && cur.items?.length && Object.keys(cur.answers || {}).length && Object.keys(cur.answers).length < cur.items.length) return send(res, 409, { error: 'finish today first' }); queueVoice('set', d); return send(res, 202, { ok: true }); }
      if (what === 'try') { const q = String(input.text || '').trim().slice(0, 1000); if (!q) return send(res, 400, { error: 'empty' }); const id = `t${Date.now().toString(36)}`; st.tries = [{ id, q, status: 'queued', at: new Date().toISOString() }, ...(st.tries || [])].slice(0, 10); vwrite(st); queueVoice('try', id); return send(res, 202, { ok: true, id }); }
      return send(res, 404, { error: 'unknown' });
    }
    if (req.method === 'POST' && url.pathname === '/api/pick') {   // "Ask again": a fresh pick for one question
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const q = (readJson(QUESTIONS, { questions: [] }).questions || []).find((x) => x.id === input.id);
      if (!q || !pickable(q, readJson(ANSWERS, {}), true)) return send(res, 404, { error: 'no pick for this question' });
      queuePick(q.id, true); return send(res, 202, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/lead') {
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const data = readJson(LEADS, { leads: [] }), lead = data.leads.find((l) => l.id === input.id);
      if (!lead) return send(res, 404, { error: 'unknown lead' });
      if (input.stage != null && !LEAD_STAGES.includes(input.stage)) return send(res, 400, { error: 'unknown stage' });
      const st = readJson(LEAD_STATE, {}), prev = st[input.id] || {};
      st[input.id] = { ...prev, ...(input.stage != null ? { stage: input.stage } : {}), ...(input.note != null ? { note: String(input.note).slice(0, 2000) } : {}), updated: new Date().toISOString() };
      if (input.stage === null) delete st[input.id].stage;   // back to the stage worked out from the mail
      writeAtomic(LEAD_STATE, JSON.stringify(st, null, 2) + '\n');
      // show it at once; leads.mjs works the same out on its next run
      if (st[input.id].stage) { lead.stage = st[input.id].stage; lead.stageBy = 'person'; } else { lead.stage = lead.lastOut && lead.lastIn > lead.lastOut ? 'talks' : lead.lastOut ? 'replied' : 'new'; lead.stageBy = 'auto'; }
      lead.note = st[input.id].note || ''; lead.needsReply = !lead.scam && !['won', 'passed'].includes(lead.stage) && lead.lastIn > lead.lastOut;
      writeAtomic(LEADS, JSON.stringify(data, null, 2) + '\n');
      return send(res, 200, { ok: true, lead });
    }
    if (req.method === 'GET' && url.pathname === '/api/mail') {   // one full email the inbox reader saved, as plain text
      const rel = String(url.searchParams.get('file') || '').replace(/^mail\//, '');
      const file = path.resolve(MAIL, rel);
      if (!rel || !file.startsWith(MAIL + path.sep) || !/\.txt$/.test(file) || !existsSync(file)) return send(res, 404, { error: 'no such mail' });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(readFileSync(file, 'utf8').slice(0, 60000));
    }
    if (req.method === 'POST' && url.pathname === '/api/answer') {
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const questions = readJson(QUESTIONS, { questions: [] }).questions;
      if (!questions.some((q) => q.id === input.id)) return send(res, 404, { error: 'unknown question' });
      if (input.plan) {
        const pc = readChats().chats.find((x) => x.id === String(input.plan.id || '')), pm = pc?.messages[Number(input.plan.at)], st = pm?.plan?.steps?.[Number(input.plan.step)];
        const q = questions.find((x) => x.id === input.id), prev = readJson(ANSWERS, {})[input.id];
        const why = !st || pm.plan.status !== 'waiting' ? 'not a step of a plan waiting to start'
          : st.card !== input.id ? 'not the card this step is for'
          : prev && (prev.value || prev.skip) ? 'answered since the plan came'
          : st.do === 'skip' ? (input.skip === true ? '' : 'this step skips the card')
          : input.skip ? 'this step answers the card'
          : String(input.value ?? '') !== st.value ? 'not the answer in the plan'
          : Array.isArray(q?.options) && q.options.length && !q.options.map(String).includes(st.value) ? "not one of the card's options"
          : q?.type === 'yesno' && !/^(Yes|No)$/.test(st.value) ? 'a yes/no card takes Yes or No' : '';
        if (why) return send(res, 409, { error: why });
      }
      const answers = readJson(ANSWERS, {});
      const prev = answers[input.id] || {};
      // Nothing is approved, queued or sent twice (once.mjs): the same answer again, a second card with the same
      // message, or a message that already went out changes nothing and starts nothing; the page is told why.
      const once = onceDecide({ questions, answers, queue: actQueue(DIR), input });
      if (once.action === 'same' || once.action === 'waiting') return send(res, 200, { ok: true, answer: answers[input.id] || null, acting: null, already: once.action, message: once.message });
      if (once.action === 'sent') return send(res, 200, { ok: true, answer: answers[input.id] || null, acting: null, already: 'sent', message: once.message });
      if (once.action === 'duplicate') {
        answers[input.id] = { ...prev, value: input.value, note: prev.note ?? '', skip: true, skipReason: `Duplicate of ${once.other}: the same message, approved there.`, updated: new Date().toISOString(), status: 'used', usedAt: new Date().toISOString(), acted: 'Not sent from this card: another card carries the same message.' };
        writeAtomic(ANSWERS, JSON.stringify(answers, null, 2) + '\n');
        writeAtomic(path.join(DIR, 'answers.md'), answersMarkdown(questions, answers));
        return send(res, 200, { ok: true, answer: answers[input.id], acting: null, already: 'duplicate', duplicateOf: once.other, message: once.message });
      }
      // What is known about this card's message having gone out is pinned to the answer before anything else changes:
      // a queue note counts only from the answer's last change, so a later "no" would otherwise hide it and a "yes"
      // after that would send the message a second time.
      { const hNow = onceDraftHash(questions.find((q) => q.id === input.id)); if (!prev.sentAt && !prev.wentOut && (!prev.draftHash || prev.draftHash === hNow)) { const went = onceSentNote(input.id, answers, actQueue(DIR)); if (went) prev.wentOut = went; } }   // its own field: `acted` may already hold other words (a time, "Read and acted on.")
      const next = { ...prev, value: input.value, note: input.note ?? prev.note ?? '', skip: !!input.skip,
        skipReason: input.skipReason ?? '', updated: new Date().toISOString(), status: 'new' };
      { const h = onceDraftHash(questions.find((q) => q.id === input.id)); if (prev.draftHash && prev.draftHash !== h) { delete next.sentAt; delete next.acted; delete next.wentOut; }   // a new message on the card: what was recorded about the old one no longer applies
        if (h) next.draftHash = h; else delete next.draftHash;
        if (once.twin) next.twinOf = once.twin; else delete next.twinOf; }   // which message this approval was for (once.mjs)
      // A change after the runs used an answer goes back to them as new; cleanups of the old text no longer apply.
      if (JSON.stringify(prev.value) !== JSON.stringify(next.value) || prev.skip !== next.skip) { delete next.cleaned; delete next.cleanedAt; delete next.changes; delete next.recorded; delete next.usedAt; }
      const empty = !next.skip && (next.value === '' || next.value == null || (Array.isArray(next.value) && !next.value.length));
      if (empty) delete answers[input.id]; else answers[input.id] = next;
      writeAtomic(ANSWERS, JSON.stringify(answers, null, 2) + '\n');
      writeAtomic(path.join(DIR, 'answers.md'), answersMarkdown(questions, answers));
      const asked = questions.find((q) => q.id === input.id) || {}, idle = empty || (overNow()({ ...asked, closedNote: '' }) && !/^i applied myself/i.test(String(next.value ?? '')));   // its job has closed: kept, but no application waits on it
      const acting = idle ? null : actNow(input.id, asked.text || '');
      return send(res, 200, { ok: true, answer: answers[input.id] || null, acting: acting ? { id: acting.id, started: Boolean(readConfig().act?.job) } : null });
    }
    if (req.method === 'POST' && url.pathname === '/api/applied') {
      const input = JSON.parse((await body(req)).toString('utf8') || '{}');
      const key = String(input.key || '').slice(0, 1000);
      if (!key) return send(res, 400, { error: 'key' });
      const file = path.join(DIR, 'applied.json'), ticks = readJson(file, {});
      if (input.on) ticks[key] = { company: String(input.company || '').slice(0, 200), title: String(input.title || '').slice(0, 200), url: String(input.url || '').slice(0, 1000), at: new Date().toISOString() };
      else if (ticks[key] && !ticks[key].recorded) delete ticks[key];
      else if (ticks[key]?.recorded) return send(res, 409, { error: 'already recorded by a run' });
      writeAtomic(file, JSON.stringify(ticks, null, 2) + '\n');
      return send(res, 200, { ok: true, applied: ticks });
    }
    if (req.method === 'POST' && url.pathname === '/api/upload') {
      const id = url.searchParams.get('id');
      const questions = readJson(QUESTIONS, { questions: [] }).questions;
      if (!questions.some((q) => q.id === id)) return send(res, 404, { error: 'unknown question' });
      const name = safeName(decodeURIComponent(req.headers['x-file-name'] || 'upload'));
      const dir = path.join(FILES, safeName(id)); mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, name), await body(req));
      return send(res, 200, { ok: true, file: path.join(dir, name) });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/tfile/')) {   // a talk's brief (Leads, speaking prep): its pages (SVG) or its PDF, from interviews.mjs
      const name = path.basename(decodeURIComponent(url.pathname)), file = path.join(DIR, 'talks', name);
      if (!/^[a-z0-9-]+(-p\d+\.svg|\.pdf)$/i.test(name) || !existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
      const svg = name.endsWith('.svg');
      return reply(res, 200, { 'Content-Type': svg ? 'image/svg+xml' : 'application/pdf', 'Cache-Control': 'max-age=3600', 'X-Content-Type-Options': 'nosniff', ...(svg ? SVG_CSP : {}) }, readFileSync(file), file);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/ivres/')) {   // a result's screenshot: /ivres/<interview>/<file>
      let parts = []; try { parts = decodeURIComponent(url.pathname).split('/'); } catch { return send(res, 404, 'Not found', 'text/plain'); }   // a broken % escape is a 404, not a 500
      const [, , id, name] = parts, m = /^(r[a-z0-9]{4,20})-[a-z0-9]{1,16}\.(png|jpg)$/.exec(name || '');
      const file = m && id && /^[a-z0-9-]{1,120}$/i.test(id) ? path.join(RESULTS, id, name) : '';
      if (!file || !existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
      return reply(res, 200, { 'Content-Type': m[2] === 'png' ? 'image/png' : 'image/jpeg', 'Cache-Control': 'max-age=3600', 'X-Content-Type-Options': 'nosniff' }, readFileSync(file), file);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/rfile/')) {   // a CV version's pages (SVG) or its PDF, from resume.mjs
      const name = path.basename(decodeURIComponent(url.pathname)), file = path.join(DIR, 'resume', name);
      if (!/^[a-z0-9-]+(-p\d+\.svg|\.pdf)$/i.test(name) || !existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
      const svg = name.endsWith('.svg');
      return reply(res, 200, { 'Content-Type': svg ? 'image/svg+xml' : 'application/pdf', 'Cache-Control': 'max-age=3600', 'X-Content-Type-Options': 'nosniff', ...(svg ? SVG_CSP : {}) }, readFileSync(file), file);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/logos/')) {   // saved logos (fetch-logos.mjs)
      const name = path.basename(decodeURIComponent(url.pathname));
      const file = path.join(DIR, 'logos', name);
      if (!/^[a-z0-9.-]+\.(svg|png)$/i.test(name) || !existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
      const svg = name.toLowerCase().endsWith('.svg');
      return reply(res, 200, { 'Content-Type': svg ? 'image/svg+xml' : 'image/png', 'Cache-Control': 'max-age=86400', 'X-Content-Type-Options': 'nosniff', ...(svg ? SVG_CSP : {}) }, readFileSync(file), file);
    }
    if (req.method === 'GET' && /^\/(art|brand)\//.test(url.pathname)) {   // the board's illustrations, heroes, badges and mark
      const file = path.join(ROOT, decodeURIComponent(url.pathname));
      if (!file.startsWith(ROOT + path.sep) || !file.endsWith('.svg') || !existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
      return reply(res, 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600', 'X-Content-Type-Options': 'nosniff', ...SVG_CSP }, readFileSync(file), file);
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.join(BOARD, rel);
      if (!file.startsWith(BOARD) || !existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
      // The page itself is handed this start's token, and is never kept by the browser, so a restart gives it a new one.
      if (rel === 'index.html') { res.setHeader('Cache-Control', 'no-store'); return send(res, 200, readFileSync(file, 'utf8')
        .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="grind-token" content="${PAGE_TOKEN}">`), TYPES['.html']); }
      return send(res, 200, readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream', file);
    }
    send(res, 405, { error: 'method' });
  } catch (e) {
    send(res, 500, { error: String(e.message || e) });
  }
});

mkdirSync(DIR, { recursive: true });
if (!existsSync(QUESTIONS)) writeAtomic(QUESTIONS, JSON.stringify({ title: 'Answer board', questions: [] }, null, 2) + '\n');
server.listen(PORT, '127.0.0.1', () => { console.log(`Answer board for ${path.basename(WS)}: http://127.0.0.1:${PORT}`); try { if (arg('follow-runs', 'off') === 'on') runsFollowFolder(); } catch (e) { console.log(`The runs were not checked against this folder: ${e.message}`); } });
