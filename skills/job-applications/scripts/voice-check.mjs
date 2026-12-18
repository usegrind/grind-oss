#!/usr/bin/env node
// Checks a draft for the tells that make writing read as machine-made or
// templated, plus the person's own banned phrases. Run it on every draft
// before the user sees it.
//
//   node voice-check.mjs <draft.md> [--profile <workspace>/profile] [--json]
//   cat draft.md | node voice-check.mjs - --profile ./profile
//
// Errors break a hard rule and exit 1. Warnings are judgement calls: read
// each one and fix it unless the person's voice file says they write that way.
// <profile>/banned.txt, if present, adds one pattern per line (# for comments,
// plain text is matched case-insensitively, /regex/ is used as written).

import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = { file: null, profile: null, json: false };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--profile') opt.profile = args[++i];
  else if (args[i] === '--json') opt.json = true;
  else if (!opt.file) opt.file = args[i];
}
if (!opt.file) {
  console.error('Usage: node voice-check.mjs <draft-file | -> [--profile <dir>] [--json]');
  process.exit(2);
}

const text = opt.file === '-' ? readFileSync(0, 'utf8') : readFileSync(opt.file, 'utf8');

// [pattern, message]. Patterns are case-insensitive unless noted.
const ERRORS = [
  [/—/g, 'Em dash. Use a full stop or a comma.'],
  // En dashes are fine in ranges ("Apr 2025 – Present", "2015 – 2019"); between words they are a dash.
  [/(?<=[A-Za-z,;])\s?–\s?(?=[A-Za-z])/g, 'En dash used as a dash. Use a full stop, a comma or "to".'],
  [/\b(it|this|that)(?:'s| is| was)n?'?t? (?:not|never) (?:just |only |about )?[^.,;\n]{1,60}[,;] (?:it|this|that)(?:'s| is| was)\b/gi, '"It\'s not X, it\'s Y" framing.'],
  [/\bnot (?:just|only|merely) [^.\n]{1,60}?,? but (?:also )?/gi, '"Not just X, but Y" framing.'],
  [/\bi hope (?:this|my) (?:email|message|note) finds you/gi, '"I hope this finds you well" opener.'],
  [/\b(?:i am|i'm) writing to (?:express|apply|inquire)/gi, '"I am writing to..." opener.'],
  [/\blook(?:ing)? forward to hearing (?:from|back)/gi, '"Looking forward to hearing from you" close.'],
  [/\b(?:delve|tapestry|testament to|in today's (?:fast-paced|digital|ever-changing)|ever-evolving landscape|navigate the complexit)/gi, 'Stock model phrase.'],
];

const WARNINGS = [
  [/\b(?:passionate about|thrilled to|excited to apply|dream (?:job|role|company))/gi, 'Gushing. Say what you did instead.'],
  [/\b(?:proven track record|results-driven|detail-oriented|team player|self-starter|go-getter|hard-working|fast learner|wear many hats)/gi, 'CV cliché. Replace with the proof.'],
  [/\b(?:leverag(?:e|ing)|synerg\w*|cutting-edge|game-?changer|seamless(?:ly)?|robust|unlock(?:ing)?|elevat(?:e|ing)|empower(?:ing)?|world-class|best-in-class|innovative solutions?|holistic)\b/gi, 'Buzzword.'],
  [/\b(?:i (?:truly|really|genuinely) believe|i believe i (?:would|could|can) be|(?:a |the )?perfect fit|great fit for|ideal candidate)/gi, 'Asserting fit instead of showing it.'],
  [/\b(?:i think|i feel|i guess|maybe i|i might be|hopefully)\b/gi, 'Hedge. State it or cut it.'],
  [/(?:\bwould|'d) be (?:so |very |truly )?(?:grateful|honou?red)\b|\b(?:humbly|any opportunity|just a chance)\b/gi, 'Underselling. Ask plainly.'],
  [/\b(?:big|huge|long-?time) fan|(?:i've|i have) (?:long )?admired|your (?:inspiring|amazing|incredible) (?:work|journey)/gi, 'Flattery. Connect their point to your work instead.'],
  [/^(?:furthermore|moreover|additionally|in conclusion|ultimately|that said|in summary)\b/gim, 'Essay connective. Start with the point.'],
  [/\b(?:genuinely|truly|deeply|incredibly|extremely)\b/gi, 'Intensifier. Usually cut it.'],
  [/^(?:have you ever|what if|imagine)\b[^\n]*\?/gim, 'Question hook. Open with the fact instead.'],
  [/\b(?:spearhead(?:ed|ing)?|orchestrat(?:ed|ing)|honed|fostered|cultivated|meticulous(?:ly)?)\b/gi, 'Resume-generator verb. Use a plain one (led, built, ran).'],
  [/!/g, 'Exclamation mark. Keep at most one, and only for real news.'],
  [/\s;\s|;/g, 'Semicolon. A full stop usually reads cleaner.'],
  [/\[[^\]\n]{2,60}\]/g, 'Unfilled placeholder in square brackets.'],
  [/\{\{[^}]+\}\}/g, 'Unfilled template variable.'],
];

function loadBanned(dir) {
  if (!dir) return [];
  const file = path.join(dir, 'banned.txt');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const re = /^\/(.+)\/([a-z]*)$/.exec(l);
      const pattern = re ? new RegExp(re[1], re[2].includes('g') ? re[2] : `${re[2]}g`) : new RegExp(l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      return [pattern, `On this person's banned list: "${l}".`];
    });
}

const lineOf = (index) => text.slice(0, index).split('\n').length;

function scan(rules, level) {
  const out = [];
  for (const [re, message] of rules) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      out.push({ level, line: lineOf(m.index), match: m[0].trim().slice(0, 60), message });
    }
  }
  return out;
}

// Prose only, for the shape stats: drop URLs, code and the links block.
const prose = text
  .replace(/```[\s\S]*?```/g, ' ')
  .split(/\r?\n/)
  .filter((l) => !/^\s*(?:https?:\/\/|www\.)/.test(l) && !/^[^.!?]{1,60}:\s*$/.test(l))
  .join('\n');
const sentences = prose.split(/(?<=[.!?])\s+|\n{2,}/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const lengths = sentences.map(words);
const total = lengths.reduce((a, b) => a + b, 0);
const paragraphs = prose.split(/\n{2,}/).map((p) => p.trim()).filter((p) => words(p) >= 3);

const stats = {
  words: total,
  sentences: sentences.length,
  averageSentence: sentences.length ? +(total / sentences.length).toFixed(1) : 0,
  longestSentence: lengths.length ? Math.max(...lengths) : 0,
  over25Words: lengths.filter((n) => n > 25).length,
  paragraphs: paragraphs.length,
};

const findings = [...scan(ERRORS, 'error'), ...loadBanned(opt.profile).length ? scan(loadBanned(opt.profile), 'error') : [], ...scan(WARNINGS, 'warning')];

for (const s of sentences) {
  if (words(s) > 30) findings.push({ level: 'warning', line: lineOf(text.indexOf(s.slice(0, 40))), match: s.slice(0, 60), message: `Long sentence (${words(s)} words). Split it.` });
}
// Every paragraph the same length reads as generated.
if (paragraphs.length >= 4) {
  const counts = paragraphs.map((p) => p.split(/(?<=[.!?])\s+/).length);
  if (new Set(counts).size === 1) findings.push({ level: 'warning', line: 1, match: '', message: `All ${paragraphs.length} paragraphs have ${counts[0]} sentence(s). Vary the rhythm.` });
}

findings.sort((a, b) => (a.level === b.level ? a.line - b.line : a.level === 'error' ? -1 : 1));
const errors = findings.filter((f) => f.level === 'error').length;

if (opt.json) {
  console.log(JSON.stringify({ stats, errors, warnings: findings.length - errors, findings }, null, 2));
} else {
  console.log(`${stats.words} words, ${stats.sentences} sentences, average ${stats.averageSentence}, longest ${stats.longestSentence}, ${stats.over25Words} over 25 words, ${stats.paragraphs} paragraphs.`);
  if (!findings.length) console.log('Clean.');
  for (const f of findings) console.log(`${f.level === 'error' ? 'ERROR  ' : 'warning'} line ${f.line}: ${f.message}${f.match ? `  [${f.match}]` : ''}`);
  console.log(errors ? `\n${errors} error(s). Fix them before showing the draft.` : '\nNo errors.');
}
process.exit(errors ? 1 : 0);
