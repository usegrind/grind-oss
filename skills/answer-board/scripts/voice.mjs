import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, renameSync, chmodSync, copyFileSync } from 'node:fs';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const WS = path.resolve(arg('workspace', '.')), DIR = path.resolve(arg('dir', path.join(WS, 'answer-board'))), CTX = path.join(DIR, 'context');
const FILES = [['voice.md', 'How you write'], ['voice-training.md', 'Sentence training'], ['answer-bank.md', 'Your approved answers']];
const read = (n) => { try { return readFileSync(path.join(WS, 'profile', n), 'utf8'); } catch { return ''; } };
const clean = (s) => String(s).replace(/\u2014/g, ',').replace(/\*\*/g, '').replace(/`/g, '').trim();

// "## Heading" sections of a markdown file, with their bullet lines
function sections(md) {
  const out = []; let cur = null;
  for (const line of md.split('\n')) {
    const h = line.match(/^##\s+(.+)/); if (h) { cur = { title: clean(h[1]), items: [] }; out.push(cur); continue; }
    if (!cur) continue;
    const b = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)/); if (b) { cur.items.push(clean(b[1]).replace(/\s*\((?:\d+\.\d+[,;\s]*)+[^)]*\)\s*$/, '')); continue; }
    const t = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/); if (t && !/^-+$/.test(t[1]) && !/^(Channel|Where)$/i.test(t[1])) cur.items.push(`${clean(t[1])}: ${clean(t[2])}`);
  }
  return out;
}
const voice = read('voice.md'), training_text = read('voice-training.md'), bank = read('answer-bank.md');
const vs = sections(voice), ts = sections(training_text);
const pick = (list, re) => list.find((s) => re.test(s.title));
const rules = [['Keep', /^Keep\b/], ['Never', /^Never\b/], ['By channel', /^By channel/], ['Sign-off', /^Sign-off/]].map(([t, re]) => { const s = pick(vs, re); return s ? { title: t, items: s.items.slice(0, 12) } : null; }).filter((r) => r && r.items.length);
const learned = pick(vs, /^Rules learned from edits/)?.items.length || 0;
const channels = [...training_text.matchAll(/`(applications|outreach|messages|product-docs)`\s*\(([^)]+)\)/g)].map((m) => ({ id: m[1], label: m[1].replace('-', ' '), what: clean(m[2]) })).filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i);
const principles = (pick(ts, /^Principles/)?.items || []).slice(0, 12);
const rounds = (training_text.match(/^###\s+(Round|Real drafts)/gm) || []).length;
const approved = (bank.match(/^>\s+\S/gm) || []).length;
const files = FILES.map(([n, label]) => { const p = path.join(WS, 'profile', n); return existsSync(p) ? { name: n, label, size: statSync(p).size, updated: new Date(statSync(p).mtimeMs).toISOString() } : null; }).filter(Boolean);

const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const isoOf = (t) => { const m = String(t).match(/(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{4})/); return m ? `${m[3]}-${String(MON[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim());
const training = [];
let round = null;
for (const line of training_md()) {
  const h = line.match(/^###\s+(.+)/); if (h) { round = { title: clean(h[1]).replace(/\s*\(.*\)\s*$/, ''), about: (clean(h[1]).match(/\(([^)]*)\)\s*$/) || [])[1] || '', date: isoOf(h[1]), channel: '' }; continue; }
  const c = line.match(/^Channel:\s*(\S+)/); if (c && round) { round.channel = c[1]; continue; }
  if (!round || !/^\|\s*(?:[A-Z]\.)?\d/.test(line)) continue;
  const [n, stock, guess, verdict, his] = cells(line); if (!guess || !his) continue;
  const g = clean(guess).replace(/\s*\[predicted:[^\]]*\]\s*$/, ''), bold = (his.match(/\*\*(.+?)\*\*/) || [])[1] || '';
  const mine = /^the same\.?$/i.test(clean(bold)) ? g : clean(bold) || '';
  if (!mine || /^\(new/.test(g)) continue;
  training.push({ n, round: round.title, about: round.about, date: round.date, channel: round.channel, guess: g.slice(0, 600), his: mine.slice(0, 600), verdict: clean(verdict).slice(0, 160), stock: /^\(new/.test(stock) ? '' : clean(stock).slice(0, 400) });
}
function training_md() { return training_text.split('\n'); }
const learnedList = (() => {
  const sec = (voice.split(/^## Rules learned from edits/m)[1] || '').split(/^## /m)[0];
  return sec.split('\n').filter((l) => /^- /.test(l)).map((l) => {
    const t = l.slice(2), b = (t.match(/^\*\*(.+?)\*\*/) || [])[1] || '';
    const when = (t.match(/^(\d{4}-\d{2}-\d{2}):/) || [])[1] || isoOf((b || t).match(/\(?([^)]*\d{4})/)?.[1] || '');
    const from = (b.match(/\d{4},\s*([^)]+)\)/) || [])[1] || '';
    const rule = clean(b ? b.replace(/\s*\(?[^)]*\d{4}[^)]*\)\.?$/, '') : t.replace(/^\d{4}-\d{2}-\d{2}:\s*/, ''));
    const more = clean(b ? t.slice(b.length + 4) : '');
    return { date: when, rule: rule.slice(0, 260), from: clean(from).slice(0, 80), more: more.slice(0, 320) };
  }).filter((x) => x.rule).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 16);
})();
const used = (() => {
  let rows = []; try { rows = csvRows(readFileSync(path.join(WS, 'profile', 'outcomes.csv'), 'utf8')); } catch { return []; }
  return rows.filter((r) => r.date_sent && r.kind === 'job').sort((a, b) => String(b.applied_at || b.date_sent).localeCompare(String(a.applied_at || a.date_sent))).map((r) => {
    let sub = ''; try { sub = readFileSync(path.join(WS, 'applications', r.id, 'form-answers-submitted.md'), 'utf8'); } catch {}
    const answers = (sub.match(/^\s*> \S.*$/gm) || []).map((x) => clean(x.replace(/^\s*> /, '')));
    const letter = /^yes/i.test(r.cover_letter || '');
    return { id: r.id, company: clean(r.company).replace(/\s*\(.*$/, '').slice(0, 80), role: clean(r.role).slice(0, 140), date: (r.applied_at || r.date_sent).slice(0, 16), letter, answers: answers.length, sample: (answers[0] || '').slice(0, 220), bank: /answer-bank/.test(r.answers_used || '') };
  }).filter((x) => x.letter || x.answers).slice(0, 14);
})();
function csvRows(text) {   // CSV with quotes
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') q = false; else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (ch !== '\r') f += ch; }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...rest] = rows; return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}

const doc = { built: new Date().toISOString(), rules, learned, channels, principles, rounds, approved, files, chars: voice.length, training: training.slice(-60), learnedList, used };
if (process.argv.includes('--write')) {
  mkdirSync(CTX, { recursive: true });
  for (const [n] of FILES) { const src = path.join(WS, 'profile', n); if (existsSync(src)) { copyFileSync(src, path.join(CTX, n)); chmodSync(path.join(CTX, n), 0o600); } }
  const p = path.join(DIR, 'voice.json'), tmp = `${p}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n'); renameSync(tmp, p);
}
console.log(`voice: ${rules.length} rule groups, ${learned} learned rules, ${channels.length} channels, ${rounds} training rounds, ${approved} approved lines; ${training.length} trained pairs, ${learnedList.length} dated rules, ${used.length} recent sends in his words`);
