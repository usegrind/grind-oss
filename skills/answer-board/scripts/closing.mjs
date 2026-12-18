// The day a role closes. A card is made with "days left", and that number is only true on the day it is saved, so the date
// is saved beside it.
import { roleKey } from './job-address.mjs';
const two = (n) => String(n).padStart(2, '0');
export const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;   // on this Mac's calendar
export function plusDays(from, days) { const d = new Date(from); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + days); return dayOf(d); }
export function closesOn(role, created) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(role?.closes || '')) return role.closes;
  return Number.isFinite(role?.daysLeft) && !isNaN(new Date(created || NaN)) ? plusDays(created, role.daysLeft) : '';
}
export function cardOver(q, roles = {}, ticks = {}) {
  if (q.closedNote) return true;
  const list = q.kind === 'decision' || !Array.isArray(q.roles) ? [] : q.roles;
  return list.length > 0 && list.every((r) => { const k = roleKey(r); const st = roles?.[k]; return st?.gone === true && !ticks?.[k] && !ticks?.[st.job]; });
}
/** For sorting: the soonest day still ahead on a card; cards with none come last. */
export function soonestDay(q, today = dayOf(new Date())) {
  return (q.roles || []).map((r) => closesOn(r, q.created)).filter((d) => d >= today && d).sort()[0] || '9999';
}
