import { keyStore } from './keys.mjs';

// The key: kept in the computer's own password store and nowhere else (keys.mjs), read only when an answer is about to
// start, never sent to the page.
export const xaiKeyOk = (k) => typeof k === 'string' && /^xai-[A-Za-z0-9_-]{20,300}$/.test(k);
export const { read: xaiKeyRead, write: xaiKeyWrite, drop: xaiKeyDrop } = keyStore(process.env.GRIND_XAI_SERVICE || 'Grind Source xAI API key', 'grind', xaiKeyOk);   // another name only for the checks
const noKey = (s) => String(s || '').replace(/xai-[A-Za-z0-9_-]{8,}/g, 'xai-…');   // an error that echoes a key never reaches the page

const XAI = process.env.GRIND_XAI_URL || 'https://api.x.ai/v1';   // the checks use a stand-in
// The Grok models the key may use, from xAI itself, remembered for an hour. Chat models only: no image, video or embedding.
let models = null, modelsAt = 0;
export function forgetGrokModels() { models = null; modelsAt = 0; }   // a removed or changed key starts afresh
export async function grokModels(key) {
  if (models && Date.now() - modelsAt < 3600e3) return models;
  try {
    const r = await fetch(`${XAI}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) });
    const j = r.ok ? await r.json() : null;
    const ids = (Array.isArray(j?.data) ? j.data : []).map((m) => String(m?.id || '')).filter((id) => /^grok[\w.-]{0,60}$/.test(id) && !/image|imagine|video|vision|embed|tts|voice/i.test(id));
    if (ids.length) { models = [...new Set(ids)].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })); modelsAt = Date.now(); }
  } catch { /* no list: the answer uses the model already chosen */ }
  return models || [];
}
export const grokModelName = (id) => String(id).replace(/^grok/i, 'Grok').replace(/-/g, ' ').replace(/\b(mini|fast|beta|latest)\b/g, (w) => w[0].toUpperCase() + w.slice(1));

/** One answer through the xAI key. Same shape as the chat's other agents: { done: Promise<{ ok, text, error, stopped, ms }>, stop() }. */
export function startGrokKey(prompt, { key, model, onText = () => {}, timeoutMs = 120000 } = {}) {
  const started = Date.now(), ac = new AbortController(); let stopped = false;
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const done = (async () => {
    let text = '';
    try {
      const r = await fetch(`${XAI}/chat/completions`, { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, stream: true, max_tokens: 1500, messages: [{ role: 'user', content: prompt }] }) });
      if (!r.ok) { const e = await r.text().catch(() => ''); return { ok: false, error: noKey(`xAI answered ${r.status}${e ? `: ${e.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`) }; }
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done: end } = await reader.read(); if (end) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue; const d = line.slice(5).trim(); if (!d || d === '[DONE]') continue;
          try { const piece = JSON.parse(d)?.choices?.[0]?.delta?.content; if (typeof piece === 'string' && piece) { text += piece; onText(piece, false); } } catch { /* a line that is not JSON */ }
        }
        if (text.length > 60000) break;
      }
      return text.trim() ? { ok: true, text } : { ok: false, error: 'Grok sent an empty answer.' };
    } catch (e) {
      if (stopped) return { ok: false, stopped: true, error: 'Stopped' };
      return { ok: false, error: e?.name === 'AbortError' ? 'Grok took too long.' : noKey(String(e?.message || e)).slice(0, 200) };
    } finally { clearTimeout(timer); }
  })().then((r) => ({ ...r, ms: Date.now() - started }));
  return { done, stop() { stopped = true; ac.abort(); } };
}

const KEEP_HEAD = /keep|never|avoid|don'?t|\bdo\b|rules?\b|style|tone|voice|how .{0,30}writ|writing|channel|sign-?off|measured|punctuation|format|words|phrases|grammar|spelling|lead with|sell him|in documents/i;
const DROP_HEAD = /answer|application|bank|round|training|draft|edit|example|sample|sent|letter|raw|cover|post|role|company|own words|story|stories|transcript|quote|archive|ashby/i;
export function voiceRules(text, { avoid = [] } = {}) {
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = avoid.length ? new RegExp(`\\b(${avoid.map(esc).join('|')})\\b`) : null;   // companies from the person's own records
  // setext headings ("Title" over === or ---) become # and ## headings first
  const lines = String(text || '').replace(/^(?!\s*$)([^\n#>|].*)\n=+\s*$/gm, '# $1').replace(/^(?!\s*$)([^\n#>|-].*)\n-{3,}\s*$/gm, '## $1').split('\n');
  const out = []; let keepAt = 0, skipAt = 0;   // keepAt: level of the kept section; skipAt: level being left out. Text before the first heading is left out.
  for (const line of lines) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line), bold = /^\s*\*\*([^*]{1,80})\*\*:?\s*$/.exec(line);
    if (h || bold) {
      const level = h ? h[1].length : 7, title = h ? h[2] : bold[1];
      if (skipAt && level > skipAt) continue;
      skipAt = 0;
      if (DROP_HEAD.test(title)) { skipAt = level; if (level <= keepAt) keepAt = 0; continue; }
      if (level <= 6) { if (KEEP_HEAD.test(title)) { if (!keepAt || level <= keepAt) keepAt = level; } else { if (level <= keepAt) keepAt = 0; skipAt = level; continue; } }   // a non-rule heading is left out, even inside a kept section
    }
    if (skipAt || !keepAt || /^\s*>/.test(line) || /answer-bank|proof\.md|outcomes|tracker|applications\//i.test(line) || named?.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** What Grok is told: the person's voice rules and facts, and only their own words and Grok's earlier answers (through
 *  the key; a bot's replies on CrossTalk are not passed back to xAI). */
const flat = (s, n) => String(s || '').slice(0, n);
export function promptForGrok({ person, voice, facts, history, avoid = [] }) {
  const said = history.filter((m) => m.role === 'user' || (m.agent === 'grok' && m.via === 'key')).filter((m) => !m.pending && !m.error).slice(-12)
    .map((m) => `${m.role === 'user' ? 'Person' : 'Grok'}: ${flat(m.text, 2500)}`).join('\n\n');
  return `You are Grok, answering in the chat of Grind, a job-search board that ${person || 'the person'} uses.

Rules:
- Answer plainly and briefly. No em dashes. Short paragraphs or a short list.
- You know only what is below: the person's voice rules, their facts and this conversation. You cannot see their board, applications, CVs, answers or mail; if a question needs them, say so and suggest asking Claude in the chat.
- Never invent a fact about the person. When you write in their voice, follow their voice rules.

The person's voice rules:
${flat(voiceRules(voice, { avoid }) || 'None given.', 12000)}

The person's facts (the only facts you may state about them):
${flat(facts || 'None given.', 40000)}

The conversation so far:
${said}

Answer the person's last message.`;
}
