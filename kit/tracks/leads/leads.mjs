#!/usr/bin/env node
// Leads, clients group, first version: a lead list for a freelancer, scored, with the send gate and the one-contact rule.
//
//   node kit/tracks/leads/leads.mjs --workspace <dir> --add --org "<Org>" --segment <segment>
//        --signal <raised_money|hiring_for_skill|launch|broken_or_outdated|other> [--link <url>] [--signal-date YYYY-MM-DD]
//        [--budget yes|no|unknown] [--fit yes|no|unknown] [--note "<text>"]
//   node kit/tracks/leads/leads.mjs --workspace <dir> --list            best first
//   node kit/tracks/leads/leads.mjs --workspace <dir> --set <id> --status <state> [--ack-first]
//   node kit/tracks/leads/leads.mjs --workspace <dir> --due             follow-ups and stale leads
//
// Data: <workspace>/outreach/leads.csv (the person's own). Segments the person serves come from profile/config.json
// leads.segments (filled from G4); an empty list scores every segment as unknown (half). Moving a lead to
// "contacted" runs the send gate first and refuses a second cold contact unless --ack-first says the new message
// acknowledges the first. Writes only leads.csv. Exit codes: 0 done, 1 refused, 2 bad arguments.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const has = (n) => args.includes(n);
const fail = (m, c = 2) => { console.error(m); process.exit(c); };
const ws = path.resolve(opt('--workspace') || process.cwd());
const today = opt('--today') || new Date().toLocaleDateString('en-CA');
const track = JSON.parse(readFileSync(path.join(here, 'track.json'), 'utf8'));
const rubric = JSON.parse(readFileSync(path.join(here, 'rubric.json'), 'utf8'));
const FILE = path.join(ws, 'outreach', 'leads.csv');
const COLS = ['id', 'org', 'segment', 'signal', 'signal_date', 'link', 'budget', 'fit', 'score', 'status', 'date_added', 'contacts', 'last_contact', 'note'];

const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function parse(text) {
  const rows = []; let row = []; let cell = ''; let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') inQ = false; else cell += c; continue; }
    if (c === '"') inQ = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const load = () => (existsSync(FILE) ? parse(readFileSync(FILE, 'utf8')) : []);
const save = (rows) => { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, [COLS.join(','), ...rows.map((r) => COLS.map((c) => q(r[c])).join(','))].join('\n') + '\n'); };
let cfg = {};
try { cfg = JSON.parse(readFileSync(path.join(ws, 'profile', 'config.json'), 'utf8')); } catch { /* no settings yet */ }
const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

function score(l) {
  const P = rubric.parts;
  const segs = (cfg.leads?.segments || []).map((s) => s.toLowerCase());
  const seg = segs.length ? (segs.includes(String(l.segment).toLowerCase()) ? 1 : 0) : 0.5;
  const fresh = l.signal_date ? days(l.signal_date, today) <= track.time_model.days : true;
  const sig = fresh ? (rubric.signal_strength[l.signal] ?? rubric.signal_strength.other) : 0;
  const yn = (v) => (v === 'yes' ? 1 : v === 'no' ? 0 : 0.5);
  return Math.round(P.segment.weight * seg + P.signal.weight * sig + P.budget.weight * yn(l.budget) + P.fit.weight * yn(l.fit));
}

if (has('--add')) {
  const org = opt('--org');
  if (!org) fail('--add needs --org "<Org>".');
  const rows = load();
  if (rows.some((r) => r.org.toLowerCase() === org.toLowerCase())) fail(`${org} is already a lead (${rows.find((r) => r.org.toLowerCase() === org.toLowerCase()).id}); not added twice.`, 1);
  const hist = path.join(ws, 'outreach', 'history.md');
  if (existsSync(hist) && new RegExp(`${org.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*never contact`, 'i').test(readFileSync(hist, 'utf8'))) fail(`${org} is marked never contact in outreach/history.md.`, 1);
  const l = { id: `L-${String(rows.length + 1).padStart(3, '0')}`, org, segment: opt('--segment') || '', signal: opt('--signal') || 'other', signal_date: opt('--signal-date') || today, link: opt('--link') || '', budget: opt('--budget') || 'unknown', fit: opt('--fit') || 'unknown', status: 'researched', date_added: today, contacts: '0', last_contact: '', note: opt('--note') || '' };
  if (!(l.signal in rubric.signal_strength)) fail(`--signal must be one of ${Object.keys(rubric.signal_strength).join(', ')}.`);
  l.score = String(score(l));
  rows.push(l); save(rows);
  console.log(`${l.id} ${org}: score ${l.score}, status researched.`);
  process.exit(0);
}

if (has('--list')) {
  const rows = load().map((r) => ({ ...r, score: String(score(r)) })).sort((a, b) => Number(b.score) - Number(a.score));
  if (!rows.length) { console.log('No leads yet.'); process.exit(0); }
  for (const r of rows) console.log(`${r.id}  ${r.score.padStart(3)}  ${r.status.padEnd(10)} ${r.org} (${r.segment || 'segment ?'}; ${r.signal} ${r.signal_date})${r.link ? ` ${r.link}` : ''}`);
  process.exit(0);
}

if (opt('--set')) {
  const id = opt('--set');
  const status = opt('--status');
  if (!track.outcome_states.includes(status)) fail(`--status must be one of ${track.outcome_states.join(', ')}.`);
  const rows = load();
  const l = rows.find((r) => r.id === id);
  if (!l) fail(`No lead ${id}.`);
  if (status === 'contacted') {
    if (Number(l.contacts) >= 1 && !has('--ack-first')) fail(`${id} was already contacted on ${l.last_contact}. A second cold message must acknowledge the first: draft it that way, then pass --ack-first.`, 1);
    const g = spawnSync(process.execPath, [path.join(here, '..', '..', 'gate', 'gate.mjs'), '--workspace', ws, '--action', 'send', '--today', today], { encoding: 'utf8' });
    if (g.status !== 0) fail(`The send gate is closed, so ${id} cannot be contacted yet:\n${g.stdout.trim()}`, 1);
    l.contacts = String(Number(l.contacts || 0) + 1);
    l.last_contact = today;
  }
  l.status = status;
  save(rows);
  console.log(`${id} ${l.org}: ${status}.`);
  process.exit(0);
}

if (has('--due')) {
  const rows = load();
  const due = rows.filter((r) => r.status === 'contacted' && r.last_contact && days(r.last_contact, today) >= 7 && Number(r.contacts) < 2);
  const stale = rows.filter((r) => r.status === 'researched' && days(r.signal_date || r.date_added, today) > track.time_model.days);
  console.log(due.length ? `Follow-up due (one, in the same thread): ${due.map((r) => `${r.id} ${r.org}`).join('; ')}` : 'No follow-ups due.');
  if (stale.length) console.log(`Signal older than ${track.time_model.days} days: ${stale.map((r) => `${r.id} ${r.org}`).join('; ')}`);
  process.exit(0);
}

fail('Use --add, --list, --set <id> --status <state>, or --due (see the top of this file).');
