export const isAction = (q) => !!q.blocker || /^(manual|code|captcha|signin)-/.test(q.id) || /at your desk/i.test(q.group || '');
export function getsPick(q) {
  if (!['yesno', 'single', 'multi'].includes(q.type) || q.kind === 'decision' || !(q.roles || []).length) return false;
  if (isAction(q) || q.draft || /^(apply|open)-/.test(q.id) || /apply yourself/i.test(q.group || '')) return false;
  return !(q.options || []).some((o) => /^i (applied|'ll apply) myself/i.test(o));
}
