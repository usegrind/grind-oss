import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = os.homedir();
// GRIND_CLAUDE names another copy (the kit's checks use a stand-in); "none" means there is no Claude Code at all.
export const CLAUDE = process.env.GRIND_CLAUDE === 'none' ? '' : [process.env.GRIND_CLAUDE, path.join(HOME, '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'].find((p) => p && existsSync(p)) || '';
export const MODEL = 'claude-opus-5-5';   // every run is fixed to Opus 5.5

// How this ask is paid for. The server sets it: null means the person's plan; { apiKey, budget } means their own API key,
// with a cap in US dollars on what one ask may spend. The key lives only in this process's memory and the child's environment.
let pay = () => null;
export const setPay = (fn) => { pay = fn; };
export const payNowOf = () => pay();   // the chat follows the same setting

export function runClaude(prompt, { cwd = os.tmpdir(), timeoutMs = 240000 } = {}) {
  return new Promise((resolve) => {
    if (!CLAUDE) return resolve({ ok: false, error: 'Claude Code was not found on this Mac' });
    const started = Date.now();
    const env = { ...process.env, HOME, PATH: [process.env.PATH, path.join(HOME, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(':') };
    const p = pay(), extra = [];
    // The setting decides, not whatever is in the environment: on the plan no key is passed on, so nothing is billed by surprise.
    if (p?.apiKey) { env.ANTHROPIC_API_KEY = p.apiKey; extra.push('--max-budget-usd', String(p.budget || 2)); } else delete env.ANTHROPIC_API_KEY;
    const child = spawn(CLAUDE, ['-p', '--output-format', 'json', '--model', MODEL, '--tools', '', '--no-session-persistence', '--strict-mcp-config', ...extra], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolve({ ...r, ms: Date.now() - started }); };
    const timer = setTimeout(() => { child.kill('SIGTERM'); finish({ ok: false, error: 'Claude took too long' }); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; if (out.length > 2e6) child.kill('SIGTERM'); });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish({ ok: false, error: e.message }));
    child.on('close', (code) => {
      try {
        const j = JSON.parse(out);
        if (j.is_error) return finish({ ok: false, error: String(j.result || j.api_error_status || 'Claude returned an error').slice(0, 300) });
        finish({ ok: true, text: String(j.result || '') });
      } catch { finish({ ok: false, error: (err || `exit ${code}`).trim().slice(0, 300) }); }
    });
    child.stdin.end(prompt);
  });
}

// The JSON object in a reply, parsed; null when there is none. Tries a fenced ```json block first, then the widest {...},
// then each { from the start, so a stray brace in a sentence before or after the object doesn't lose the answer.
export function jsonIn(text) {
  const s = String(text || ''), tries = [];
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/); if (fence) tries.push(fence[1]);
  const b = s.lastIndexOf('}');
  for (let a = s.indexOf('{'); a > -1 && a < b && tries.length < 12; a = s.indexOf('{', a + 1)) tries.push(s.slice(a, b + 1));
  for (const t of tries) { try { const j = JSON.parse(t.trim()); if (j && typeof j === 'object') return j; } catch {} }
  return null;
}
