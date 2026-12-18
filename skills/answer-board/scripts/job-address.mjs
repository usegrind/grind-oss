const FROM = /^(?:utm_\w+|gh_src|trk\w*|tracking_?id|lever-(?:source|origin)\S*|\w*clid|mc_[ce]id|_gl?|_hs\w+)$/, PERHAPS = /^(?:src|source|ref|referr?er|ref_?id|lang|language|locale|hl)$/;
const LISTS = /^(?:page|pg|offset|start|limit|size|year|q|query|search|keywords?|sort\w*|category|department|team|location|office)=/;   // which part of a list is shown
const digits = (s) => /\d/.test(s.replace(/%[0-9a-f]{2}/g, '')), words = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// A part of an address that is a number or a code ("77", "product-designer-40213", "8abcc3wdb5ef"), years left out.
const code = (s) => { const t = s.replace(/(?<!\d)(?:19|20)\d\d(?!\d)/g, ''); return /^\d+$/.test(t) || /\d{3}/.test(t) || t.split(/[^a-z0-9]+/).some((w) => w.length > 5 && /[a-z]/.test(w) && /\d.*\d/.test(w)); };
const parts = (page) => page.replace(/^\w+:\/\/[^/]*/, '').split('/').filter((p) => p && !/^(?:apply|application)$/.test(p));
// The number at the end is the job's. One earlier on can be the company's, and "page/2" is a part of a list.
const endsInJob = (page) => { const p = parts(page); return code(p.at(-1) || '') && !/^(?:page|p)$/.test(p.at(-2) || ''); };
const split = (u) => {
  const [, page, query = '', at = ''] = String(u || '').trim().toLowerCase().match(/^([^?#]*)(?:\?([^#]*))?(?:#([^]*))?$/) || ['', ''];
  const says = (p) => { const [name, ...value] = p.split('='); return p && !FROM.test(name) && !(PERHAPS.test(name) && (endsInJob(page) || !digits(value.join('=')))); };
  return { page: page.replace(/\/+$/, ''), named: [...query.split('&').filter(says), ...(/\d/.test(at) ? [`#${at}`] : [])].sort() };
};
const jobKey = (u) => { const { page, named } = split(u); return page + (named.length ? `?${named.join('&')}` : ''); };
const namesJob = (u) => { const { page, named } = split(u); return parts(page).some(code) || named.some((p) => (p[0] === '#' ? p.slice(1).split('/').some(code) : !LISTS.test(p) && digits(p.slice(p.indexOf('=') + 1)))); };
const roleKey = (r) => { const k = jobKey(r?.url); return k ? `${k} ${words(r.title)}`.trim() : `${r?.company}|${r?.title}`.toLowerCase(); };
// ---- shared with the page
export { endsInJob, jobKey, namesJob, roleKey, words };

export const addressesOf = (e) => [e?.posting_url, e?.url, e?.link, e?.seek_url, e?.linkedin_url].filter((u) => typeof u === 'string' && u.trim());

/** Can two titles at one address be the same job? One may say more (a place, "repost") where the address names the job or
 *  no other title is known there (`alone`). */
export const sameTitle = (a, b, alone) => { const x = words(a), y = words(b); return x === y || (alone && !!x && !!y && (x.startsWith(`${y} `) || y.startsWith(`${x} `))); };

const oneTitle = (es) => new Set(es.map((e) => words(e.title))).size === 1;
// The entries at a role's address; failing that, the ones on the same page where only one side says more after the "?", when
// the queue knows a single address there.
export function entriesThere(list, role) {
  const key = jobKey(role?.url), all = (list || []).filter(Boolean); if (!key) return [];
  const exact = all.filter((e) => addressesOf(e).some((u) => jobKey(u) === key)); if (exact.length) return exact;
  const here = split(role.url), within = (a, b) => a.every((p) => b.includes(p)), at = new Set();
  const near = all.filter((e) => addressesOf(e).filter((u) => { const o = split(u); return o.page === here.page && (within(o.named, here.named) || within(here.named, o.named)) && at.add(jobKey(u)); }).length);
  return at.size === 1 ? near : [];
}
// The entries there whose title only says more or less than the role's: the same job posted again, or another one.
export const likeIt = (list, role) => { const es = entriesThere(list, role), alone = namesJob(role?.url) || oneTitle(es); return words(role?.title) ? es.filter((e) => words(e.title) && words(e.title) !== words(role.title) && sameTitle(e.title, role.title, alone)) : []; };

// The entries of the work queue that are this role: the ones there with exactly its title. When there is none, the ones with
// a title that only says more or less, if it is one title. Any other title counts only when the role's own address names
// the job and every entry there has that one title. In any doubt there is none: a role taken for another one could be
// closed, or applied to, in its place.
export function entriesFor(list, role) {
  const there = entriesThere(list, role); if (!there.length) return [];
  const own = there.filter((e) => words(e.title) && words(e.title) === words(role.title)); if (own.length) return own;
  const like = likeIt(list, role); if (like.length) return oneTitle(like) ? like : [];
  const exact = there.some((e) => addressesOf(e).some((u) => jobKey(u) === jobKey(role.url))), blank = !words(there[0].title) || !words(role.title);
  return oneTitle(there) && (exact ? namesJob(role.url) || blank : blank && namesJob(split(role.url).page)) ? there : [];
}
