#!/usr/bin/env node
// The must-answer gate: may this action run for this person, given what they have answered?
//
//   node kit/gate/gate.mjs --action <search|rank|draft|submit|send|auto-submit> [--workspace <dir>]
//        [--json] [--write-questions] [--today YYYY-MM-DD]
//
// Reads tiers and statuses through the workspace's own scripts/coverage.mjs --json --weighted (the same summary `npm run
// coverage` prints, plus weighted_pct: complete 1, partial 0.5, unknown 0), and the rules in kit/gate/gate.json. It fails closed: a missing coverage script or file, or a
// coverage file with shape problems, blocks every action.
// --write-questions puts the missing questions at the top of applications/_search/<today>-questions.md (one block,
// replaced each time, so it never piles up). Nothing else is written.
// Exit codes: 0 allowed, 3 blocked, 2 the gate could not check (treat as blocked).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const ws = path.resolve(opt('--workspace') || process.cwd());
const action = opt('--action');
const today = opt('--today') || new Date().toLocaleDateString('en-CA');
const asJson = args.includes('--json');
const rules = JSON.parse(readFileSync(path.join(here, 'gate.json'), 'utf8'));

function finish(result, code) {
  if (args.includes('--write-questions') && !result.allowed) writeQuestions(result);
  if (asJson) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Gate for "${result.action}" (${result.says || 'unknown action'}): ${result.allowed ? 'ALLOWED' : 'BLOCKED'}.`);
    for (const r of result.reasons) console.log(`  - ${r}`);
    if (result.questions.length) {
      console.log('Answer these first (nothing is guessed):');
      for (const q of result.questions) console.log(`  ${q.id.padEnd(3)} ${q.title}\n      ${q.question}`);
    }
  }
  process.exit(code);
}
const cannot = (why) => finish({ action: action || null, allowed: false, checked: false, reasons: [why], questions: [] }, 2);

if (!action || !rules.actions[action]) cannot(`--action must be one of: ${Object.keys(rules.actions).join(', ')}.`);
const want = rules.actions[action];
const script = path.join(ws, 'scripts', 'coverage.mjs');
if (!existsSync(script)) cannot(`No scripts/coverage.mjs in ${ws}: the gate cannot read coverage, so nothing runs.`);
if (!existsSync(path.join(ws, 'profile', 'coverage.json'))) cannot('No profile/coverage.json yet: run onboarding first (node kit/onboarding/onboard.mjs --init).');
const run = spawnSync(process.execPath, [script, '--json', '--weighted', '--today', today], { cwd: ws, encoding: 'utf8' });
if (run.status !== 0) cannot(`scripts/coverage.mjs failed: ${(run.stderr || run.stdout).trim().split('\n')[0]}`);
let cov;
try { cov = JSON.parse(run.stdout); } catch { cannot('scripts/coverage.mjs did not return JSON.'); }
if (cov.problems?.length) cannot(`profile/coverage.json has shape problems: ${cov.problems.join('; ')}`);

const gapById = new Map((cov.gaps || []).map((g) => [g.id, g]));
const covDoc = JSON.parse(readFileSync(path.join(ws, 'profile', 'coverage.json'), 'utf8'));
const areaInfo = (id) => {
  const g = gapById.get(id);
  const a = covDoc.areas?.[id] || {};
  return { id, title: g?.title || a.title || id, tier: a.tier, status: g?.status || a.status, question: g?.question || a.question || '' };
};
let config = {};
try { config = JSON.parse(readFileSync(path.join(ws, 'profile', 'config.json'), 'utf8')); } catch { /* missing config: standing permission is simply not given */ }
const getKey = (obj, keys) => keys.split('.').reduce((v, k) => (v && typeof v === 'object' ? v[k] : undefined), obj);

const reasons = [];
const missing = new Set();
for (const need of want.needs) {
  if (need === 'tier1' || need === 'tier2') {
    const t = need === 'tier1' ? 1 : 2;
    const g = cov.gates?.[t];
    if (!g) { reasons.push(`coverage did not report gate ${t}.`); continue; }
    if (!g.met) { reasons.push(`Tier ${t} is not answered (${t === 1 ? 'nothing runs' : 'nothing is submitted or sent'} without it): ${g.failing.join(', ')}.`); g.failing.forEach((id) => missing.add(id)); }
  } else if (need === 'coverage_bar') {
    const bar = rules.coverage_bar;
    const got = cov.answered?.[bar.metric];
    if (!(got >= bar.min)) reasons.push(`Coverage is ${got ?? '?'}% answered (${bar.counting}); ${bar.says} (${bar.min}%) is needed.`);
  } else if (need === 'safety_critical') {
    const notDone = rules.safety_critical.areas.filter((id) => gapById.has(id));
    if (notDone.length) { reasons.push(`Safety-critical areas not complete: ${notDone.map((id) => `${id} (${gapById.get(id).status})`).join(', ')}.`); notDone.forEach((id) => missing.add(id)); }
  } else if (need === 'standing_permission') {
    const sp = rules.standing_permission;
    if (getKey(config, sp.config) !== sp.equals) reasons.push(`No standing permission: ${sp.config} in profile/config.json is not ${sp.equals}. Each submit is approved by the person.`);
  }
}
const questions = [...missing].map(areaInfo).sort((a, b) => (a.tier ?? 9) - (b.tier ?? 9) || a.id.localeCompare(b.id, 'en', { numeric: true }));
const allowed = reasons.length === 0;
if (allowed) reasons.push(`Everything ${action} needs is answered (${want.needs.join(', ')}).`);
finish({ action, says: want.says, allowed, checked: true, today, complete_pct: cov.answered?.complete_pct, weighted_pct: cov.answered?.weighted_pct, reasons, questions }, allowed ? 0 : 3);

function writeQuestions(result) {
  const dir = path.join(ws, 'applications', '_search');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${today}-questions.md`);
  const old = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const rest = old.replace(/<!-- gate:start -->[\s\S]*?<!-- gate:end -->\n*/, '');
  const lines = [
    '<!-- gate:start -->',
    `## Must answer first: the gate stopped "${result.action}"`,
    '',
    'Nothing is guessed. When these are answered, the held items go back to work.',
    '',
    ...result.reasons.map((r) => `- ${r}`),
    '',
    ...result.questions.map((q) => `- **${q.id}** ${q.title}: ${q.question}`),
    '<!-- gate:end -->',
    '',
  ];
  writeFileSync(file, lines.join('\n') + (rest.trim() ? `\n${rest}` : ''));
}
