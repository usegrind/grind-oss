import { readFileSync, writeFileSync, renameSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 ? argv[i + 1] : d; };
const WS = path.resolve(arg('workspace', '.'));
const DIR = path.resolve(arg('dir', path.join(WS, 'answer-board')));
const INBOX = path.resolve(arg('inbox', path.join(os.homedir(), 'Library/Application Support/Grind/inbox')));
const SQUAD = path.resolve(arg('squad', path.join(WS, 'outreach', 'leads.jsonl')));
const read = (p, d = '') => { try { return readFileSync(p, 'utf8'); } catch { return d; } };
const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const writeAtomic = (p, text) => { const t = `${p}.tmp-${process.pid}`; writeFileSync(t, text); renameSync(t, p); };

export const GROUPS = [
  ['investors', 'Investors and funding'], ['clients', 'Clients'], ['collaborations', 'Collaborations'], ['speaking', 'Speaking and events'],
  ['press', 'Press and features'], ['mentoring', 'Mentoring asks'], ['community', 'Community notes'], ['meetings', 'Meeting invites'], ['other', 'Other'],
];
// the inbox reader's track for a message, to a lead group; strongest first, so a lead with several kinds of mail
// takes the most consequential one (an investor thread that started as a meeting invite is an investor lead)
const TRACK_GROUP = { investor: 'investors', client: 'clients', collaboration: 'collaborations', speaking: 'speaking', press: 'press', mentoring: 'mentoring', meeting: 'meetings', community: 'community' };
const RANK = GROUPS.map(([k]) => k);
const NOT_LEADS = new Set(['grants']);   // grants and scholarships have their own spaces
const FREE = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|yandex|zoho|agentmail)\.[a-z.]+$/i;
const STAGES = ['new', 'replied', 'talks', 'won', 'passed'];

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const emailOf = (s) => (String(s).match(/<([^>]+@[^>]+)>/) || String(s).match(/([\w.+-]+@[\w-]+(\.[\w-]+)+)/) || [])[1]?.toLowerCase() || '';
const nameOf = (s) => String(s).replace(/<[^>]*>/, '').replace(/"/g, '').trim();
const keyOf = (email) => { const d = email.split('@')[1] || ''; return FREE.test(d) ? { id: slug(email), domain: '' } : { id: slug(d), domain: d }; };
// a readable organisation name: the casing it has in the mail ("OakHarbor" from oakharbor.example), else the domain's label
function orgName(domain, texts, fallback) {
  if (!domain) return fallback;
  const label = domain.split('.').slice(-2)[0];
  for (const t of texts) { const m = String(t || '').match(new RegExp(`\\b${label.replace(/[^a-z0-9]/gi, '')}\\b`, 'i')); if (m && /[A-Z]/.test(m[0])) return m[0]; }
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// ---- 1. mail: the inbox reader's opportunities log, one "## KIND: subject" block per message
function mail() {
  const dir = path.join(INBOX, 'opportunities'), out = [];
  for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}\.md$/.test(x)).sort() : []) {
    for (const block of read(path.join(dir, f)).split(/\n(?=## )/)) {
      const head = block.match(/^## ([^:\n]+):\s*(.*)$/m); if (!head) continue;
      const field = (k) => (block.match(new RegExp(`^- ${k}: (.*)$`, 'm')) || [])[1]?.trim() || '';
      const from = field('From'), email = emailOf(from); if (!email) continue;
      const lines = (k) => [...block.matchAll(new RegExp(`^- ${k}: (.*)$`, 'gm'))].map((m) => m[1].trim());
      out.push({ dir: 'in', at: Date.parse(field('Date')) || Date.parse(f.slice(0, 10)), email, name: nameOf(from), subject: head[2].trim(), kind: head[1].trim().toLowerCase(),
        track: field('Track').toLowerCase(), why: field('Why'), trust: field('Trust'), file: field('Full text'), folder: field('Folder'), excerpt: field('Excerpt'),
        scam: lines('Scam'), injection: lines('Injection'), source: 'mail' });
    }
  }
  return out;
}

function outreach() {
  const out = [];
  for (const m of read(path.join(WS, 'outreach/history.md')).matchAll(/^- (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) WAT: (.+)$/gm)) {
    const email = emailOf(m[3]); if (!email || (OWN_DOMAIN && OWN_DOMAIN.test(email))) continue;
    const who = (m[3].match(/(?:to|reply \d+ to|wrote to|emailed)\s+([^<(]+?)\s*</i) || [])[1] || '';
    out.push({ dir: 'out', at: Date.parse(`${m[1]}T${m[2]}:00+01:00`), email, name: who.trim(), note: m[3].slice(0, 220), source: 'outreach' });
  }
  return out;
}

// ---- 3. the Grok squad: "OPPORTUNITY: group | organisation | person | link | note" posts become leads, and
// "CONTACTED: name | handle or email | company | date" posts count as a message sent (so nobody writes twice).
// LEAD: posts are roles for the job runs, not leads. Remi's rows with no role are leads too.
function grok() {
  const leads = [], sent = [];
  for (const line of read(SQUAD).split('\n')) {
    let m; try { m = JSON.parse(line); } catch { continue; }
    const from = String(m.from || ''), text = String(m.content || '').trim(), at = Date.parse(m.received) || 0;
    if (!m.remote || OWN_SENDER.test(from)) continue;
    const parts = (p) => text.slice(p.length).split('|').map((s) => s.trim());
    if (/^OPPORTUNITY:/i.test(text)) { const [g, org, person, link, note] = parts('OPPORTUNITY:'); leads.push({ group: GROUPS.find(([k, l]) => new RegExp(`^${k.slice(0, 5)}|^${l.slice(0, 6)}`, 'i').test(g || ''))?.[0] || 'other', org, person, link, note, at, by: from }); }
    if (/^CONTACTED:/i.test(text)) { const [name, handle, company, date] = parts('CONTACTED:'); sent.push({ dir: 'out', at: Date.parse(date) || at, email: emailOf(handle), name, company, note: `${from}: contacted ${name} ${handle}`.trim(), source: 'grok' }); }
  }
  for (const f of ['activity.csv', 'tracking.csv']) {
    const rows = read(path.join(WS, 'agents/outreach', f)).trim().split('\n'), head = (rows.shift() || '').split(',');
    for (const r of rows) {
      const cells = r.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')) || [];
      const row = Object.fromEntries(head.map((h, i) => [h, cells[i] || '']));
      if (row.role || !row.company) continue;   // a role belongs to Jobs
      leads.push({ group: 'other', org: row.company, person: row.person_handle, link: row.post_url, note: `${row.action} ${row.status}: ${row.notes}`.trim(), at: Date.parse(row.date_wat) || 0, by: 'outreach', domain: row.company_domain });
    }
  }
  return { leads, sent };
}

// ---- 4. an investor shortlist the person keeps in outreach/investors.md: firm names only, status only.
// Off unless the board's config.json has "leads": { "investorShortlist": { "label": "<the bold label of the line>",
// "note": "<what to say on each of those leads>" } }. The line read is "- **<label> (<count>):** firm, firm, ...".
const CFG = (() => { try { return JSON.parse(read(path.join(DIR, 'config.json')) || '{}'); } catch { return {}; } })();
// The person's own mail domains (a send to themselves is not a lead) and the names their own agents post under in the
// squad inbox (not leads either): config.json "person": { "own_domains": [...] } and "leads": { "ownSenders": [...] }.
const OWN_DOMAIN = (CFG.person?.own_domains || []).length ? new RegExp(`(?:${CFG.person.own_domains.map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`, 'i') : null;
const OWN_SENDER = new RegExp(`^(?:${[...(CFG.leads?.ownSenders || []), 'claude-code', 'test-probe'].map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
const SHORTLIST = (() => { try { return JSON.parse(read(path.join(DIR, 'config.json')) || '{}').leads?.investorShortlist || null; } catch { return null; } })();
function investors() {
  if (!SHORTLIST?.label) return [];
  const label = SHORTLIST.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const line = (read(path.join(WS, 'outreach/investors.md')).match(new RegExp(`^- \\*\\*${label} \\(\\d+\\):\\*\\*(.+)$`, 'm')) || [])[1] || '';
  return line.split(',').map((s) => s.trim().replace(/\.$/, '')).filter(Boolean);
}

export function build() {
  const msgs = mail(), sends = outreach(), squad = grok(), state = readJson(path.join(DIR, 'leads-state.json'), {});
  const byId = new Map();
  const lead = (id, base) => { if (!byId.has(id)) byId.set(id, { id, people: [], messages: [], sources: [], groupVotes: [], ...base }); return byId.get(id); };
  const person = (l, name, email) => { if (email && !l.people.some((p) => p.email === email)) l.people.push({ name: name || email, email }); };
  for (const m of msgs) {
    const g = TRACK_GROUP[m.track] || 'other'; if (NOT_LEADS.has(m.track)) continue;
    const { id, domain } = keyOf(m.email), l = lead(id, { domain });
    person(l, m.name, m.email); l.messages.push(m); l.groupVotes.push(g); if (!l.sources.includes('mail')) l.sources.push('mail');
  }
  for (const s of [...sends, ...squad.sent]) {
    const { id } = s.email ? keyOf(s.email) : { id: slug(s.company || '') }; const l = byId.get(id);
    if (!l) continue;   // a send with no lead here is job outreach, which Jobs tracks
    l.messages.push(s); person(l, s.name, s.email); if (!l.sources.includes(s.source)) l.sources.push(s.source);
  }
  for (const o of squad.leads) {
    const id = o.domain ? slug(o.domain) : `grok-${slug(o.org)}`, l = lead(id, { domain: o.domain || '' });
    l.org = l.org || o.org; l.groupVotes.push(o.group); if (!l.sources.includes('grok')) l.sources.push('grok');
    l.messages.push({ dir: 'note', at: o.at, name: o.by, subject: `Found by ${o.by}`, excerpt: [o.person, o.note].filter(Boolean).join(': '), link: o.link, source: 'grok' });
  }
  for (const firm of investors()) {
    const l = lead(`inv-${slug(firm)}`, { domain: '', org: firm, sensitive: true });
    l.groupVotes.push('investors'); if (!l.sources.includes('investors')) l.sources.push('investors');
    l.note = SHORTLIST.note || 'On the investor shortlist (firm level). Status only.';
  }
  const leads = [...byId.values()].map((l) => {
    l.messages.sort((a, b) => a.at - b.at);
    const ins = l.messages.filter((m) => m.dir === 'in'), outs = l.messages.filter((m) => m.dir === 'out');
    const lastIn = ins.at(-1)?.at || 0, lastOut = outs.at(-1)?.at || 0;
    const group = l.groupVotes.sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0] || 'other';
    const auto = lastOut && lastIn > lastOut ? 'talks' : lastOut ? 'replied' : 'new';
    const set = state[l.id]?.stage && STAGES.includes(state[l.id].stage) ? state[l.id] : null;
    const stage = set ? set.stage : auto;
    const scam = ins.some((m) => m.scam?.length || /fraud/i.test(m.trust)), unsure = ins.some((m) => /^unsure/i.test(m.trust));
    const org = l.org || orgName(l.domain, ins.map((m) => `${m.subject} ${m.excerpt}`), l.people[0]?.name || l.id);
    return { id: l.id, org, domain: l.domain, group, stage, stageBy: set ? 'person' : 'auto', note: set?.note || '', people: l.people, sources: l.sources,
      sensitive: !!l.sensitive, about: l.note || '', scam, unsure, injection: ins.some((m) => m.injection?.length),
      first: l.messages[0]?.at || 0, last: Math.max(lastIn, lastOut, l.messages.at(-1)?.at || 0), lastIn, lastOut,
      needsReply: !scam && !['won', 'passed'].includes(stage) && lastIn > lastOut,
      messages: l.messages.map(({ dir, at, name, email, subject, kind, track, why, trust, file, folder, excerpt, scam: sc, injection, note, link, source }) =>
        ({ dir, at, name, email, subject, kind, track, why, trust, file, folder, excerpt: excerpt || note || '', scam: sc, injection, link, source })) };
  }).sort((a, b) => (b.needsReply - a.needsReply) || (b.last - a.last));
  return { updated: new Date().toISOString(), groups: GROUPS, stages: STAGES, leads };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = build(), by = (k) => Object.entries(out.leads.reduce((a, l) => ((a[l[k]] = (a[l[k]] || 0) + 1), a), {})).map(([x, n]) => `${x} ${n}`).join(', ');
  console.log(`${out.leads.length} leads (${out.leads.filter((l) => l.needsReply).length} need a reply). Groups: ${by('group')}. Stages: ${by('stage')}.`);
  if (argv.includes('--write')) { writeAtomic(path.join(DIR, 'leads.json'), JSON.stringify(out, null, 2) + '\n'); console.log(`Wrote ${path.join(DIR, 'leads.json')}`); }
}
