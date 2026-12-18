#!/usr/bin/env node
// Log an answer from a company on its outcomes row, the moment it lands.
//
//   node intake.mjs <id> --rejected <ISO time> [--from <sender>] [--template | --personal]
//                   [--route none|email|portal] [--reason "<their words>"] [--applied <ISO time>] [--dry-run]
//   (also --interview, --assessment or --offer <ISO time> in place of --rejected)
//
// Run from the workspace. Updates only that row of profile/outcomes.csv (CRLF and every other byte kept):
// outcome, outcome_date, replied_at and hours_to_reply (first answer only), reply_kind, reply_route,
// reason_given, and a dated line in notes. For a rejection it also starts the post-mortem from
// templates/rejection-analysis.md, unless one exists, and fills post_mortem.
// It never sends anything and never changes a rule. Steps it cannot do: references/learning.md, "Rejection intake".

import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { parseCsv, parseRecords, updateRow, parseTime, hoursBetween, isoMinute } from './outcomes-csv.mjs';

const FILE = 'profile/outcomes.csv';
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const die = (m) => { console.error(m); process.exit(1); };

const id = args[0];
if (!id || id.startsWith('--')) die('Usage: intake.mjs <id> --rejected <ISO time> [--from <sender>] [--template|--personal] [--route none|email|portal] [--reason "..."] [--applied <ISO>] [--dry-run]');
const KINDS = ['rejected', 'interview', 'assessment', 'offer'];
const kinds = KINDS.filter((k) => opt(k) !== undefined);
if (kinds.length !== 1) die(`Give exactly one of ${KINDS.map((k) => `--${k} <time>`).join(', ')}.`);
const outcome = kinds[0];
const at = parseTime(opt(outcome));
if (!at || !/T\d{2}:\d{2}/.test(opt(outcome))) die(`--${outcome} needs a full time, e.g. 2026-10-29T16:04Z (from the email's Date header, UTC).`);
if (flag('template') && flag('personal')) die('Pick one of --template or --personal.');
const route = opt('route');
if (route && !['none', 'email', 'portal'].includes(route)) die('--route is none, email or portal.');

if (!existsSync(FILE)) die(`No ${FILE} here: run from the workspace.`);
const text = readFileSync(FILE, 'utf8');
const row = parseCsv(text).find((r) => r.id === id);
if (!row) die(`No row with id ${id} in ${FILE}. Add the application first (references/learning.md).`);

const changes = { outcome, outcome_date: at.toISOString().slice(0, 10) };
const applied = opt('applied') ? parseTime(opt('applied')) : parseTime(row.applied_at);
if (opt('applied')) { if (!applied) die('--applied is not a time.'); changes.applied_at = isoMinute(applied); }

// replied_at is the first answer beyond a receipt; a later answer moves the outcome, not this.
let hours = null;
if (!row.replied_at) {
  changes.replied_at = isoMinute(at);
  if (applied && /T/.test(opt('applied') || row.applied_at || '')) { hours = hoursBetween(applied, at); changes.hours_to_reply = String(hours); }
}
const from = opt('from');
if (flag('template')) changes.reply_kind = 'template';
if (flag('personal')) changes.reply_kind = 'personal';
changes.reply_route = route || (from ? (/no-?reply|do-?not-?reply|donotreply/i.test(from) ? 'none' : 'email') : row.reply_route);
if (opt('reason')) changes.reason_given = opt('reason');

// The post-mortem, for a rejection.
let started = '';
if (outcome === 'rejected') {
  const path = row.post_mortem || join('applications', id, 'rejection-analysis.md');
  if (!existsSync(path)) {
    const tpl = existsSync('templates/rejection-analysis.md') ? readFileSync('templates/rejection-analysis.md', 'utf8') : '';
    if (!tpl) console.warn('No templates/rejection-analysis.md: post-mortem not started.');
    else {
      const kind = changes.reply_kind || row.reply_kind || 'template or personal?';
      started = tpl
        .replace('[Company]', row.company).replace('[Role]', row.role)
        .replace('[date]', new Date().toISOString().slice(0, 10))
        .replace('| | Applied (channel) |', `| ${row.applied_at || changes.applied_at || row.date_sent} | Applied (${[row.channel, row.platform].filter(Boolean).join(', ') || 'channel?'}) |`)
        .replace('| | Rejection: sender, template or personal, hours since applying |',
          `| ${isoMinute(at)} | Rejection${from ? ` from ${from}` : ''}, ${kind}, ${hours != null ? `${hours} h` : 'hours not known'} since applying |`);
      if (!flag('dry-run')) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, started); }
    }
  }
  changes.post_mortem = path;
}

const note = `${changes.outcome_date}: ${outcome}${from ? ` (${from})` : ''}${changes.reply_kind ? `, ${changes.reply_kind}` : ''}${hours != null ? `, ${hours} h after applying` : ''}. Logged by intake.`;
changes.notes = row.notes ? `${row.notes} ${note}` : note;

const next = updateRow(text, id, changes);
// Sanity: same number of rows, CRLF kept, nothing else moved.
if (parseRecords(next).length !== parseRecords(text).length) die('Row count would change: nothing written.');
if ((text.match(/\r\n/g) || []).length !== (next.match(/\r\n/g) || []).length) die('Line endings would change: nothing written.');

for (const [k, v] of Object.entries(changes)) if (v !== row[k]) console.log(`${k}: ${row[k] || '(blank)'} -> ${v}`);
if (flag('dry-run')) { console.log('Dry run: nothing written.'); process.exit(0); }
writeFileSync(`${FILE}.tmp`, next); renameSync(`${FILE}.tmp`, FILE);
console.log(`Updated ${id} in ${FILE}.${started ? ` Post-mortem started: ${changes.post_mortem}` : ''}`);
if (!changes.reply_kind && !row.reply_kind) console.log('Still to do: reply_kind (--template or --personal).');
if (hours == null && !row.hours_to_reply) console.log('hours_to_reply not computed: applied_at has no time. Pass --applied <time> (the receipt email time) if known.');
console.log('Next: update tracker.csv and notes.md, then finish the post-mortem (references/learning.md, "Rejection intake").');
