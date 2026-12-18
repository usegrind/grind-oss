import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STORAGE = () => process.env.GRIND_DRIVE_ROOT || path.join(os.homedir(), 'Library', 'CloudStorage');
const real = (p) => { try { return realpathSync(p); } catch { return ''; } };
export const FOLDER = 'Job Applications';
const OK_TYPES = new Set(['.pdf', '.png', '.jpg', '.jpeg']);

export function driveFolders() {
  let names = []; try { names = readdirSync(STORAGE()); } catch { return []; }
  return names.filter((n) => /^GoogleDrive-[^/]{1,200}$/.test(n)).map((n) => {
    const base = path.join(STORAGE(), n), mine = ['My Drive', 'Meine Ablage', 'Mon Drive', 'Mi unidad'].map((m) => path.join(base, m)).find((p) => existsSync(p));
    return mine ? { account: n.slice('GoogleDrive-'.length), root: mine } : null;
  }).filter(Boolean);
}

/** Whether a saved root is still one of Drive's own folders (it may have been signed out or moved). */
export const rootOk = (root) => !!root && driveFolders().some((f) => real(f.root) === real(root) && real(root) !== '');

/** A company name as a folder name: letters, digits and simple punctuation; never a path. */
export const companyFolder = (name) => String(name || '').normalize('NFC').replace(/[^\p{L}\p{N} .,&'()+-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80);

const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
/**
 * Copy one file into <root>/Job Applications/<Company>/[<Role>/]. Returns { ok, dest, drivePath } or { ok: false, error }.
 * A different file already there is never replaced: a link shared for one role must keep showing that role's CV.
 */
export function copyToDrive({ root, file, company, role = '' }) {
  if (!rootOk(root)) return { ok: false, error: 'Drive is not set up on this Mac (Settings, Integrations, Drive).' };
  const folder = companyFolder(company), sub = companyFolder(role); if (!folder) return { ok: false, error: 'no company name' };
  const src = real(file); if (!src || !statSync(src).isFile()) return { ok: false, error: 'no such file' };
  if (!OK_TYPES.has(path.extname(src).toLowerCase())) return { ok: false, error: 'only a PDF, PNG or JPEG goes to Drive' };
  if (statSync(src).size > 25 * 1024 * 1024) return { ok: false, error: 'the file is over 25 MB' };
  // Each folder is made one at a time, and each must really be inside Drive before anything goes in it: a link inside
  // Drive that leads elsewhere stops the copy before any folder is made out there.
  const base = real(root); let dir = base;
  for (const part of [FOLDER, folder, ...(sub ? [sub] : [])]) {
    dir = path.join(dir, part);
    if (!existsSync(dir)) mkdirSync(dir);
    if (lstatSync(dir).isSymbolicLink() || !real(dir).startsWith(base + path.sep) || !statSync(dir).isDirectory()) return { ok: false, error: 'a folder in the way is not a plain folder inside Drive' };   // a link, even to another folder in Drive, would put the CV somewhere the printed path does not name
  }
  const dest = path.join(dir, path.basename(src));
  let there = null; try { there = lstatSync(dest); } catch {}
  if (there && !there.isFile()) return { ok: false, error: 'something that is not a plain file has that name in Drive' };   // a link (even a broken one) or a folder
  if (there && sha(dest) !== sha(src)) return { ok: false, error: 'a different file with that name is already in that folder; upload in the browser' };
  copyFileSync(src, dest);
  return { ok: true, dest, drivePath: `My Drive/${FOLDER}/${folder}/${sub ? `${sub}/` : ''}${path.basename(src)}` };
}

// node drive.mjs --copy <file> --company <name> [--role <role>] --dir <board folder>
//   exit 0 and print where it went in Drive; exit 1 when Drive is not set up (the run uploads in the browser as before);
//   exit 2 when the copy was refused or failed.
const self = (() => { try { return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1] || ''); } catch { return false; } })();
if (self && process.argv.includes('--copy')) {
  const arg = (k) => { const i = process.argv.indexOf(k), v = i > 0 ? process.argv[i + 1] || '' : ''; return v.startsWith('--') ? '' : v; };   // a flag is never a value
  let set = {}; try { set = JSON.parse(readFileSync(path.join(arg('--dir'), 'settings.json'), 'utf8')).drive || {}; } catch {}
  if (!set.root || !rootOk(set.root)) { console.log('Drive is not set up on this Mac: upload in the browser.'); process.exit(1); }
  let r; try { r = copyToDrive({ root: set.root, file: arg('--copy'), company: arg('--company'), role: arg('--role') }); } catch (err) { r = { ok: false, error: String(err?.code || err?.message || err).slice(0, 120) }; }   // never a stack trace: a refusal
  if (!r.ok) { console.log(`not copied: ${r.error}`); process.exit(2); }
  console.log(`${r.drivePath}\t${set.account || ''}`); process.exit(0);   // where it went, and which Google account's Drive
}
