// One-click MCP connection for Grind's read-only board server (mcp.mjs) across AI clients on this Mac:
// Claude Code, Claude Desktop, Codex and Antigravity (agy). Gemini's own command line is retired (it no longer answers on
// a personal Google plan): it is listed only where it is still connected, so it can be taken off.
// Writes only the "grind" entry atomically with a .bak backup, never touching other servers or keys.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MCP_CLIENTS = [
  { id: 'claude-code', name: 'Claude Code', kind: 'json', rel: '.claude.json', detect: ['.claude.json', '.local/bin/claude'] },
  { id: 'claude-desktop', name: 'Claude Desktop', kind: 'json', rel: 'Library/Application Support/Claude/claude_desktop_config.json', detect: ['Library/Application Support/Claude'] },
  { id: 'codex', name: 'Codex', kind: 'codex', rel: '.codex/config.toml', detect: [] },
  { id: 'gemini', name: 'Gemini CLI', kind: 'json', rel: '.gemini/settings.json', detect: [], retired: true },
  { id: 'agy', name: 'Antigravity', kind: 'json', rel: '.gemini/config/mcp_config.json', detect: ['.gemini/config', '.gemini/antigravity-cli', '.local/bin/agy'] },
];

const SERVER_NAME = 'grind';

// A settings file can be a link into a dotfiles folder: the file it points at is written, and the link stays.
function target(file) {
  try { if (lstatSync(file).isSymbolicLink()) return existsSync(file) ? realpathSync(file) : path.resolve(path.dirname(file), readlinkSync(file)); } catch { /* not there yet */ }
  return file;
}

function writeAtomic(link, content) {
  const file = target(link);
  mkdirSync(path.dirname(file), { recursive: true });
  let mode = 0o600;
  if (existsSync(file)) {
    try { mode = statSync(file).mode & 0o777; } catch { /* default 0600 */ }
    try {
      const bak = `${file}.grind-bak`;
      copyFileSync(file, bak);
      chmodSync(bak, mode);
    } catch { /* best-effort backup */ }
  }
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, content, { encoding: 'utf8', mode });
  renameSync(tmp, file);
}

function readJsonSafe(file) {
  if (!existsSync(file)) return {};
  const raw = readFileSync(file, 'utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Unexpected JSON shape in ${path.basename(file)}`);
  }
  return parsed;
}

function runCodex(codex, homeDir, args, timeout = 10000) {
  try { return execFileSync(codex, ['mcp', ...args], { encoding: 'utf8', timeout, killSignal: 'SIGKILL', detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: homeDir, CODEX_HOME: path.join(homeDir, '.codex'), PATH: [path.dirname(codex), process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(':') } }); }
  catch (e) { if (e.pid && (e.signal || e.code === 'ETIMEDOUT')) { try { process.kill(-e.pid, 'SIGKILL'); } catch { /* already gone */ } } throw e; }
}
const MISSES = [60e3, 300e3, 1800e3];
const codexSeen = new Map();
function codexConnected(codex, homeDir, file) {
  if (!codex || !existsSync(file)) return false;
  const st = statSync(file), at = `${codex}|${st.mtimeMs}|${st.size}`, had = codexSeen.get(file); if (had?.at === at && had.until > Date.now()) return had.on;
  let on = false, until = Infinity, misses = 0;
  try { on = Boolean(JSON.parse(runCodex(codex, homeDir, ['get', SERVER_NAME, '--json'], 5000)).name); }
  catch (e) { if (e.signal || e.code === 'ETIMEDOUT') { on = Boolean(had?.on); misses = (had?.misses || 0) + 1; until = Date.now() + MISSES[Math.min(misses, MISSES.length) - 1]; } /* else: no such server, or Codex cannot read its settings */ }
  codexSeen.set(file, { at, on, until, misses }); return on;
}

export function clientById(id) {
  return MCP_CLIENTS.find((c) => c.id === id) || null;
}

export function connectStatus({ homeDir = os.homedir(), nodePath = process.execPath, mcpScript = '', codex = '' } = {}) {
  const q = (t) => `"${String(t).replace(/(["\\$`])/g, '\\$1')}"`;
  const all = MCP_CLIENTS.map((c) => {
    const configPath = path.join(homeDir, c.rel);
    const installed = c.kind === 'codex' ? Boolean(codex) : existsSync(configPath) || c.detect.some((r) => existsSync(path.join(homeDir, r)));
    let connected = false;
    try {
      if (existsSync(configPath)) {
        if (c.kind === 'codex') {
          connected = codexConnected(codex, homeDir, configPath);
        } else {
          const j = readJsonSafe(configPath);
          connected = Boolean(j?.mcpServers?.[SERVER_NAME]);
        }
      }
    } catch { connected = false; }
    const manual = c.id === 'claude-code'
      ? `claude mcp add grind -- ${q(nodePath)} ${q(mcpScript)}`
      : c.id === 'agy'
        ? `agy mcp add grind ${q(nodePath)} ${q(mcpScript)}`
        : c.id === 'codex'
          ? `codex mcp add grind -- ${q(nodePath)} ${q(mcpScript)}`
          : JSON.stringify({ mcpServers: { grind: { command: nodePath, args: [mcpScript] } } }, null, 2);
    return { id: c.id, name: c.name, installed, connected, configPath, manual, ...(c.retired ? { retired: true } : {}) };
  });
  return all.filter((c) => !c.retired || c.connected);
}

export function setClientConnection(clientId, connect, { homeDir = os.homedir(), nodePath = process.execPath, mcpScript, codex = '' } = {}) {
  const c = clientById(clientId);
  if (!c) return { ok: false, error: 'Unknown client.' };
  if (connect && c.retired) return { ok: false, error: `${c.name} no longer works on a personal Google plan. Connect Antigravity instead.` };
  if (connect && !mcpScript) return { ok: false, error: 'MCP server script path is missing.' };
  const configPath = path.join(homeDir, c.rel);
  try {
    if (c.kind === 'codex') {
      if (!codex) return { ok: false, error: 'Codex is not on this Mac. Install it first, then connect it here.' };
      mkdirSync(path.dirname(configPath), { recursive: true });
      try { runCodex(codex, homeDir, connect ? ['add', SERVER_NAME, '--', nodePath, mcpScript] : ['remove', SERVER_NAME]); } catch (e) {
        const said = String(e.stderr || '').trim().split('\n').filter(Boolean)[0] || (e.code === 'ETIMEDOUT' ? 'it did not answer' : 'it stopped');
        return { ok: false, error: `Codex could not change its settings: ${said.replace(/^Error: /i, '').slice(0, 180)}` };
      }
      codexSeen.delete(configPath);
      const now = codexConnected(codex, homeDir, configPath);
      return now === Boolean(connect) ? { ok: true, id: c.id, connected: now } : { ok: false, error: 'Codex did not keep the change. Open Codex once, then try again.' };
    }
    const j = readJsonSafe(configPath);
    if (connect) {
      const prev = j.mcpServers && typeof j.mcpServers === 'object' && !Array.isArray(j.mcpServers) ? j.mcpServers : {};
      j.mcpServers = { ...prev, [SERVER_NAME]: { command: nodePath, args: [mcpScript] } };
      writeAtomic(configPath, JSON.stringify(j, null, 2) + '\n');
    } else if (existsSync(configPath) && j.mcpServers && Object.hasOwn(j.mcpServers, SERVER_NAME)) {
      delete j.mcpServers[SERVER_NAME];
      writeAtomic(configPath, JSON.stringify(j, null, 2) + '\n');
    }
    return { ok: true, id: c.id, connected: connect };
  } catch (e) {
    return { ok: false, error: `Could not update ${c.name} config: ${String(e?.message || e).slice(0, 180)}` };
  }
}
