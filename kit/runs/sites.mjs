#!/usr/bin/env node
// Job sites of your own: sites a "job sites" run reads for roles, besides the company boards the search runs read.
// The list lives with the board's settings (settings.json, "sites"), so the Settings page and this script show the same.
//
//   npm run sites                                   the sites, which are on, when each was last read
//   npm run sites -- add "Name" https://site/jobs --accept-risk     add one (read the warning first: --warning)
//   npm run sites -- off <id> | on <id> | remove <id>
//   npm run sites -- pause <id> --why "<what the site showed>"       used by a run that met a warning: off until you turn it on
//   npm run sites -- next [--count 2] | read <id>...                 used by run.sh: the sites for this run, then mark them read
//
// A site is read in your own signed-in browser, search only: a run never applies, messages, follows, saves or signs in
// there. --board <folder> names the board's data folder when it is not the installed one.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { mkdirSync(path.dirname(f), { recursive: true }); const t = `${f}.tmp-${process.pid}`; writeFileSync(t, JSON.stringify(v, null, 2) + '\n'); renameSync(t, f); };

export const WARNING = 'Some job sites forbid automated reading in their terms and can restrict an account for it. Grind reads a site in your own signed-in browser, a few pages at a person\'s pace, search only, and stops at the first sign-in page, CAPTCHA or warning the site shows. That lowers the risk; it does not remove it. Check the site\'s terms before you add it.';
// Never added here: LinkedIn has its own run with its own limits, and a mailbox is not a job site.
const REFUSED = [[/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn has its own kind of run, with its own limits. It is not added here.'], [/^(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|mail\.proton\.me)$/, 'That is a mailbox, not a job site.']];
export const limits = () => readJson(path.join(HERE, 'catalogue.json'), {}).sites_limits || { max_sites: { pro: 1, max5: 3, max20: 5 }, per_run: 2 };
export const HARD_MAX = 5;

// A name and an address a person typed -> a clean entry, or an error that says what to change.
export function checkSite(name, address) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .&'()+-]{1,39}$/u.test(n)) throw new Error('Give the site a name of 2 to 40 letters or numbers.');
  let u; try { u = new URL(/^[a-z]+:\/\//i.test(String(address).trim()) ? String(address).trim() : `https://${String(address).trim()}`); } catch { throw new Error('That is not a web address. Use the page where you search for jobs, such as https://example.com/jobs.'); }
  if (u.protocol !== 'https:') throw new Error('The address has to start with https://.');
  if (u.username || u.password || u.port) throw new Error('Use a plain web address, with no sign-in details or port in it.');
  const host = u.hostname.toLowerCase();
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) throw new Error('Use the site\'s public address (a name such as example.com).');
  for (const [re, why] of REFUSED) if (re.test(host)) throw new Error(why);
  u.hash = '';
  const url = u.toString();
  if (url.length > 300) throw new Error('That address is too long. Use the site\'s jobs page, not a long search link.');
  return { id: host.replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').slice(0, 60), name: n, url, host };
}

export const settingsFile = (board) => path.join(board, 'settings.json');
export const listSites = (board) => (readJson(settingsFile(board), {}).sites || []).filter((s) => s && typeof s.id === 'string');
function save(board, change) { const f = settingsFile(board), s = readJson(f, {}); s.sites = change(Array.isArray(s.sites) ? s.sites : []); s.updated = new Date().toISOString(); writeJson(f, s); return s.sites; }

export function addSite(board, name, address, max = HARD_MAX) {
  const c = checkSite(name, address), have = listSites(board);
  if (have.some((s) => s.id === c.id)) throw new Error(`${c.host} is already on your list.`);
  const cap = Math.min(max, HARD_MAX);
  if (have.length >= cap) throw new Error(`Your list is full: ${cap} ${cap === 1 ? 'site' : 'sites'} on your plan. Remove one first.`);
  save(board, (l) => [...l, { id: c.id, name: c.name, url: c.url, on: true, added: new Date().toISOString().slice(0, 10) }]);
  return c;
}
export function setSite(board, id, change) {
  if (!listSites(board).some((s) => s.id === id)) throw new Error(`no site with the id ${id}. "npm run sites" lists them.`);
  return save(board, (l) => (change === null ? l.filter((s) => s.id !== id) : l.map((s) => (s.id === id ? change(s) : s))));
}
const readFile = (board) => path.join(board, 'sites-read.json');
// The sites this run reads: on, not paused, least recently read first.
export function nextSites(board, count) {
  const read = readJson(readFile(board), {});
  return listSites(board).filter((s) => s.on && !s.paused).sort((a, b) => String(read[a.id] || '').localeCompare(String(read[b.id] || ''))).slice(0, count).map(({ id, name, url }) => ({ id, name, url }));
}
export function markRead(board, ids) { const f = readFile(board), r = readJson(f, {}); for (const id of ids) r[id] = new Date().toISOString(); writeJson(f, r); }

// ---------- the command ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const flags = ['--board', '--why', '--count', '--max'], words = args.filter((a, i) => !a.startsWith('--') && !flags.includes(args[i - 1]));
  const cmd = words[0] || 'list';
  const home = process.env.GRIND_HOME || os.homedir(), cfg = readJson(path.join(home, 'Library', 'Application Support', 'grind', 'runs', 'config.json'), {});
  const board = opt('--board') || cfg.board || path.resolve(HERE, '..', '..', 'answer-board');
  const max = Number(opt('--max')) || limits().max_sites?.[cfg.plan] || HARD_MAX;
  try {
    if (args.includes('--warning')) console.log(WARNING);
    else if (cmd === 'list') {
      const l = listSites(board), read = readJson(readFile(board), {});
      if (!l.length) console.log('No job sites added. Add one: npm run sites -- add "Name" https://site/jobs --accept-risk');
      for (const s of l) console.log(`${s.id.padEnd(24)} ${s.on ? 'on ' : 'off'}  ${s.name}  ${s.url}${s.paused ? `  (paused by a run: ${s.paused.why})` : ''}${read[s.id] ? `  last read ${read[s.id].slice(0, 16).replace('T', ' ')}` : ''}`);
    } else if (cmd === 'add') {
      if (!args.includes('--accept-risk')) { console.log(WARNING); throw new Error('add --accept-risk once you have read the warning above and accept it.'); }
      const c = addSite(board, words[1], words[2], max); console.log(`Added ${c.name} (${c.host}). The next Site Reader run reads it.`);
    } else if (cmd === 'remove') { setSite(board, words[1], null); console.log(`Removed ${words[1]}. Roles it already queued stay.`); }
    else if (cmd === 'on') { setSite(board, words[1], (s) => { const { paused, ...rest } = s; return { ...rest, on: true }; }); console.log(`${words[1]} is on.`); }
    else if (cmd === 'off') { setSite(board, words[1], (s) => ({ ...s, on: false })); console.log(`${words[1]} is off.`); }
    else if (cmd === 'pause') { setSite(board, words[1], (s) => ({ ...s, on: false, paused: { at: new Date().toISOString(), why: String(opt('--why') || 'the site showed a warning').replace(/\s+/g, ' ').slice(0, 200) } })); console.log(`${words[1]} is paused until it is turned on again in Settings.`); }
    else if (cmd === 'next') console.log(JSON.stringify(nextSites(board, Math.max(1, Math.min(HARD_MAX, Number(opt('--count')) || limits().per_run || 2)))));
    else if (cmd === 'read') markRead(board, words.slice(1));
    else throw new Error(`unknown command: ${cmd}. Commands: list, add, on, off, remove, pause, next, read.`);
  } catch (e) { console.error(`sites: ${e.message}`); process.exit(1); }
}
