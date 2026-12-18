
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i > -1 ? argv[i + 1] : d; };
const cmd = argv[0];
const ws = path.resolve(opt('--workspace', '.'));
const profile = path.resolve(ws, opt('--profile', 'profile'));
const logPath = path.join(profile, 'voice-training.md');
if (!existsSync(logPath)) { console.error(`No training log at ${logPath}`); process.exit(1); }
const log = readFileSync(logPath, 'utf8');

const words = (s) => s.toLowerCase().replace(/[’]/g, "'").match(/[a-z0-9'%+]+/g) || [];
const CHANNELS = {
  applications: 'CVs, cover letters and application form answers',
  outreach: 'cold emails to founders, clients and investors',
  messages: 'LinkedIn and X messages and notes, email replies and follow-ups',
  'product-docs': 'READMEs, changelogs and other product documentation',
};
const STOP = new Set('a an the and or to of in on at for with by as is was were be i my we our it its that this these those from'.split(' '));
const content = (s) => words(s).filter((w) => !STOP.has(w));

// ---------------------------------------------------------------- data
// Each row takes the channel of the "### " section it sits in; a section with no Channel line is 'untagged'.
function parsePairs(text) {
  const out = [];
  let channel = 'untagged', section = '';
  for (const l of text.split('\n')) {
    if (/^#{2,3} /.test(l)) { section = l.replace(/^#+ /, '').trim(); channel = 'untagged'; continue; }
    const ch = l.match(/^Channel:\s*([a-z-]+)\s*$/);
    if (ch) { channel = ch[1]; continue; }
    if (!/^\|\s*[A-Z0-9]+\.\d+\s*\|/.test(l)) continue;
    const c = l.split('|').slice(1, -1).map((x) => x.trim());
    const guess = c[2].replace(/\s*\[predicted:[^\]]*\]/, '').trim();
    let his = (c[4].match(/\*\*(.+?)\*\*/) || [, c[4]])[1].trim();
    if (/^the same\.?$/i.test(his)) his = guess; // approved unchanged
    const predicted = (c[2].match(/\[predicted: ([^\]]+)\]/) || [])[1] || '';
    out.push({ id: c[0], round: c[0].split('.')[0], channel, section, stock: c[1], guess, predicted, verdict: c[3], his, note: c[4].replace(/\*\*.+?\*\*/, '').trim() });
  }
  return out;
}
const pairs = parsePairs(log);
const unknown = [...new Set(pairs.map((p) => p.channel))].filter((c) => !CHANNELS[c]);
// --channel a or a,b: which channels a command may draw on.
function channelFilter(required) {
  const raw = opt('--channel', '');
  if (!raw) {
    if (!required) return null;
    console.error(`Say where the writing goes: --channel ${Object.keys(CHANNELS).join(' | ')}`);
    for (const [k, v] of Object.entries(CHANNELS)) console.error(`  ${k.padEnd(13)} ${v} (${pairs.filter((p) => p.channel === k).length} pairs)`);
    process.exit(2);
  }
  const list = raw.split(',').map((s) => s.trim());
  const bad = list.filter((c) => !CHANNELS[c]);
  if (bad.length) { console.error(`Unknown channel: ${bad.join(', ')}. Use: ${Object.keys(CHANNELS).join(', ')}`); process.exit(2); }
  return list;
}
const principles = [...log.matchAll(/^(\d+)\. \*\*(.+?)\*\*(.*)$/gm)].map((m) => ({ n: Number(m[1]), title: m[2], text: m[3].trim() }));

function similarity(a, b) { // 1 = same words in the same order
  const x = words(a), y = words(b);
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return 1 - d[x.length][y.length] / Math.max(x.length, y.length, 1);
}
const accepted = (p) => /^accepted/i.test(p.verdict) || similarity(p.guess, p.his) === 1;

// ---------------------------------------------------------------- commands
function stats() {
  const rounds = [...new Set(pairs.map((p) => `${p.round}|${p.channel}`))];
  console.log(`${pairs.length} pairs, ${principles.length} principles.\n`);
  console.log('By channel: ' + [...Object.keys(CHANNELS), 'untagged'].map((c) => `${c} ${pairs.filter((p) => p.channel === c).length}`).join(', ') + '\n');
  console.log('round  channel        pairs  accepted  guess~his  his/stock length  predictions right');
  for (const rc of rounds) {
    const [r, ch] = rc.split('|');
    const ps = pairs.filter((p) => p.round === r && p.channel === ch);
    const sim = ps.reduce((s, p) => s + similarity(p.guess, p.his), 0) / ps.length;
    const len = ps.reduce((s, p) => s + words(p.his).length / Math.max(words(p.stock).length, 1), 0) / ps.length;
    const pr = ps.filter((p) => p.predicted);
    const right = pr.filter((p) => (/^accepted/i.test(p.predicted)) === accepted(p)).length;
    console.log(`${r.padEnd(6)} ${ch.padEnd(14)} ${String(ps.length).padEnd(6)} ${String(ps.filter(accepted).length).padEnd(9)} ${(sim * 100).toFixed(0).padStart(4)}%     ${len.toFixed(2)}x             ${pr.length ? `${right}/${pr.length}` : '-'}`);
  }
  console.log('\nguess~his: how close Claude\'s guesses were to his versions. Rising means the loop is learning.');
  console.log('his/stock length: below 1 means he cuts, above 1 means he adds. Use it to size new drafts.');
  console.log('predictions right: whether Claude expected the guess to be accepted as written. Low means mis-calibrated.');
  if (unknown.length) console.log(`\nSections without a known Channel line (${unknown.join(', ')}): their pairs are never used as examples. Add "Channel: <name>" under each heading.`);
  if (pairs.length < 50) console.log(`\nOnly ${pairs.length} pairs. Not enough to call the voice learned: keep training, and cover every kind of text.`);
}

function examples(query, k) {
  const allowed = channelFilter(true);
  const pool = pairs.filter((p) => allowed.includes(p.channel));
  const q = new Set(content(query));
  const ranked = pool.map((p) => {
    const w = new Set(content(`${p.stock} ${p.his}`));
    const overlap = [...q].filter((x) => w.has(x)).length;
    return { p, s: overlap / Math.max(1, Math.sqrt(q.size * w.size)) };
  }).sort((a, b) => b.s - a.s).slice(0, k);
  console.log(`Closest approved versions for: "${query}" (channel: ${allowed.join(', ')}; ${pool.length} pairs)\n`);
  if (!pool.length) console.log('No approved pairs in this channel yet: write from the principles and voice.md, and log what the person approves under this channel.\n');
  for (const { p, s } of ranked) console.log(`${p.id} (${(s * 100).toFixed(0)}%)  ${p.his}\n      was: ${p.stock}\n`);
  console.log('Principles:');
  for (const pr of principles) console.log(`  ${pr.n}. ${pr.title}`);
}

function score(text) {
  const banned = existsSync(path.join(profile, 'banned.txt'))
    ? readFileSync(path.join(profile, 'banned.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  const toRe = (r) => (r.startsWith('/') ? new RegExp(r.slice(1, r.lastIndexOf('/')), r.slice(r.lastIndexOf('/') + 1)) : new RegExp(r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  const rules = [
    { re: /\bbasically\b|\bright\?|\byou know\b/i, why: 'chat filler (principle 1)', must: true },
    { re: /\bI (?:design|designed|build|built|make|made) my\b/i, why: 'redundant possessive after "I" (principle 4)', must: true },
    { re: /\bfrom \w+ to \w+ to \w+/i, why: 'doubled phrase, pick one (voice.md, 30 Oct)', must: true },
    { re: /\b(\w+) \w+, \1 \w+/i, why: 'three-beat slogan like "real X, real Y" (voice.md, 30 Oct)', must: true },
    { re: /\bwhat (?:they|people|users|players) said\b/i, why: 'say where it came from (principle 10)', must: false },
    { re: /(?:^|[.!?]\s+)(?:I )?[Aa]lso\b/, why: '"also": is there a related statement just before? (principle 5)', must: false },
  ];
  const only = channelFilter(false);
  const sized = only ? pairs.filter((p) => only.includes(p.channel)) : pairs;
  const myLens = (sized.length ? sized : pairs).map((p) => words(p.his).length).sort((a, b) => a - b);
  const median = myLens[Math.floor(myLens.length / 2)] || 20;
  const flags = [];
  const sentences = text.replace(/\r/g, '').split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])\s+(?=[A-Z"])/)).map((s) => s.trim()).filter(Boolean);
  for (const s of sentences) {
    for (const r of rules) if (r.re.test(s)) flags.push({ s, why: r.why, must: r.must });
    for (const b of banned) { try { if (toRe(b).test(s)) flags.push({ s, why: `banned: ${b}`, must: true }); } catch { /* skip bad pattern */ } }
    if (words(s).length > median * 1.8) flags.push({ s, why: `${words(s).length} words; his versions run about ${median} (principle 2, unless it is a big ask: 3)`, must: false });
  }
  const must = flags.filter((f) => f.must).length;
  const points = Math.max(0, 100 - must * 15 - (flags.length - must) * 5);
  console.log(`Voice score ${points}/100 (${sentences.length} sentences, ${must} must-fix, ${flags.length - must} to consider)`);
  for (const f of flags) console.log(`${f.must ? 'FIX ' : 'LOOK'}  ${f.why}\n      "${f.s.slice(0, 140)}"`);
  process.exit(must ? 1 : 0);
}

if (cmd === 'stats') stats();
else if (cmd === 'examples') examples(argv[1] || '', Number(opt('--k', 5)));
else if (cmd === 'score') score(opt('--text') ?? readFileSync(path.resolve(argv[1]), 'utf8'));
else { console.error('Usage: voice-model.mjs stats | examples "<text>" --channel <channel> [--k 5] | score <file> [--channel <channel>] | score --text "<text>"'); process.exit(1); }
