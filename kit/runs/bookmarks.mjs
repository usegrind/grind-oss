#!/usr/bin/env node
// X bookmark folders of your own: folders an "X bookmarks" run reads for hiring posts. Off until you turn it on.
// The folders and the switch live with the board's settings (settings.json, "bookmarks"), so the Settings page and this
// script show the same.
//
//   npm run bookmarks                                  the folders, and whether reading is on
//   npm run bookmarks -- guide                         how to make a folder on X and name it here
//   npm run bookmarks -- add "Job Postings"            name a folder (exactly as X shows it); "All Bookmarks" for no folder
//   npm run bookmarks -- remove "Job Postings"
//   npm run bookmarks -- on --accept-risk | off        the switch (read the warning first: --warning)
//   npm run bookmarks -- pause --why "<what X showed>"  used by a run that met a warning: off until you turn it on
//   npm run bookmarks -- next                          used by run.sh: the folders for this run, or nothing when off
//
// Read only, in your own signed-in browser: a run never posts, likes, follows, bookmarks, messages or signs in on X.
// --board <folder> names the board's data folder when it is not the installed one.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { mkdirSync(path.dirname(f), { recursive: true }); const t = `${f}.tmp-${process.pid}`; writeFileSync(t, JSON.stringify(v, null, 2) + '\n'); renameSync(t, f); };

export const WARNING = 'X forbids automated reading of its site and can limit or suspend an account for it. With this on, runs open your own bookmark folders in your signed-in browser, a few times a day at a person\'s pace, read only: nothing is posted, liked, followed, bookmarked or sent. A run stops and switches this off at the first warning, limit or sign-in check X shows. That lowers the risk; it does not remove it.';
export const GUIDE = [
  'How to give runs a folder of X bookmarks to read:',
  '  1. On X, open Bookmarks and make a folder (the folder button at the top of Bookmarks). X offers folders to Premium',
  '     subscribers; without them, skip to step 4 and use the name "All Bookmarks".',
  '  2. Name it for what you save there, for example "Job Postings".',
  '  3. When you see a post about an open role, or about a company that has just raised money, bookmark it and choose',
  '     that folder. Runs read only what you put there.',
  '  4. Tell Grind the folder\'s name exactly as X shows it: on the board\'s Settings page (X bookmarks), or with',
  '     npm run bookmarks -- add "Job Postings". Up to 3 folders.',
  '  5. Turn the reading on, on the same page or with npm run bookmarks -- on --accept-risk, after reading the warning.',
  '     Stay signed in to X in the browser runs use. A run never signs in for you.',
].join('\n');
export const limits = () => readJson(path.join(HERE, 'catalogue.json'), {}).bookmarks_limits || { max_folders: 3, posts_per_folder: 40 };
export const ALL = 'All Bookmarks';

// A folder name a person typed -> the clean name, or an error that says what to change.
export function checkFolder(name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!n || n.length > 40 || /[\p{C}]/u.test(n)) throw new Error('Give the folder\'s name as X shows it, up to 40 characters.');
  if (/^https?:\/\//i.test(n)) throw new Error('Give the folder\'s name, not its address.');
  return n.toLowerCase() === ALL.toLowerCase() ? ALL : n;
}

const file = (board) => path.join(board, 'settings.json');
export function getBookmarks(board) { const b = readJson(file(board), {}).bookmarks || {}; return { on: b.on === true, folders: (Array.isArray(b.folders) ? b.folders : []).filter((x) => typeof x === 'string' && x), paused: b.paused || null, accepted: b.accepted || null }; }
function save(board, change) { const f = file(board), s = readJson(f, {}); s.bookmarks = change(getBookmarks(board)); for (const k of ['paused', 'accepted']) if (!s.bookmarks[k]) delete s.bookmarks[k]; s.updated = new Date().toISOString(); writeJson(f, s); return s.bookmarks; }

export function addFolder(board, name) {
  const n = checkFolder(name), b = getBookmarks(board), max = limits().max_folders;
  if (b.folders.some((x) => x.toLowerCase() === n.toLowerCase())) throw new Error(`"${n}" is already on your list.`);
  if (b.folders.length >= max) throw new Error(`Your list is full: ${max} folders. Remove one first.`);
  return save(board, (cur) => ({ ...cur, folders: [...cur.folders, n] }));
}
export function removeFolder(board, name) {
  const b = getBookmarks(board), n = String(name ?? '').trim().toLowerCase();
  if (!b.folders.some((x) => x.toLowerCase() === n)) throw new Error(`no folder named "${name}" on your list.`);
  return save(board, (cur) => { const folders = cur.folders.filter((x) => x.toLowerCase() !== n); return { ...cur, folders, on: cur.on && folders.length > 0 }; });
}
// On only with a folder named and the warning accepted; turning it on clears a pause.
export function setOn(board, on, accepted = false) {
  const b = getBookmarks(board);
  if (on && !b.folders.length) throw new Error('name a folder first: npm run bookmarks -- add "Job Postings" (npm run bookmarks -- guide shows how).');
  if (on && !accepted) throw new Error('not turned on: read the warning (--warning) and add --accept-risk if you accept it.');
  return save(board, (cur) => ({ ...cur, on, paused: on ? null : cur.paused, accepted: on ? new Date().toISOString().slice(0, 10) : cur.accepted }));
}
export const pause = (board, why) => save(board, (cur) => ({ ...cur, on: false, paused: { at: new Date().toISOString(), why: String(why || 'X showed a warning').replace(/\s+/g, ' ').slice(0, 200) } }));
// The folders this run reads: none unless reading is on.
export const nextFolders = (board) => { const b = getBookmarks(board); return b.on ? b.folders : []; };

// ---------- the command ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const flags = ['--board', '--why'], words = args.filter((a, i) => !a.startsWith('--') && !flags.includes(args[i - 1]));
  const cmd = words[0] || 'list';
  const home = process.env.GRIND_HOME || os.homedir(), cfg = readJson(path.join(home, 'Library', 'Application Support', 'grind', 'runs', 'config.json'), {});
  const board = opt('--board') || cfg.board || path.resolve(HERE, '..', '..', 'answer-board');
  try {
    if (args.includes('--warning')) console.log(WARNING);
    else if (cmd === 'guide') console.log(`${GUIDE}\n\n${WARNING}`);
    else if (cmd === 'list') {
      const b = getBookmarks(board);
      console.log(`X bookmarks reading is ${b.on ? 'on' : 'off'}${b.paused ? ` (paused by a run: ${b.paused.why})` : ''}.`);
      console.log(b.folders.length ? `Folders: ${b.folders.map((x) => `"${x}"`).join(', ')}` : 'No folder named. "npm run bookmarks -- guide" shows how to make one and name it here.');
    } else if (cmd === 'add') { addFolder(board, words[1]); console.log(`Named "${checkFolder(words[1])}". ${getBookmarks(board).on ? 'The next Bookmark Reader run reads it.' : 'Reading is off: "npm run bookmarks -- on --accept-risk" turns it on, after the warning (--warning).'}`); }
    else if (cmd === 'remove') { removeFolder(board, words[1]); console.log(`Removed "${words[1]}". Roles it already queued stay.`); }
    else if (cmd === 'on') { if (!args.includes('--accept-risk')) console.log(WARNING); setOn(board, true, args.includes('--accept-risk')); console.log('X bookmarks reading is on.'); }
    else if (cmd === 'off') { setOn(board, false); console.log('X bookmarks reading is off. No run opens X.'); }
    else if (cmd === 'pause') { pause(board, opt('--why')); console.log('X bookmarks reading is paused until it is turned on again in Settings.'); }
    else if (cmd === 'next') console.log(JSON.stringify(nextFolders(board)));
    else throw new Error(`unknown command: ${cmd}. Commands: list, guide, add, remove, on, off, pause, next.`);
  } catch (e) { console.error(`bookmarks: ${e.message}`); process.exit(1); }
}
