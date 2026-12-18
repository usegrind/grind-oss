import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
export function addActivity(dir, entry) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'activity.json');
  let list = []; try { list = JSON.parse(readFileSync(file, 'utf8')); } catch { /* new feed */ }
  list.unshift({ at: new Date().toISOString(), kind: entry.kind || 'info', text: String(entry.text).slice(0, 400), ...(entry.card ? { card: entry.card } : {}), ...(entry.from || entry.to ? { from: String(entry.from || '').slice(0, 80), to: String(entry.to || '').slice(0, 80) } : {}) });
  const tmp = `${file}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(list.slice(0, 300), null, 2) + '\n'); renameSync(tmp, file);
}
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const dir = path.resolve(arg('dir', path.join(process.env.HOME, 'Library/Application Support/Grind/answer-board')));
  if (!arg('text')) { console.error('Need --text.'); process.exit(1); }
  addActivity(dir, { text: arg('text'), kind: arg('kind', 'info'), card: arg('card'), from: arg('from'), to: arg('to') });
  console.log('Added to the activity feed.');
}
