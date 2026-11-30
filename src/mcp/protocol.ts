/// <reference types="node" />
// The MCP protocol: one JSON-RPC message in, at most one reply out. Kept apart from stdin/stdout (server.ts) so the
// handshake, tool listing and tool calls can be tested directly.

import { toDateKey } from '../core/dates';
import { SERVER_INSTRUCTIONS, TOOLS, runTool } from './tools';
import { ToolError, VaultAccess } from './vault';

export const VERSION = '0.1.0';
export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

type Id = string | number | null;
export interface Message { jsonrpc?: string; id?: Id; method?: string; params?: Record<string, unknown> }
export interface Reply { jsonrpc: '2.0'; id: Id; result?: unknown; error?: { code: number; message: string } }

export interface ServerEnv {
  vaultRoot: string;
  pluginDir: string;
  /** The folder the client started the server in. */
  cwd: string;
  /** Today's date key; the clock by default. */
  today?: () => string;
}

const ok = (id: Id, result: unknown): Reply => ({ jsonrpc: '2.0', id, result });
const err = (id: Id, code: number, message: string): Reply => ({ jsonrpc: '2.0', id, error: { code, message } });

/** The reply to one message, or null for a notification (which gets none). */
export function handleMessage(msg: Message, env: ServerEnv): Reply | null {
  const isRequest = msg.id !== undefined && msg.id !== null;
  const id = msg.id ?? null;
  try {
    switch (msg.method) {
      case 'initialize': {
        const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '';
        return ok(id, {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'clarity', title: 'Clarity (Obsidian)', version: VERSION },
          instructions: SERVER_INSTRUCTIONS,
        });
      }
      case 'ping':
        return isRequest ? ok(id, {}) : null;
      case 'tools/list':
        return ok(id, { tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, ...(annotations ? { annotations } : {}) })) });
      case 'tools/call': {
        const name = String(msg.params?.name ?? '');
        const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
        let text: string;
        let isError: boolean;
        try {
          // Settings and notes are read afresh for every call, so changes in Obsidian apply straight away.
          const vault = VaultAccess.load(env.vaultRoot, env.pluginDir);
          ({ text, isError } = runTool(name, args, { vault, cwd: env.cwd, today: (env.today ?? (() => toDateKey(new Date())))() }));
        } catch (e) {
          if (!(e instanceof ToolError)) throw e;
          text = e.message;
          isError = true;
        }
        return ok(id, { content: [{ type: 'text', text }], isError });
      }
      default:
        return isRequest ? err(id, -32601, `Method not found: ${msg.method}`) : null;
    }
  } catch (e) {
    return isRequest ? err(id, -32603, e instanceof Error ? e.message : String(e)) : null;
  }
}

/** The replies to one line of input: a message or a batch. Unreadable JSON gets a parse error. */
export function handleLine(line: string, env: ServerEnv): Reply[] {
  if (!line.trim()) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(line); } catch { return [err(null, -32700, 'Parse error')]; }
  return (Array.isArray(parsed) ? parsed : [parsed])
    .map((m) => handleMessage((m ?? {}) as Message, env))
    .filter((r): r is Reply => r !== null);
}
