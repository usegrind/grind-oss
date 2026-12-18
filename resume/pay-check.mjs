
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const ws = path.resolve(opt('--workspace') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const cfgPath = path.join(ws, 'profile', 'config.json');
const usage = 'Usage: npm run pay -- <amount> <CURRENCY> --mode <one of the modes in profile/config.json pay.floors>';

let cfg = {};
if (existsSync(cfgPath)) {
  try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch (e) { console.error(`profile/config.json could not be read (${e.message}). Fix it, then run again.`); process.exit(2); }
}
const raw = cfg.pay?.floors;
const floors = Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([, f]) => Array.isArray(f)
  && typeof f[0] === 'number' && f[0] > 0 && typeof f[1] === 'string' && /^[A-Z]{3}$/.test(f[1])));
const bad = Object.keys(raw && typeof raw === 'object' ? raw : {}).filter((k) => !(k in floors));
if (!Object.keys(floors).length) {
  console.error([
    'No pay floor is set, so there is nothing to check against (this script has no built-in numbers).',
    'Set yours in onboarding (area D8, "Money: floor and target"): the least you would accept, with its currency and unit,',
    'and how it changes by work mode or place. It is saved as profile/config.json pay.floors, for example',
    '  "pay": { "floors": { "anywhere": [<amount>, "<CURRENCY>"] } }',
    'Until then, hold any role whose pay matters and ask.',
  ].join('\n'));
  process.exit(3);
}
if (bad.length) console.error(`Ignored in pay.floors (each must be [amount, "ABC"] or [amount, "ABC", "unit"]): ${bad.join(', ')}.`);

const mode = opt('--mode');
const [amountRaw, currency = ''] = args.filter((a, i) => !a.startsWith('--') && !['--mode', '--workspace'].includes(args[i - 1]));
const amount = Number(String(amountRaw ?? '').replace(/[,_\s]/g, '').replace(/k$/i, '000'));
if (!mode) { console.error(`${usage}\nModes set: ${Object.keys(floors).join(', ')}.`); process.exit(2); }
if (!floors[mode]) {
  console.error(`No floor set for "${mode}". Modes set: ${Object.keys(floors).join(', ')}. Add "${mode}" to pay.floors in onboarding (D8), or use one of those.`);
  process.exit(3);
}
if (!amount || !/^[A-Za-z]{3}$/.test(currency)) { console.error(`${usage}\nThe currency is required (three letters, e.g. EUR).`); process.exit(2); }

const cur = currency.toUpperCase();
const [floor, floorCur, unitSet] = floors[mode];
const unit = unitSet || ({ hourly: 'hour', daily: 'day', monthly: 'month', project: 'project' }[mode]) || 'year';
let inFloorCur = amount;
let asOf = '';
if (cur !== floorCur) {
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(15000) });
    const d = await r.json();
    if (d.result !== 'success' || !d.rates?.[cur] || !d.rates?.[floorCur]) throw new Error(`no rate for ${cur} or ${floorCur}`);
    inFloorCur = Math.round((amount / d.rates[cur]) * d.rates[floorCur]);
    asOf = d.time_last_update_utc;
  } catch (e) {
    console.error(`Could not read the ${cur} to ${floorCur} rate (${e.message}). Do not guess: hold the role and say why.`);
    process.exit(2);
  }
}
const fmt = (n, c) => `${n.toLocaleString('en-US')} ${c}`;
const ok = inFloorCur >= floor;
console.log(`${fmt(amount, cur)} a${unit === 'hour' ? 'n' : ''} ${unit}${cur !== floorCur ? ` = ${fmt(inFloorCur, floorCur)} (rates as of ${asOf})` : ''}`);
console.log(`${ok ? 'MEETS' : 'UNDER'} the ${mode} floor of ${fmt(floor, floorCur)} a${unit === 'hour' ? 'n' : ''} ${unit}${ok ? '' : ` by ${fmt(floor - inFloorCur, floorCur)}`}.`);
process.exit(ok ? 0 : 1);
