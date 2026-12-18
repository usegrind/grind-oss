// "Open the tab" on a blocker card: the browser the runs use comes to the front on the tab a run left open for that role.
// With no such tab the posting opens in the person's own browser (serve.mjs, browsers.mjs). How a tab is matched came
// from Chime’s tab-matching contribution, included under MIT.
//   pickTab(tabs, url)       the best open tab for a posting, or null when none is clearly it (tabs.test.mjs)
//   goToTab(browsers, url)   { found, browser }, or { error } in words for the person
import { run } from './browsers.mjs';

const OSASCRIPT = process.env.GRIND_OSASCRIPT || '/usr/bin/osascript';   // the checks use a stand-in

// An address as the parts that are compared: the host without "www.", the path without a last slash or a language prefix
// (Workday's /en-US/), the whole address decoded, and the posting ids in its query (?gh_jid=4012345). On a careers page
// that shows every role at one address, the query is all that tells two roles apart.
const ID_KEY = /^(?!utm_)(?:\w*_)?(?:id|jid|jobid|job_id|currentjobid|job|req|reqid|requisitionid|postingid|opportunityid|token)$/i;
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
export function parts(u) {
  let x; try { x = new URL(u); } catch { return null; }
  if (!/^https?:$/.test(x.protocol)) return null;
  const host = x.hostname.toLowerCase().replace(/^www\./, '').replace(/^job-boards\.((?:eu\.)?greenhouse\.io)$/, 'boards.$1');   // Greenhouse's two names for one site
  const path = x.pathname.replace(/^\/[a-z]{2}-[a-z]{2}(?=\/)/i, '').replace(/\/+$/, '') || '/';
  const ids = [...x.searchParams].filter(([k, v]) => ID_KEY.test(k) && /\d{3,}/.test(v) && v.length <= 40).map(([, v]) => v.toLowerCase());
  const find = ['q', 'query', 'search', 'keyword', 'keywords'].map((k) => x.searchParams.get(k)).find(Boolean) || '';
  return { host, path, all: dec(`${host}${x.pathname}${x.search}`).toLowerCase(), ids, find: find.toLowerCase().replace(/\s+/g, ' ').trim() };
}
// As a whole word: the id 12345 is not found inside 4123456, nor the path /acme inside /acme-corp.
const has = (hay, needle) => new RegExp(`${/^[a-z0-9]/i.test(needle) ? '(?:^|[^a-z0-9])' : ''}${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9_-])`).test(hay);
// The posting's own id, when its address has one: Workday's JR100200 or R-100200, Greenhouse's 4012345, Lever's and
// Ashby's long ids. "senior-ux-designer" is a title, not an id.
export function jobId(p) {
  for (const s of p.path.split('/').filter(Boolean).reverse()) {
    if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)) return s.toLowerCase();
    const last = s.split('_').at(-1); if (/\d{4,}/.test(last) && !/[a-z]{6,}/i.test(last) && last.length <= 24) return last.toLowerCase();
  }
  return '';
}
// The site's main domain: jobs. and careers. of one company are one site.
const site = (h) => h.split('.').slice(/\.(co|com|org|gov|ac)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.');
// How well a tab answers for a posting: 4 the same page; 3 a page under it (its form); 2 the posting's path or id in the
// address (a sign-in that leads back to it); 1 its long id on another address of the same site; 0 not it. An id in the
// posting's query must be in the tab's address too, whatever the path.
export function score(tab, posting) {
  const t = parts(tab), p = parts(posting); if (!t || !p || site(t.host) !== site(p.host)) return 0;
  if (p.ids.length && !p.ids.every((v) => has(t.all, v))) return 0;
  const id = jobId(p) || p.ids[0] || '', here = !!id && has(t.all, id);
  if (t.host !== p.host) return here && id.length >= 7 ? 1 : 0;
  if (!id && p.find && /(^|\/)(search|job-?search|results|jobs|careers)?$/.test(p.path)) return t.path === p.path && t.find === p.find ? 4 : 0;   // a card that points at a search or a list: only a tab with the same words, never another page of that site
  if (t.path === p.path) return !id && p.find && t.find && p.find !== t.find ? 0 : 4;   // a site may drop the words, but other words are another search
  if (p.path !== '/' && t.path.startsWith(`${p.path}/`)) return 3;
  return here || (p.path.length > 1 && has(t.all, dec(p.path).toLowerCase())) ? 2 : 0;
}
// A page that belongs to no posting: a sign-in, an account, a home page.
const STEP = /\/(?:log-?in|sign-?in|sign-?up|register|account|user-?home|home|dashboard|candidate-?home|profile)$/i;
// tabs: [{ window, index, url }], the front window first. Two tabs on one site and neither is the job: no guess.
export function pickTab(tabs, url) {
  const p = parts(url); if (!p) return null;
  let best = null, top = 0; for (const t of tabs) { const s = score(t.url, url); if (s > top) { best = t; top = s; } }
  if (best || p.ids.length) return best;
  // The only tab in the same corner of the site (Workday's /Acme/) is the job's, when it is a step of no posting. A
  // list of jobs (a site's main jobs page, a company's openings) is not the job: the posting opens instead. Another role
  // there is another job: its tab is never taken for this one, nor is its sign-in (a step with a query,
  // /login?redirect=..., says which page it goes back to; score() has read it).
  const corner = (x) => `${x.host}/${x.path.split('/')[1] || ''}`.toLowerCase(), near = tabs.filter((t) => { const x = parts(t.url); return x && corner(x) === corner(p) && STEP.test(x.path) && x.path.split('/').length < 4 && !x.all.includes('?'); });
  return near.length === 1 ? near[0] : null;
}

// Addresses and numbers go in as arguments; only the browser's id is part of the script, and only one from the list in
// browsers.mjs. Most browsers share Chrome's words (active tab index); Dia has its own (focus). A browser that is not
// open is left closed. One question per window, not per tab: a browser with many tabs answers in time.
const list = (id) => `on run
  if application id "${id}" is not running then return ""
  set out to ""
  tell application id "${id}"
    repeat with w in windows
      set wid to id of w
      set us to URL of tabs of w
      repeat with i from 1 to count of us
        set u to item i of us
        if u is missing value then set u to ""
        set out to out & wid & (character id 9) & i & (character id 9) & u & linefeed
      end repeat
    end repeat
  end tell
  return out
end run`;
const front = (id, words) => (words === 'dia' ? `on run argv
  tell application id "${id}"
    set w to window id (item 1 of argv)
    focus (tab ((item 2 of argv) as integer) of w)
    activate
    if minimized of w then set minimized of w to false
  end tell
end run` : `on run argv
  tell application id "${id}"
    repeat with w in windows
      if ((id of w) as text) is (item 1 of argv) then
        if minimized of w then set minimized of w to false
        set active tab index of w to ((item 2 of argv) as integer)
        set index of w to 1
        exit repeat
      end if
    end repeat
    activate
  end tell
end run`);
export async function goToTab(browsers, url) {
  if (!parts(url)) return { error: 'This card has no page to open.' };
  let error = '';
  for (const [n, b] of browsers.entries()) {
    try {
      const tabs = (await run(OSASCRIPT, ['-e', list(b.id)])).split('\n').filter(Boolean).map((l) => { const [window, index, ...u] = l.split('\t'); return { window, index, url: u.join('\t') }; });
      const tab = pickTab(tabs, url); if (!tab) continue;
      await run(OSASCRIPT, ['-e', front(b.id, b.words), tab.window, tab.index]); return { found: true, browser: b.name };
    } catch (e) { if (n === 0) error = /not allowed|-1743/i.test(e.message) ? `Grind is not allowed to control ${b.name} yet: allow it in System Settings, Privacy & Security, Automation.` : `${b.name} did not answer.`; }
  }
  return error ? { error } : { found: false };
}
