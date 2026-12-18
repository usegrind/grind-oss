import { agyGroup, CHOICES } from './chat.mjs';

export const DEFAULT_ORDER = ['claude', 'codex', 'agy', 'grok'];
const LIMIT_RE = /\b(429|rate[ -]?limit(?:ed)?|usage limit|(?:hit|reached) your (?:[\w-]+ ){0,3}(?:limit|cap)|quota (?:reached|exceeded)|out of (?:quota|credits|(?:extra )?usage)|insufficient[ _]quota|reached its (?:[\w-]+ )?spend(?:ing)? (?:limit|cap)|limit reached|too many requests|RESOURCE_EXHAUSTED)\b/i;
const TOO_LONG = /\b(?:context|token|prompt|message|input)\b[^.]{0,20}\b(?:limit reached|too long)\b|\breached your (?:context|prompt|input)(?: \w+)? limit\b/i;   // a conversation that is too long is not an allowance used up
export const isLimitError = (error) => LIMIT_RE.test(String(error || '').replace(TOO_LONG, ''));

/** The person's order, with anything unknown dropped and any agent they did not place added at the end. */
export const normalizeOrder = (order) => [...new Set([...(Array.isArray(order) ? order : []).filter((id) => DEFAULT_ORDER.includes(id)), ...DEFAULT_ORDER])];

const told = new Map();   // agent, agy:<model group> or claude:<model family> -> { at: when the limit ends (ms), guess: it did not say, ask: when to ask it again }
const FAR = 40 * 86400e3, ASK_AGAIN = 3600e3;
const slot = (agent, model) => agent === 'agy' ? `agy:${agyGroup(model)}` : agent;
// "You've reached your Fable limit for this week. Switch models": one model's own limit. Claude's other models still answer.
const FAMILY = /\b(fable|opus|sonnet|haiku)\b/i, family = (model) => (FAMILY.exec(String(model || '')) || [])[1]?.toLowerCase() || '';
const own = (agent, model) => agent === 'claude' && family(model) ? `claude:${family(model)}` : '';
const ofModel = (error) => family((/\b(?:hit|reached|exceeded) (?:your|the) ((?:[\w.-]+ ){1,4})(?:limit|cap)\b/i.exec(String(error || '')) || [])[1]);
const notes = (agent, model) => [slot(agent, model), own(agent, model)].map((k) => told.get(k)).filter(Boolean);
const UNITS = [[/^ms|^milli/i, 1], [/^s/i, 1e3], [/^m/i, 60e3], [/^h/i, 3600e3], [/^d/i, 86400e3]], MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
// How far a time zone is from UTC at a moment; the Mac's own zone when none is named or it is not a real one.
function zoneShift(zone, at) {
  const sec = Math.floor(at / 1000) * 1000;
  try { if (zone) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(sec).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - sec; } } catch { /* not a zone */ }
  return -new Date(at).getTimezoneOffset() * 60e3;
}
/** When a limit ends, from the error's own words, or 0 when it does not say: "Resets in 12h36m47s", "reached|1797001200",
 *  "resets 7:20pm (Europe/Berlin)", "resets Dec 15, 3am", "try again at 3:05 PM". */
export function saidEnd(error, now = Date.now()) {
  const text = String(error || ''), at = Number((/\|(\d{10})\b/.exec(text) || [])[1]) * 1000; if (at > now) return at - now < FAR ? at : 0;
  const span = /(?:resets?|again|retry|wait)(?: after| in)? ((?:\d+(?:\.\d+)?\s*(?:ms|milliseconds?|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])[ ,]*(?:and )?)+)/i.exec(text); let ms = 0;
  for (const [, n, unit] of (span?.[1] || '').matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) ms += Number(n) * (UNITS.find(([re]) => re.test(unit))?.[1] || 0);
  if (ms) return ms < FAR ? now + ms : 0;
  const c = /(?:resets?|again|until)(?: at| on)? (?:([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,?(?: (\d{4}),?)?(?: at)? )?(\d{1,2})(?::(\d\d))?\s*(am|pm)?\b(?:\s*\(([\w/+-]+)\))?/i.exec(text);
  if (!c || (!c[5] && !c[6])) return 0;   // a bare number is not a time of day
  const [, mon, day, year, h, mi = 0, half, zone] = c, shift = zoneShift(zone, now), wall = new Date(now + shift), month = mon ? MONTHS.indexOf(mon.toLowerCase()) : wall.getUTCMonth();
  const hour = half ? (Number(h) % 12) + (/pm/i.test(half) ? 12 : 0) : Number(h); if (hour > 23 || Number(mi) > 59 || month < 0) return 0;
  const on = (y, d) => Date.UTC(y, month, d, hour, Number(mi)) - shift, y0 = Number(year) || wall.getUTCFullYear();
  let end = on(y0, Number(day) || wall.getUTCDate());
  if (end <= now) end = mon ? (year ? end : on(y0 + 1, Number(day))) : end + 86400e3;   // the next time the clock shows it
  return end > now && end - now < FAR ? end : 0;
}
/** The same, with half an hour when it does not say. */
export const limitEnds = (error, now = Date.now()) => saidEnd(error, now) || now + 1800e3;
export function noteLimit(agent, model, error, now = Date.now()) { const at = limitEnds(error, now), one = own(agent, model); told.set(one && ofModel(error) === family(model) ? one : slot(agent, model), { at, guess: !saidEnd(error, now), ask: Math.min(at, now + ASK_AGAIN) }); }
export const noteAnswer = (agent, model) => { told.delete(slot(agent, model)); told.delete(own(agent, model)); };
export const forgetLimits = () => told.clear();

/** Whether this agent, with this model, is at a limit now. */
export function atLimit(agent, model, usage = {}, now = Date.now()) {
  if (notes(agent, model).some((t) => t.ask > now)) return true;
  const u = usage?.[agent];
  return Boolean(agent === 'agy' && u?.groups ? u.groups[agyGroup(model)]?.limited : u?.limited);
}
export function limitUntil(agent, model, usage = {}, now = Date.now()) {
  const t = notes(agent, model).sort((a, b) => b.at - a.at)[0], on = t?.at > now; if (on && !t.guess) return new Date(t.at).toISOString();
  const u = agent === 'agy' && usage?.agy?.groups ? usage.agy.groups[agyGroup(model)] : usage?.[agent];
  const full = [u?.fiveHour, u?.weekly].filter((w) => w && w.usedPct >= 100 && Date.parse(w.resetsAt) > now).map((w) => w.resetsAt).sort((a, b) => Date.parse(b) - Date.parse(a))[0];   // both used up: the later one
  return full || (on ? new Date(t.at).toISOString() : '');
}
export function modelNow(agent, model, usage, now) {
  if (agent !== 'agy' || !atLimit(agent, model, usage, now)) return model;
  return CHOICES.agy.models.map(([id]) => id).find((id) => agyGroup(id) !== agyGroup(model) && !atLimit(agent, id, usage, now)) || model;
}

export function lineup({ preferred, order = DEFAULT_ORDER, autoSwitch = true, connected = [], models = {}, usage = {}, now } = {}) {
  const ids = autoSwitch ? [preferred, ...normalizeOrder(order).filter((id) => connected.includes(id) && id !== preferred)] : [preferred];
  const all = ids.map((agent) => { const model = modelNow(agent, models[agent] || CHOICES[agent].model, usage, now); return { agent, model, limited: atLimit(agent, model, usage, now) }; });
  return [...all.filter((x) => !x.limited), ...all.filter((x) => x.limited)].map(({ agent, model }) => ({ agent, model, standIn: agent !== preferred }));
}

export async function askInTurn(line, ask, usage = {}) {
  let first = null; const rest = [...line], turned = new Set();
  while (rest.length) { const who = rest.shift();
    const r = { ...(await ask(who)), ...who };
    if (r.ok) { noteAnswer(who.agent, who.model); return r; }
    if (r.stopped) return r;
    const limit = isLimitError(r.error); if (limit) { noteLimit(who.agent, who.model, r.error); const other = modelNow(who.agent, who.model, usage); if (other !== who.model && !turned.has(who.agent) && !atLimit(who.agent, other, usage)) { turned.add(who.agent); rest.unshift({ ...who, model: other }); } }
    if (!who.standIn && !limit && !turned.has(who.agent)) return r;
    if (!first || !who.standIn) first = r;
  }
  return first || { ok: false, error: 'No AI is connected.' };
}
