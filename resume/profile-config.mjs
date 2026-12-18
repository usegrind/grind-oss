// The person's own settings for the workspace scripts, read from profile/config.json.
//
//   import { setting } from './profile-config.mjs';
//   const prefix = setting('identity.file_prefix', 'Your Name');   // today's value is the fallback
//
// Every caller passes the value it used before this file existed, so a missing file, a missing key, a value of the
// wrong type or a file that cannot be read changes nothing: the script behaves exactly as it did. Only a file that
// exists and cannot be parsed prints one line on stderr. The skills read the same file through their own copy of
// this reader (job-applications/scripts/profile-config.mjs).

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'profile', 'config.json');
let cfg;

function config() {
  if (cfg !== undefined) return cfg;
  cfg = null;
  if (existsSync(FILE)) {
    try { cfg = JSON.parse(readFileSync(FILE, 'utf8')); } catch (e) { console.error(`profile/config.json could not be read (${e.message}); using the built-in values.`); }
  }
  return cfg;
}

export function setting(keys, fallback) {
  let v = config();
  for (const k of keys.split('.')) {
    if (v === null || typeof v !== 'object') return fallback;
    v = v[k];
  }
  if (v === undefined || v === null) return fallback;
  if (fallback !== undefined && fallback !== null && typeof v !== typeof fallback) return fallback;
  return v;
}
