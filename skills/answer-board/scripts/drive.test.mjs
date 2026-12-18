// node scripts/drive.test.mjs : which folders count as Drive, and what a copy may do. Uses a stand-in folder, never Drive.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let n = 0; const ok = (c, w) => { if (!c) throw new Error(`FAIL: ${w}`); n++; };
const tmp = mkdtempSync(path.join(tmpdir(), 'grind-drive-')), store = path.join(tmp, 'CloudStorage');
process.env.GRIND_DRIVE_ROOT = store;
const { companyFolder, copyToDrive, driveFolders, rootOk } = await import('./drive.mjs');
try {
  ok(driveFolders().length === 0, 'no CloudStorage folder: no Drive');
  const mine = path.join(store, 'GoogleDrive-me@example.test', 'My Drive'); mkdirSync(mine, { recursive: true });
  mkdirSync(path.join(store, 'GoogleDrive-half@example.test'), { recursive: true });
  mkdirSync(path.join(store, 'OneDrive-other.example', 'Documents'), { recursive: true });
  mkdirSync(path.join(store, 'Dropbox'), { recursive: true });
  const f = driveFolders();
  ok(f.length === 1 && f[0].account === 'me@example.test' && f[0].root === mine, 'only a Google Drive folder with My Drive counts; other services are not listed');
  ok(rootOk(mine) && !rootOk(path.join(store, 'OneDrive-other.example', 'Documents')) && !rootOk(tmp) && !rootOk(''), 'a saved folder must be one of Drive\'s own');

  ok(companyFolder('Acme, Inc.') === 'Acme, Inc' && companyFolder('../../etc') === 'etc' && companyFolder('a/b\\c:d') === 'a b c d' && companyFolder('   ') === '', 'a company name is a plain folder name, never a path');

  const cv = path.join(tmp, 'the person - Resume.pdf'); writeFileSync(cv, '%PDF-1.4 test');
  const r = copyToDrive({ root: mine, file: cv, company: 'Northwind' });
  ok(r.ok && r.drivePath === 'My Drive/Job Applications/Northwind/the person - Resume.pdf' && readFileSync(path.join(mine, 'Job Applications', 'Northwind', 'the person - Resume.pdf'), 'utf8') === '%PDF-1.4 test', 'the CV goes to My Drive / Job Applications / <Company>');
  const txt = path.join(tmp, 'notes.md'); writeFileSync(txt, 'private');
  ok(!copyToDrive({ root: mine, file: txt, company: 'Northwind' }).ok && !existsSync(path.join(mine, 'Job Applications', 'Northwind', 'notes.md')), 'only a PDF, PNG or JPEG goes in');
  ok(!copyToDrive({ root: tmp, file: cv, company: 'Northwind' }).ok, 'never into a folder that is not Drive\'s');
  ok(!copyToDrive({ root: mine, file: path.join(tmp, 'missing.pdf'), company: 'Northwind' }).ok && !copyToDrive({ root: mine, file: cv, company: '...' }).ok, 'no file or no company: nothing copied');
  const outside = path.join(tmp, 'outside'); mkdirSync(outside); symlinkSync(outside, path.join(mine, 'Job Applications', 'Linked'));
  ok(!copyToDrive({ root: mine, file: cv, company: 'Linked' }).ok && !existsSync(path.join(outside, 'the person - Resume.pdf')), 'a link inside Drive never takes a file elsewhere');

  const dangling = path.join(mine, 'Job Applications', 'Danglers'); mkdirSync(dangling, { recursive: true }); symlinkSync(path.join(outside, 'nowhere.pdf'), path.join(dangling, 'the person - Resume.pdf'));
  ok(!copyToDrive({ root: mine, file: cv, company: 'Danglers' }).ok && !existsSync(path.join(outside, 'nowhere.pdf')), 'a broken link at the CV\'s name never sends the CV outside Drive');
  const store2 = path.join(tmp, 'elsewhere'); mkdirSync(store2); const mine2 = path.join(store, 'GoogleDrive-two@example.test', 'My Drive'); mkdirSync(mine2, { recursive: true }); symlinkSync(store2, path.join(mine2, 'Job Applications'));
  ok(!copyToDrive({ root: mine2, file: cv, company: 'Acme' }).ok && !existsSync(path.join(store2, 'Acme')), 'a Job Applications folder that leads outside Drive stops the copy before any folder is made out there');
  const inside = path.join(mine, 'Elsewhere in Drive'); mkdirSync(inside); symlinkSync(inside, path.join(mine, 'Job Applications', 'Linkco'));
  ok(!copyToDrive({ root: mine, file: cv, company: 'Linkco' }).ok && !existsSync(path.join(inside, 'the person - Resume.pdf')), 'a company folder that is a link, even to another folder in Drive, is refused');
  const cli = fileURLToPath(new URL('./drive.mjs', import.meta.url)), board = path.join(tmp, 'board'); mkdirSync(board);
  const run = (args) => { try { return { code: 0, out: execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env } }).trim() }; } catch (e) { return { code: e.status, out: String(e.stdout || '').trim() }; } };
  ok(run(['--copy', cv, '--company', 'Harbor', '--dir', board]).code === 1, 'not set up: exit 1, so the run uploads in the browser as before');
  writeFileSync(path.join(board, 'settings.json'), JSON.stringify({ drive: { root: mine, account: 'me@example.test' } }));
  const c = run(['--copy', cv, '--company', 'Harbor', '--dir', board]);
  ok(c.code === 0 && c.out === 'My Drive/Job Applications/Harbor/the person - Resume.pdf\tme@example.test', 'set up: exit 0, where it went and which account');
  ok(run(['--copy', cv, '--company', 'Harbor', '--dir', board]).code === 0, 'the same file again is fine');
  const cv2 = path.join(tmp, 'other', 'the person - Resume.pdf'); mkdirSync(path.dirname(cv2)); writeFileSync(cv2, '%PDF-1.4 another role');
  ok(run(['--copy', cv2, '--company', 'Harbor', '--dir', board]).code === 2 && readFileSync(path.join(mine, 'Job Applications', 'Harbor', 'the person - Resume.pdf'), 'utf8') === '%PDF-1.4 test', 'a different CV never replaces the one behind an earlier link');
  const r2 = run(['--copy', cv2, '--company', 'Harbor', '--role', 'Design Lead', '--dir', board]);
  ok(r2.code === 0 && r2.out.startsWith('My Drive/Job Applications/Harbor/Design Lead/the person - Resume.pdf'), 'with --role each role has its own folder');
  ok(run(['--copy', txt, '--company', 'Harbor', '--dir', board]).code === 2, 'a refused copy: exit 2');
  ok(run(['--copy', cv, '--company', '--role', 'X', '--dir', board]).code === 2 && !existsSync(path.join(mine, 'Job Applications', '--role')), 'a flag is never taken as the company name');
  rmSync(path.join(store, 'GoogleDrive-me@example.test'), { recursive: true });
  ok(run(['--copy', cv, '--company', 'Harbor', '--dir', board]).code === 1, 'Drive signed out since: exit 1');
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(`${n} checks pass`);
