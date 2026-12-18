
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const UNKNOWN = Symbol('unknown');
const DIR = path.join(os.homedir(), 'Library', 'Application Support', 'job-applications');
const FILE = path.join(DIR, 'host-limits.json');

// Starting points: what each host is known to tolerate. Unknown hosts start at 300 ms, four at a time.
const START = {
  'apply.workable.com': { gap: 6000, conc: 1, note: 'locks a connection out for about an hour after a few dozen quick calls' },
  'api.smartrecruiters.com': { gap: 500, conc: 2 },
  'hn.algolia.com': { gap: 500, conc: 2 },
  'himalayas.app': { gap: 1500, conc: 1 },
  'jobicy.com': { gap: 1500, conc: 1, perDay: 12 },
  'weworkremotely.com': { gap: 1500, conc: 1, perDay: 12 },
  'techcrunch.com': { gap: 1500, conc: 1, perDay: 12 },
  'remotive.com': { gap: 2000, conc: 1, perDay: 4, note: 'its API asks for at most 4 calls a day' },
  'dribbble.com': { gap: 1500, conc: 1, perDay: 12 },
  'cryptocurrencyjobs.co': { gap: 1500, conc: 1, perDay: 12 },
  'remoteok.com': { gap: 2000, conc: 1, perDay: 4, note: 'one feed of all jobs; once a day is enough' },
  'www.arbeitnow.com': { gap: 1500, conc: 1, perDay: 12 },
};
const BASE = { gap: 300, conc: 4 };
const myworkday = (h) => /\.myworkdayjobs\.com$/.test(h) ? { gap: 800, conc: 2 } : null;

const today = () => new Date().toISOString().slice(0, 10);
let state = {};
try { state = JSON.parse(readFileSync(FILE, 'utf8')); } catch { state = {}; }
const run = {}; // per host, this process only: queue, in flight, blocks, clean streak

function host(h) {
  const start = START[h] || myworkday(h) || BASE;
  const s = (state[h] ||= { gap: start.gap, blocks: [] });
  if (s.gap < start.gap) s.gap = start.gap;
  if (s.day !== today()) { s.day = today(); s.callsToday = 0; }
  const r = (run[h] ||= { last: 0, inFlight: 0, waiting: [], blocks: 0, clean: 0, closed: false });
  return { start, s, r };
}
function save() {
  try { mkdirSync(DIR, { recursive: true }); writeFileSync(FILE, JSON.stringify(state, null, 1)); } catch { /* best effort */ }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function slot(h) {
  const { start, s, r } = host(h);
  while (r.inFlight >= (start.conc || 1)) await new Promise((res) => r.waiting.push(res));
  r.inFlight++;
  const wait = r.last + s.gap - Date.now();
  if (wait > 0) await sleep(wait);
  r.last = Date.now();
}
function release(h) {
  const r = run[h];
  r.inFlight--;
  const next = r.waiting.shift();
  if (next) next();
}

function block(h, status, res, why) {
  const { start, s, r } = host(h);
  const retryAfter = Number(res?.headers.get('retry-after')) || null;
  r.blocks++;
  s.blocks = [...(s.blocks || []), { at: new Date().toISOString(), status, retryAfter, why }].slice(-20);
  s.gap = Math.min(Math.max(s.gap * 2, start.gap), 60000);
  r.clean = 0;
  if (r.blocks >= 2 || (retryAfter && retryAfter > 120)) {
    r.closed = true;
    s.restUntil = new Date(Date.now() + (retryAfter ? retryAfter * 1000 : 3600000)).toISOString();
    console.error(`[polite-fetch] ${h}: blocked (${status}${retryAfter ? `, retry-after ${retryAfter}s` : ''}); resting until ${s.restUntil.slice(11, 16)} UTC, gap now ${s.gap} ms`);
  }
  save();
  return retryAfter;
}

export async function politeGet(url, { as = 'json', init = {}, tries = 3, timeout = 20000 } = {}) {
  const h = new URL(url).host;
  const { start, s, r } = host(h);
  if (r.closed) return UNKNOWN;
  if (s.restUntil && Date.parse(s.restUntil) > Date.now()) {
    if (!r.toldRest) { console.error(`[polite-fetch] ${h}: resting until ${s.restUntil.slice(11, 16)} UTC after a block; skipped`); r.toldRest = true; }
    r.closed = true;
    return UNKNOWN;
  }
  if (start.perDay && s.callsToday >= start.perDay) { r.closed = true; return UNKNOWN; }
  for (let i = 0; i < tries; i++) {
    await slot(h);
    s.callsToday = (s.callsToday || 0) + 1;
    let res;
    try {
      res = await fetch(url, { redirect: 'follow', ...init, signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'job-applications/1.0 (personal job search)', ...(init.headers || {}) } });
    } catch {
      release(h);
      await sleep(1000 * 2 ** i);
      continue;
    }
    release(h);
    if (res.status === 429 || res.status === 503) {
      await res.arrayBuffer().catch(() => {});
      const ra = block(h, res.status, res, res.status === 429 ? 'too many requests' : 'service unavailable');
      if (run[h].closed) return UNKNOWN;
      await sleep(Math.min((ra || 0) * 1000 || s.gap * 2, 60000));
      continue;
    }
    if (res.status >= 500) { await res.arrayBuffer().catch(() => {}); await sleep(2000 * 2 ** i); continue; }
    // Announced allowance: wait out the window when it is nearly spent.
    const remaining = Number(res.headers.get('ratelimit-remaining') ?? res.headers.get('x-ratelimit-remaining'));
    const reset = Number(res.headers.get('ratelimit-reset') ?? res.headers.get('x-ratelimit-reset'));
    if (Number.isFinite(remaining) && remaining <= 1 && Number.isFinite(reset)) {
      const ms = reset > 1e9 ? reset * 1000 - Date.now() : reset * 1000;
      s.lastLimit = { at: new Date().toISOString(), remaining, resetMs: ms };
      run[h].last = Date.now() + Math.min(Math.max(ms, 0), 120000);
    }
    if (++run[h].clean >= 25 && s.gap > start.gap) { s.gap = Math.max(start.gap, Math.round(s.gap * 0.8)); run[h].clean = 0; }
    if (as === 'page') return { status: res.status, url: res.url, text: await res.text().catch(() => '') };
    if (!res.ok) { await res.arrayBuffer().catch(() => {}); return null; }
    const body = await res.text().catch(() => null);
    if (body === null) continue;
    if (as === 'text') return body;
    try { return JSON.parse(body); } catch { return null; }
  }
  return UNKNOWN;
}

process.on('exit', save);

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && process.argv.includes('--report')) {
  const rows = Object.entries(state).sort((a, b) => (b[1].blocks?.length || 0) - (a[1].blocks?.length || 0));
  if (!rows.length) console.log('Nothing learned yet.');
  for (const [h, s] of rows) {
    const last = s.blocks?.at(-1);
    console.log(`${h}: gap ${s.gap} ms, ${s.callsToday || 0} calls today, ${s.blocks?.length || 0} blocks${last ? ` (last ${last.at.slice(0, 16)}, ${last.status}, ${last.why}${last.retryAfter ? `, retry-after ${last.retryAfter}s` : ''})` : ''}${s.restUntil && Date.parse(s.restUntil) > Date.now() ? `, resting until ${s.restUntil.slice(11, 16)} UTC` : ''}${START[h]?.note ? `. ${START[h].note}` : ''}`);
  }
}
