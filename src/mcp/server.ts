/// <reference types="node" />
// Clarity's MCP server for Claude Code, Codex and other MCP clients. It speaks JSON-RPC over stdin/stdout, one
// message per line, and works on the vault files directly, so Obsidian does not need to be open.
//
// The plugin writes this file to its own folder: <vault>/.obsidian/plugins/clarity/mcp-server.js. The vault is
// three folders up, or wherever --vault points.

import * as path from 'node:path';
import * as readline from 'node:readline';
import { toDateKey } from '../core/dates';
import { SERVER_INSTRUCTIONS, TOOLS, runTool } from './tools';
import { VaultAccess } from './vault';

const VERSION = '0.1.0';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const pluginDir = __dirname;
const flag = process.argv.indexOf('--vault');
const vaultRoot = path.resolve(flag > 0 && process.argv[flag + 1] ? process.argv[flag + 1] : path.join(pluginDir, '..', '..', '..'));

type Id = string | number | null;
interface Message { jsonrpc?: string; id?: Id; method?: string; params?: Record<string, unknown> }

const send = (msg: unknown): void => { process.stdout.write(`${JSON.stringify(msg)}\n`); };
const reply = (id: Id, result: unknown): void => send({ jsonrpc: '2.0', id, result });
const fail = (id: Id, code: number, message: string): void => send({ jsonrpc: '2.0', id, error: { code, message } });

function handle(msg: Message): void {
  const isRequest = msg.id !== undefined && msg.id !== null;
  const id = msg.id ?? null;
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '';
      reply(id, {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'clarity', title: 'Clarity (Obsidian)', version: VERSION },
        instructions: SERVER_INSTRUCTIONS,
      });
      return;
    }
    case 'ping':
      reply(id, {});
      return;
    case 'tools/list':
      reply(id, { tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, ...(annotations ? { annotations } : {}) })) });
      return;
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      // Settings and notes are read afresh for every call, so changes in Obsidian apply straight away.
      const vault = VaultAccess.load(vaultRoot, pluginDir);
      const out = runTool(name, args, { vault, cwd: process.cwd(), today: toDateKey(new Date()) });
      reply(id, { content: [{ type: 'text', text: out.text }], isError: out.isError });
      return;
    }
    default:
      if (isRequest) fail(id, -32601, `Method not found: ${msg.method}`);
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let parsed: unknown;
  try { parsed = JSON.parse(line); } catch { fail(null, -32700, 'Parse error'); return; }
  for (const msg of Array.isArray(parsed) ? parsed : [parsed]) {
    try { handle(msg as Message); } catch (e) {
      const m = msg as Message;
      if (m.id !== undefined && m.id !== null) fail(m.id, -32603, e instanceof Error ? e.message : String(e));
    }
  }
});

process.stderr.write(`Clarity MCP server ${VERSION} for ${vaultRoot}\n`);
