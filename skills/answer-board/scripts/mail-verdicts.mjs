// What Inbox Watch read in an email, put on the application it is about: minutes after the email came, before a run has
// logged it.
// So: an application changes only when the watcher reached an answer, the email fits that application and no other, and no
// run has read it otherwise since. Anything less leaves it where it is, with a line that an email came.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const FRESH = 6 * 3600 * 1000;
const STEPS = ['offer', 'interview', 'assessment'];
const plain = (t) => String(t || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\([^)]*\)?/g, ' ').replace(/\bsr\b/g, 'senior').replace(/\bjr\b/g, 'junior').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sorted = (t) => t.split(' ').sort().join(' '), inside = (a, b) => ` ${b} `.includes(` ${a} `);
const LEVEL = /\b(?:junior|mid|senior|lead|staff|principal|head|director|founding|chief|intern)\b/g, level = (t) => (plain(t).match(LEVEL) || []).join(' ');
// One job title written two ways: the same words in any order ("UX/UI", "UI/UX"), or one that only says more ("Product Designer", "Product Designer,
// Growth"). Two that name different levels are two jobs; one that names none may be either.
export const fits = (a, b) => { const x = plain(a), y = plain(b); return !!x && !!y && (sorted(x) === sorted(y) || ((inside(x, y) || inside(y, x)) && (!level(a) || !level(b) || level(a) === level(b)))); };

const ENDED = ['rejected', 'closed', 'withdrawn'];
const hisDay = (at) => { const d = new Date(at); return /T\d/.test(String(at)) && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(at || '').slice(0, 10); };
/** The application an email is about, or null. `text` is the email's subject and words. */
export function aboutWhich(v, applications, text = '') {
  const day = hisDay(v.at), here = applications.filter((a) => plain(a.company) === plain(v.company) && String(a.sent || a.at || '').slice(0, 10) <= day);
  if (!here.length) return null;
  // Something they ask now is about an application still open. A no is not picked that way: the same no can come twice, and
  // the second must not land on the other application there.
  const only = (l) => { const o = l.length > 1 && v.kind !== 'rejection' ? l.filter((a) => !ENDED.includes(a.state)) : l; return o.length === 1 ? o[0] : null; };
  if (v.role) {   // the email names the job: that one, or none of those on file
    const same = here.filter((a) => sorted(plain(a.role)) === sorted(plain(v.role))); if (same.length) return only(same);
    return only(here.filter((a) => fits(a.role, v.role)));
  }
  const words = plain(`${v.subject || ''} . ${text}`), named = here.filter((a) => plain(a.role) && inside(plain(a.role), words));
  // "Senior Product Designer" in the email also holds "Product Designer": the longer title is the one it names
  const longest = named.filter((a) => !named.some((b) => b !== a && plain(b.role) !== plain(a.role) && inside(plain(a.role), plain(b.role))));
  return longest.length ? only(longest) : only(here);
}

/** Message-ID -> what a run wrote when it read the email, from the inbox log's last days. */
const seen = new Map();
export function runReadings(inbox, days = 3) {
  let files = []; try { files = readdirSync(inbox).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().slice(-days); } catch { return new Map(); }
  const out = new Map();
  for (const f of files) {
    const p = path.join(inbox, f); let tag; try { const s = statSync(p); tag = `${s.mtimeMs}-${s.size}`; } catch { continue; }
    if (seen.get(p)?.tag !== tag) {
      const rows = []; let doc = ''; try { doc = readFileSync(p, 'utf8'); } catch { continue; }
      for (const b of doc.split(/\n(?=## )/)) {
        const id = b.match(/^- Message-ID: *(\S.*?) *$/m)?.[1], read = b.match(/^- Read by Claude: *(.*)$/m)?.[1] || '';
        if (id && read && !/^not yet\b/i.test(read)) rows.push([id, read]);
      }
      seen.set(p, { tag, rows });
    }
    for (const [id, read] of seen.get(p).rows) out.set(id, read);
  }
  return out;
}
const saidStep = /^(?:held: *)?(?:next|interview|invit|assessment|offer|screen|call|personal|reply|follow|reminder|action)/i, saidNo = /^(?:held: *)?reject/i;
/** The watcher's reading stands until a run has read the email and found something else in it. */
export const stands = (v, reading) => !reading || (v.kind === 'rejection' ? saidNo.test(reading) : STEPS.includes(v.kind) && saidStep.test(reading));

/** The verdicts as the page gets them. One row for each application carries `app` (its id) and `says`: "no", "step" or
 *  "mail": the newest answer, and "mail" only when no email there gave one, so an unclear email never hides an invitation. */
export function placed({ verdicts = [], applications = [], inbox = '', now = Date.now() }) {
  const list = (Array.isArray(applications) ? applications : []).filter((a) => a && typeof a === 'object');
  const rows = (Array.isArray(verdicts) ? verdicts : []).filter((v) => v && typeof v === 'object');
  const fresh = (v) => v.company && now - Date.parse(v.seen) < FRESH;
  if (!rows.some(fresh)) return rows;
  const read = inbox ? runReadings(inbox) : new Map();
  const textOf = (v) => { const p = /^mail\/\d{4}-\d{2}-\d{2}\/[\w. -]+\.txt$/.test(v.full || '') && inbox ? path.join(inbox, v.full) : ''; if (!p || !existsSync(p)) return ''; try { const t = readFileSync(p, 'utf8'); return t.slice(t.indexOf('\n\n') + 2).slice(0, 6000); } catch { return ''; } };
  const put = rows.map((v) => {
    if (!fresh(v) || !stands(v, read.get(v.messageId))) return v;
    const a = aboutWhich(v, list, v.role ? '' : textOf(v)); if (!a) return v;
    const sure = v.kind === 'rejection' ? ['both', 'model', 'full'] : STEPS.includes(v.kind) ? ['both', 'full'] : [];
    return { ...v, app: a.id, says: sure.includes(v.how) ? (v.kind === 'rejection' ? 'no' : 'step') : 'mail' };
  });
  const shown = new Map(), later = (a, b) => (a.says === 'mail') !== (b.says === 'mail') ? b.says === 'mail' : (Date.parse(a.at) || 0) > (Date.parse(b.at) || 0);
  for (const v of put) if (v.app && (!shown.has(v.app) || later(v, shown.get(v.app)))) shown.set(v.app, v);
  return put.map((v, i) => (v.app && shown.get(v.app) !== v ? rows[i] : v));
}
