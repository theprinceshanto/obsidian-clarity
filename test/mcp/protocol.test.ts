/// <reference types="node" />
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { PROTOCOLS, handleLine, type ServerEnv } from '../../src/mcp/protocol';
import { TOOLS } from '../../src/mcp/tools';

let env: ServerEnv;

beforeEach(() => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-protocol-'));
  const pluginDir = path.join(root, '.obsidian/plugins/clarity');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'Notes'));
  fs.writeFileSync(path.join(root, 'Notes/Hello.md'), 'hello\n');
  env = { vaultRoot: root, pluginDir, cwd: root, today: () => '2026-11-30' };
});

afterEach(() => fs.rmSync(env.vaultRoot, { recursive: true, force: true }));

const send = (msg: unknown): unknown[] => handleLine(JSON.stringify(msg), env);

test('initialize answers with the asked version, or the newest one', () => {
  const [r] = send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) as { result: { protocolVersion: string; serverInfo: { name: string }; instructions: string } }[];
  expect(r.result.protocolVersion).toBe('2025-06-18');
  expect(r.result.serverInfo.name).toBe('clarity');
  expect(r.result.instructions).toContain('current_project');
  const [n] = send({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }) as { result: { protocolVersion: string } }[];
  expect(n.result.protocolVersion).toBe(PROTOCOLS[0]);
});

test('notifications get no reply; ping and unknown methods do', () => {
  expect(send({ jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual([]);
  expect(send({ jsonrpc: '2.0', id: 3, method: 'ping' })).toEqual([{ jsonrpc: '2.0', id: 3, result: {} }]);
  expect(send({ jsonrpc: '2.0', id: 4, method: 'nope' })).toEqual([{ jsonrpc: '2.0', id: 4, error: { code: -32601, message: 'Method not found: nope' } }]);
  expect(handleLine('{not json', env)).toEqual([{ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }]);
  expect(handleLine('   ', env)).toEqual([]);
});

test('tools/list lists every tool with a schema', () => {
  const [r] = send({ jsonrpc: '2.0', id: 5, method: 'tools/list' }) as { result: { tools: { name: string; inputSchema: { type: string } }[] } }[];
  expect(r.result.tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
  for (const t of r.result.tools) expect(t.inputSchema.type, t.name).toBe('object');
});

test('tools/call runs a tool; tool problems come back as an error result', () => {
  const [r] = send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'read_note', arguments: { path: 'Hello' } } }) as { result: { content: { text: string }[]; isError: boolean } }[];
  expect(r.result.isError).toBe(false);
  expect(r.result.content[0].text).toContain('hello');
  const [bad] = send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nope', arguments: {} } }) as { result: { isError: boolean } }[];
  expect(bad.result.isError).toBe(true);
});

test('unreadable settings come back as a tool error, not a crash', () => {
  fs.writeFileSync(path.join(env.pluginDir, 'data.json'), '{"aiHidden":[');
  const [r] = send({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'read_note', arguments: { path: 'Hello' } } }) as { result: { content: { text: string }[]; isError: boolean } }[];
  expect(r.result.isError).toBe(true);
  expect(r.result.content[0].text).toContain("settings can't be read");
});

test('a batch gets one reply per request', () => {
  const replies = handleLine(JSON.stringify([{ jsonrpc: '2.0', id: 9, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 10, method: 'ping' }]), env);
  expect(replies.map((r) => r.id)).toEqual([9, 10]);
});
