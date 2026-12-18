
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const ws = path.resolve(arg('--workspace', '.'));
const profile = path.resolve(ws, arg('--profile', 'profile'));
const n = Number(arg('--n', 5));
const norm = (s) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

const trained = new Set();
const log = path.join(profile, 'voice-training.md');
if (existsSync(log)) {
  for (const l of readFileSync(log, 'utf8').split('\n').filter((l) => /^\| \d+\.\d+ \|/.test(l))) {
    const cells = l.split('|').map((c) => c.trim());
    for (const c of [cells[2], cells[3], cells[5]]) if (c) trained.add(norm(c.replace(/\*\*/g, '').replace(/\(.*$/, '')));
  }
}

const files = [];
const add = (dir, test) => existsSync(dir) && readdirSync(dir).forEach((f) => {
  const p = path.join(dir, f);
  if (statSync(p).isDirectory()) add(p, test); else if (test(p)) files.push(p);
});
add(path.join(ws, 'applications'), (p) => p.endsWith('/cover-letter.md'));
add(path.join(ws, 'templates', 'cover-letters'), (p) => p.endsWith('.md'));
add(path.join(ws, 'resume', 'output'), (p) => p.endsWith('.txt'));

const seen = new Map();
for (const f of files) {
  const text = readFileSync(f, 'utf8').replace(/https?:\/\/\S+/g, '');
  const sentences = text.split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])\s+(?=[A-Z"])/));
  for (const raw of sentences) {
    const s = raw.replace(/^[-•>\s]+/, '').trim();
    const words = s.split(/\s+/).length;
    if (words < 6 || words > 45 || !/[.!?]"?$/.test(s) || / [|·] /.test(s) || /\[|\{\{|^Hi |^Subject:|^Thanks for your time|@/.test(s)) continue;
    const k = norm(s);
    if (!k || [...trained].some((t) => t && (k === t || k.includes(t) || t.includes(k)))) continue;
    const e = seen.get(k) || { s, files: new Set() };
    e.files.add(path.relative(ws, f));
    seen.set(k, e);
  }
}

const top = [...seen.values()].sort((a, b) => b.files.size - a.files.size || a.s.length - b.s.length).slice(0, n);
if (!top.length) { console.log('Nothing untrained found.'); process.exit(0); }
console.log(`Untrained sentences, most reused first (${files.length} files read, ${trained.size} trained lines skipped):\n`);
top.forEach((e, i) => console.log(`${i + 1}. [${e.files.size} file${e.files.size === 1 ? '' : 's'}] ${e.s}\n   e.g. ${[...e.files][0]}`));
