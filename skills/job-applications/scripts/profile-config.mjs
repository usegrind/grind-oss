
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const cache = new Map();

export function readConfig(ws) {
  const p = path.join(path.resolve(ws || '.'), 'profile', 'config.json');
  if (cache.has(p)) return cache.get(p);
  let cfg = null;
  if (existsSync(p)) {
    try { cfg = JSON.parse(readFileSync(p, 'utf8')); } catch (e) { console.error(`profile/config.json could not be read (${e.message}); using the built-in values.`); }
  }
  cache.set(p, cfg);
  return cfg;
}

export function setting(ws, keys, fallback) {
  let v = readConfig(ws);
  for (const k of keys.split('.')) {
    if (v === null || typeof v !== 'object') return fallback;
    v = v[k];
  }
  if (v === undefined || v === null) return fallback;
  if (fallback !== undefined && fallback !== null && typeof v !== typeof fallback) return fallback;
  return v;
}

export function regexSetting(ws, keys, fallback) {
  const v = setting(ws, keys, null);
  if (!v || typeof v.source !== 'string') return fallback;
  try { return new RegExp(v.source, typeof v.flags === 'string' ? v.flags : ''); } catch { return fallback; }
}
