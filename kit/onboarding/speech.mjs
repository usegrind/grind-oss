#!/usr/bin/env node
// The speech model for interview practice: what is on this Mac, and how to get what is missing.
//
//   npm run speech               what is installed: the two tools and the model
//   npm run speech -- install    says what the model is, asks, downloads it (about 490 MB) and checks it is the right file
//   npm run speech -- install --yes     the same with no question (for a session where Claude read you the notice first)
//   npm run speech -- remove     deletes the model; interview practice then works by typing only
//   npm run speech -- notice     the plain notice about the model, and nothing else
//
// Interview practice on the board listens to a spoken answer and writes it down on this Mac: nothing you say is sent
// anywhere. Speech is a standard part of the product: set-up offers the model to everyone, after a plain notice saying
// what it is, and a person who would rather not have it says no or removes it. It needs two free tools (whisper-cli and ffmpeg, installed with Homebrew, which this script never runs
// for you) and one model file, kept where the board looks for it.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';

const HOME = process.env.GRIND_HOME || os.homedir();
const DIR = path.join(HOME, 'Library', 'Application Support', 'Grind', 'whisper');   // where the board's server looks first
const MODEL = path.join(DIR, 'ggml-small.en.bin');
const URL_ = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin';
const SHA = 'c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d', SIZE = 487614201;
export const NOTICE = "Speech for interview practice. Grind fetches one file, a speech model of about 490 MB, so practice can write down what you say. What it is: Whisper, an open-source speech model released by OpenAI under the MIT licence, in the form published by the whisper.cpp project. It is data, not a program: it cannot run by itself or start anything. It is used only when you press the microphone in interview practice, it works on this Mac with no connection, and nothing you say is sent anywhere. Grind checks the file against a fixed fingerprint and keeps it only if it matches exactly. You can stop the download at any time (Control-C), and remove the file later with: npm run speech -- remove.";
const tool = (n) => [`/opt/homebrew/bin/${n}`, `/usr/local/bin/${n}`].find((p) => existsSync(p)) || '';
const sha = (f) => new Promise((ok, no) => { const h = createHash('sha256'); createReadStream(f).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });
const args = process.argv.slice(2), cmd = args.find((a) => !a.startsWith('--')) || 'status';

const whisper = tool('whisper-cli'), ffmpeg = tool('ffmpeg'), model = existsSync(MODEL) && statSync(MODEL).size === SIZE;
if (cmd === 'status') {
  console.log(`whisper-cli  ${whisper || 'missing'}`);
  console.log(`ffmpeg       ${ffmpeg || 'missing'}`);
  console.log(`model        ${model ? MODEL : existsSync(MODEL) ? 'incomplete: run "npm run speech -- install" again' : 'missing'}`);
  if (!whisper || !ffmpeg) console.log(`\nInstall the tools yourself, in Terminal:  brew install ${[!whisper && 'whisper-cpp', !ffmpeg && 'ffmpeg'].filter(Boolean).join(' ')}\n(Homebrew: https://brew.sh. This script never installs programs for you.)`);
  if (!model) console.log('\nThe model: "npm run speech -- install" downloads it (about 490 MB).');
  if (whisper && ffmpeg && model) console.log('\nSpeech is ready. Restart the board and the microphone appears in interview practice.');
  process.exit(whisper && ffmpeg && model ? 0 : 1);
} else if (cmd === 'install') {
  if (model) { console.log(`The model is already here: ${MODEL}`); process.exit(0); }
  console.log(`This downloads one file, about 490 MB, from ${URL_}\nto ${MODEL}\nand checks it against the expected fingerprint before keeping it.`);
  console.log(`\n${NOTICE}\n`);
  if (!args.includes('--yes')) {
    if (!process.stdin.isTTY) { console.error('speech: not downloaded. Run it in Terminal to be asked, or add --yes once the notice above has been read to the person.'); process.exit(1); }
    const rl = createInterface({ input: process.stdin, output: process.stdout }); const a = (await rl.question('Fetch it now? (y/n) [y]: ')).trim(); rl.close();
    if (a && !/^y/i.test(a)) { console.log('Nothing was downloaded. Interview practice works by typing; "npm run speech -- install" fetches the model whenever you like.'); process.exit(0); }
  }
  mkdirSync(DIR, { recursive: true });
  const part = `${MODEL}.part`;
  const r = spawnSync('curl', ['-L', '--fail', '--progress-bar', '-o', part, URL_], { stdio: 'inherit' });
  if (r.status !== 0) { rmSync(part, { force: true }); console.error('speech: the download failed. Nothing was kept; try again later.'); process.exit(1); }
  if ((await sha(part)) !== SHA) { rmSync(part, { force: true }); console.error('speech: the file is not the expected one, so it was deleted. Try again; if it repeats, the model has changed and the kit needs an update.'); process.exit(1); }
  renameSync(part, MODEL);
  console.log(`Saved and checked: ${MODEL}\n"npm run speech" shows what else is needed.`);
} else if (cmd === 'notice') { console.log(NOTICE);
} else if (cmd === 'remove') {
  if (!existsSync(MODEL) && !existsSync(`${MODEL}.part`)) { console.log('There is no model to remove.'); process.exit(0); }
  rmSync(MODEL, { force: true }); rmSync(`${MODEL}.part`, { force: true });
  console.log(`Removed ${MODEL}\nInterview practice works by typing. The two tools, if you installed them, are yours to keep or remove (brew uninstall whisper-cpp ffmpeg).`);
} else { console.error(`speech: unknown command: ${cmd}. Commands: status, install, remove, notice.`); process.exit(2); }
