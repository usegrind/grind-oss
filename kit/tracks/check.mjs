#!/usr/bin/env node
// Checks every track folder in kit/tracks/: track.json has the required keys and a known status, every area it names
// exists in kit/onboarding/areas.json, and a track that is not a stub has its documents, run prompt, rubric, sources
// and questions files.
//
//   node kit/tracks/check.mjs          read only; prints each problem, exits 1 if any, 0 when clean

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const areas = JSON.parse(readFileSync(path.join(here, '..', 'onboarding', 'areas.json'), 'utf8')).areas;
const REQUIRED = ['id', 'name', 'status', 'opportunity_word', 'money_unit', 'time_model', 'outcome_states', 'adds_areas', 'blocking_areas'];
const STATUSES = ['ready', 'first-version', 'stub'];
const FULL = ['questions.json', 'rubric.json', 'sources.json', 'documents.md', 'run-prompt.md'];
const problems = [];
const tracks = readdirSync(here).filter((d) => statSync(path.join(here, d)).isDirectory()).sort();
for (const d of tracks) {
  const f = path.join(here, d, 'track.json');
  if (!existsSync(f)) { problems.push(`${d}: no track.json`); continue; }
  let t;
  try { t = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { problems.push(`${d}: track.json does not parse (${e.message})`); continue; }
  for (const k of REQUIRED) if (t[k] === undefined) problems.push(`${d}: track.json has no "${k}"`);
  if (t.id !== d) problems.push(`${d}: id "${t.id}" does not match its folder`);
  if (!STATUSES.includes(t.status)) problems.push(`${d}: status "${t.status}" is not one of ${STATUSES.join(', ')}`);
  for (const id of [...(t.adds_areas || []), ...(t.blocking_areas || [])]) if (!areas[id]) problems.push(`${d}: names area ${id}, which is not in areas.json`);
  if (!existsSync(path.join(here, d, 'questions.json'))) problems.push(`${d}: no questions.json`);
  if (t.status !== 'stub') for (const x of FULL) if (!existsSync(path.join(here, d, x))) problems.push(`${d}: ${t.status} but has no ${x}`);
  if (t.script && !existsSync(path.join(here, d, t.script))) problems.push(`${d}: names script ${t.script}, which is missing`);
}
for (const p of problems) console.log(`TRACKS  ${p}`);
console.log(problems.length ? `${problems.length} problem(s).` : `Tracks clean: ${tracks.join(', ')}.`);
process.exit(problems.length ? 1 : 0);
