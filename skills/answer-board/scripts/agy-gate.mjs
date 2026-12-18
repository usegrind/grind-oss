import { pathToFileURL } from 'node:url';

export function gate(raw, board) {
  try {
    const t = JSON.parse(raw).toolCall;
    if (board && t?.name === 'call_mcp_tool' && t.args?.ServerName === 'grind' && /^grind_[a-z_]+$/.test(String(t.args?.ToolName))) return { decision: 'allow' };
  } catch { /* refused below */ }
  return { decision: 'deny', reason: 'In Grind you can only use the grind tools.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let raw = ''; for await (const d of process.stdin) raw += d;
  process.stdout.write(JSON.stringify(gate(raw, process.argv.includes('--board'))));
}
