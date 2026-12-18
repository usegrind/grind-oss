// node scripts/prepare-ahead.test.mjs : the rubric by rule, the mix group and the posting text.
import assert from 'node:assert/strict';
import { mixOf, scoreRole, textOf } from './prepare-ahead.mjs';

let n = 0; const ok = (c, what) => { assert.ok(c, what); n++; };
const role = (title, location = 'Remote') => ({ company: 'Acme Labs', title, location });
const long = (s) => `${s}\n${'We build careful software for teams. '.repeat(20)}`;

const a = scoreRole(role('Senior Product Designer'), long('Fully remote, work from anywhere in the world. You will design AI agents and prototypes for fintech payments teams.'));
ok(a.signals.anywhere && a.score10 >= 6 && a.score === a.score10 * 10, 'a remote-from-anywhere design role with fit signals scores high');
ok(mixOf(a.signals) === 'anywhere', 'it falls in the anywhere share of the mix');

const b = scoreRole(role('Senior Product Designer', 'New York, NY'), long('This role is on-site in New York. Candidates must be authorized to work in the United States. We are unable to sponsor visas.'));
ok(b.signals.locked && b.signals.noSponsor && b.parts.some((p) => p.startsWith('-3')), 'a role locked to a place he cannot work from loses 3');
ok(mixOf(b.signals) === 'none', 'a posting that refuses sponsorship falls in the none share');

const c = scoreRole(role('Lead Designer'), long('Remote team. We ask for 12+ years of product design experience.'));
ok(c.signals.years === 12 && c.parts.some((p) => /10\+ years/.test(p)), '10+ years asked loses 2');

const d = scoreRole(role('Senior Product Designer', 'London'), long('Hybrid, three days in our London office. Our remote tooling team helps us.'));
ok(!d.signals.remote, 'a passing mention of "remote" does not count as a remote role');

const e = scoreRole(role('Account Executive'), long('Remote.'));
ok(!e.parts.some((p) => /roles list/.test(p)), 'a title off the roles list gets no roles-list points (and main() never prepares it)');

const t = textOf('<html><head><style>.x{}</style><script>alert(1)</script></head><body><h1>Role</h1><p>Design &amp; build.</p><nav>menu</nav></body></html>');
ok(t.includes('Design & build.') && !t.includes('alert') && !t.includes('menu'), 'posting text keeps the words, drops scripts, styles and navigation');

console.log(`${n} checks pass`);
