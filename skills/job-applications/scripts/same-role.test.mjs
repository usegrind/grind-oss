// node --test scripts/same-role.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, postingKey, knownRoles } from './same-role.mjs';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ashby = 'https://jobs.ashbyhq.com/acmelabs/00000000-0000-4000-8000-000000000001';
test('one posting under two company spellings is the same job (Kubeling, 6 Nov 2026)', () => {
  assert.equal(compare({ company: 'Kubeling Labs', title: 'Senior Product Designer', url: ashby }, { company: 'Kubeling', title: 'Senior Product Designer', url: `${ashby}/application?utm_source=x` }).same, true);
});
test('job IDs match across addresses', () => {
  assert.equal(postingKey('https://boards.greenhouse.io/acme/jobs/1234567'), postingKey('https://acme.com/careers?gh_jid=1234567'));
  assert.equal(postingKey('https://www.linkedin.com/jobs/view/senior-designer-at-acme-4000000001/'), 'li:4000000001');
});
test('different postings at one company are not merged by the link check', () => {
  const r = compare({ company: 'Acme', title: 'Senior Product Designer', url: 'https://jobs.lever.co/acme/11111111-1111-1111-1111-111111111111' },
    { company: 'Acme', title: 'Staff Product Designer', url: 'https://jobs.lever.co/acme/22222222-2222-2222-2222-222222222222' });
  assert.equal(r.same, false);
});
test('no links: the old name and title rules still apply', () => {
  assert.equal(compare({ company: 'Acme Inc', title: 'Sr. Product Designer' }, { company: 'Acme', title: 'Senior Product Designer' }).same, true);
});

test('one name is the other plus a word: asks for a check, never says same on names alone (14 Nov 2026)', () => {
  const r = compare({ company: 'Northwind', title: 'Senior Product Designer (Mobile)' }, { company: 'Northwind Systems', title: 'Senior Product Designer (Mobile)' });
  assert.equal(r.same, false); assert.equal(r.maybe, true);
  const text = 'We build trading platforms for brokers and their traders across web desktop and mobile and you will own the mobile app design end to end with product and engineering';
  assert.equal(compare({ company: 'Northwind', title: 'Senior Product Designer (Mobile)', text }, { company: 'Northwind Systems', title: 'Senior Product Designer (Mobile)', text }).same, true);
  assert.equal(compare({ company: 'Harbor', title: 'Senior Product Designer' }, { company: 'Harbor Trading', title: 'Staff Brand Designer' }).same, false);
  assert.equal(compare({ company: 'Harbor', title: 'Senior Product Designer' }, { company: 'Harbor Trading', title: 'Staff Brand Designer' }).maybe, undefined);
});
test('a role is not a duplicate of its own prepared folder; an applied one still is', () => {
  const ws = mkdtempSync(path.join(os.tmpdir(), 'same-'));
  mkdirSync(path.join(ws, 'applications', 'acme-senior-product-designer'), { recursive: true });
  mkdirSync(path.join(ws, 'profile'), { recursive: true });
  writeFileSync(path.join(ws, 'applications', 'acme-senior-product-designer', 'job-description.md'), '# Acme, Senior Product Designer\n\nDesign things.\n');
  writeFileSync(path.join(ws, 'tracker.csv'), 'Company,Role title,Status,Link to posting\nBolt,Senior Product Designer,Applied 2026-11-01,\n');
  writeFileSync(path.join(ws, 'profile', 'outcomes.csv'), 'id,company,role\n');
  assert.equal(knownRoles(ws).find((k) => k.folder === 'acme-senior-product-designer').prepared, true);
  const cli = fileURLToPath(new URL('./same-role.mjs', import.meta.url));
  const own = spawnSync('node', [cli, '--workspace', ws, '--company', 'Acme', '--title', 'Senior Product Designer'], { encoding: 'utf8' });
  assert.equal(own.status, 0); assert.match(own.stdout, /PREPARED/); assert.match(own.stdout, /New:/);
  const dup = spawnSync('node', [cli, '--workspace', ws, '--company', 'Bolt', '--title', 'Sr Product Designer'], { encoding: 'utf8' });
  assert.equal(dup.status, 1); assert.match(dup.stdout, /SAME JOB/);
  writeFileSync(path.join(ws, 'profile', 'outcomes.csv'), 'id,company,role\nacme-senior-product-designer,Acme,Senior Product Designer\n');
  const sent = spawnSync('node', [cli, '--workspace', ws, '--company', 'Acme', '--title', 'Senior Product Designer'], { encoding: 'utf8' });
  assert.equal(sent.status, 1); assert.match(sent.stdout, /SAME JOB/);
});
