import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let n = 0; const ok = (c, x) => { if (!c) { console.log('FAIL', x); process.exit(1); } n++; };
const tmp = mkdtempSync(path.join(tmpdir(), 'iv-test-'));
const ws = path.join(tmp, 'ws'), dir = path.join(tmp, 'board'), inbox = path.join(tmp, 'inbox');
for (const d of [dir, inbox, path.join(ws, 'profile')]) mkdirSync(d, { recursive: true });
const step = (id, company, extra = {}) => {
  mkdirSync(path.join(ws, 'applications', id), { recursive: true });
  writeFileSync(path.join(ws, 'applications', id, 'interview.json'), JSON.stringify({ id, company, role: 'Senior Product Designer', stage: 'Questionnaires', kind: 'assessment', applied: '2026-11-23T11:11:00Z', taken: '2026-11-25T02:20:36Z', ...extra }));
};
step('northwind-spd', 'Northwind');
step('contoso-spd', 'Contoso (Contoso Labs)');
step('fabrikam-spd', 'Fabrikam');
step('relecloud-spd', 'Relecloud');      // ran out of time
step('tailspin-spd', 'Tailspin', { outcome: 'Passed to the panel' });
step('adatum-spd', 'Adatum');
step('litware-a', 'Litware');
step('proseware-spd', 'Proseware');      // logged by auto-intake ("rejection:"), with an escaped quote
step('wingtip-spd', 'Wingtip');          // two Wingtip rejections the same day: cannot tell which is this one
step('lucerne-spd', 'Lucerne');          // a long sentence
step('quillon-acc', 'Quillon');                // two Quillon roles rejected the same day; only one mail line has the plain form
step('fxbury-a', 'Fxbury');                // two Fxbury roles rejected a day apart, one mail logged
step('fourth-spd', 'Fourth');            // the qualified form: rejection (position filled)
writeFileSync(path.join(ws, 'profile', 'outcomes.csv'), '﻿' + [
  'id,company,role,applied_at,outcome,outcome_date,replied_at,notes',
  'northwind-spd,Northwind,Senior Product Designer,2026-11-23T12:11+01:00,rejected,2026-11-26,,"logged, with a comma"',
  'contoso-spd,Contoso,Senior Product Designer,2026-11-23T12:11+01:00,withdrawn,2026-11-27,,',
  'relecloud-spd,Relecloud,Senior Product Designer,2026-11-23T12:11+01:00,closed,2026-11-28,,',
  'fabrikam-spd,Fabrikam,Senior Product Designer,2026-11-23T12:11+01:00,assessment,2026-11-24,,',
  'tailspin-spd,Tailspin,Senior Product Designer,2026-11-23T12:11+01:00,rejected,2026-11-28,,',
  'adatum-spd,Adatum,Senior Product Designer,2026-11-23T12:11+01:00,rejected,,2026-11-29T10:00Z,',
  'litware-a,Litware,Senior Product Designer,2026-10-20T12:11+01:00,rejected,2026-11-02,,',
  'litware-b,Litware,Staff Product Designer,2026-11-20T12:11+01:00,rejected,2026-11-26,,',
  'proseware-spd,Proseware,Senior Product Designer,2026-11-20T12:11+01:00,rejected,2026-11-25,,',
  'wingtip-spd,Wingtip,Senior Product Designer,2026-11-20T12:11+01:00,rejected,2026-11-25,,',
  'lucerne-spd,Lucerne,Senior Product Designer,2026-11-20T12:11+01:00,rejected,2026-11-25,,',
  'quillon-acc,Quillon,Product Designer Accounting,2026-11-20T12:11+01:00,rejected,2026-11-25,,',
  'quillon-pay,Quillon,Product Designer Payments,2026-11-20T12:11+01:00,rejected,2026-11-25,,',
  'fxbury-a,Fxbury,Senior Product Designer,2026-11-20T12:11+01:00,rejected,2026-11-24,,',
  'fxbury-b,Fxbury,Lead Product Designer,2026-11-20T12:11+01:00,rejected,2026-11-25,,',
  'fourth-spd,Fourth,Senior Product Designer,2026-11-20T12:11+01:00,rejected,2026-11-25,,',
].join('\r\n') + '\r\n');
const block = (co, date, kind, said) => `## OTHER: Update\n\n- From: x\n- Date: ${date} 16:25 UTC\n- Company in tracker: ${co}\n- Read by Claude: ${kind}: "${said}" (logged by a run)\n`;
const long = 'We were impressed by the range of work you shared and the care you put into it, but after a lot of discussion we have decided to move forward with other candidates whose experience matches this role more closely.';
writeFileSync(path.join(inbox, '2026-11-20.md'), block('Northwind', '2026-11-20', 'rejected', 'An older role, not this one.'));
writeFileSync(path.join(inbox, '2026-11-26.md'), [block('Northwind', '2026-11-26', 'held: rejected', 'We have decided not to move forward.'), '## OTHER: Else\n\n- Date: 2026-11-26 10:00 UTC\n- Company in tracker: Fabrikam\n- Read by Claude: status update: "Still reviewing."\n', block('Litware', '2026-11-26', 'rejected', 'Not for the Staff role.')].join('\n'));
writeFileSync(path.join(inbox, '2026-11-25.md'), [block('Proseware', '2026-11-25', 'rejection', 'We loved your \\"case study\\" but chose someone else.'), block('Wingtip', '2026-11-25', 'rejection', 'First one.'), block('Wingtip', '2026-11-25', 'rejected', 'Second one.'), block('Lucerne', '2026-11-25', 'rejection', long), block('Quillon', '2026-11-25', 'rejection (position filled)', 'We have filled the position.'), block('Quillon', '2026-11-25', 'rejection', 'Payments went to someone else.'), block('Fxbury', '2026-11-25', 'rejected', 'Not the lead role.'), block('Fourth', '2026-11-25', 'rejection (position filled)', 'The role is filled.')].join('\n'));
mkdirSync(path.join(inbox, '2026-11-27.md'));   // an unreadable "day": skipped, the rest still read

const script = fileURLToPath(new URL('./interviews.mjs', import.meta.url));
execFileSync(process.execPath, [script, '--workspace', ws, '--dir', dir, '--inbox', inbox, '--write'], { stdio: 'pipe' });
const by = Object.fromEntries(JSON.parse(readFileSync(path.join(dir, 'interviews.json'), 'utf8')).interviews.map((i) => [i.id, i.outcome]));
ok(by['northwind-spd'] === 'Rejected on 26 Nov 2026: "We have decided not to move forward."', 'a rejected step gets its date and the sentence of the email on that day, also when a run had held it ("held: rejected:")');
ok(by['contoso-spd'] === 'Withdrawn on 27 Nov 2026', 'a withdrawn step is closed');
ok(by['relecloud-spd'] === 'Closed on 28 Nov 2026', 'a step of an application that ran out of time is closed');
ok(by['fabrikam-spd'] === '', 'a step still open stays open, whatever the inbox says');
ok(by['tailspin-spd'] === 'Passed to the panel', 'an outcome written in interview.json wins');
ok(by['adatum-spd'] === 'Rejected', 'no outcome date: closed without a date (the first reply may be the invitation)');
ok(by['litware-a'] === 'Rejected on 2 Nov 2026', "another role's rejection at the same company is never shown");
ok(by['proseware-spd'] === 'Rejected on 25 Nov 2026: "We loved your "case study" but chose someone else."', 'auto-intake\'s "rejection:" lines count, escaped quotes kept whole');
ok(by['wingtip-spd'] === 'Rejected on 25 Nov 2026', 'two rejections from one company that day: the date alone');
ok(by['quillon-acc'] === 'Rejected on 25 Nov 2026', 'two roles at one company closed the same day: neither gets a sentence');
ok(by['fxbury-a'] === 'Rejected on 24 Nov 2026', "a role closed a day before another at the same company never shows the other's mail");
ok(by['fourth-spd'] === 'Rejected on 25 Nov 2026: "The role is filled."', 'the qualified form "rejection (position filled):" counts');
ok(by['lucerne-spd'].startsWith('Rejected on 25 Nov 2026: "We were impressed') && by['lucerne-spd'].endsWith('..."') && by['lucerne-spd'].length <= 220, 'a long sentence is cut at a word and its quote closed');

rmSync(path.join(ws, 'profile', 'outcomes.csv'));
execFileSync(process.execPath, [script, '--workspace', ws, '--dir', dir, '--inbox', path.join(tmp, 'none'), '--write'], { stdio: 'pipe' });
const bare = Object.fromEntries(JSON.parse(readFileSync(path.join(dir, 'interviews.json'), 'utf8')).interviews.map((i) => [i.id, i.outcome]));
ok(bare['northwind-spd'] === '' && bare['tailspin-spd'] === 'Passed to the panel', 'no outcome log and no inbox: nothing closed, nothing fails');

rmSync(tmp, { recursive: true, force: true });
console.log(`interviews: ${n} checks pass`);
