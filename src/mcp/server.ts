/// <reference types="node" />
// Clarity's MCP server for Claude Code, Codex and other MCP clients. It speaks JSON-RPC over stdin/stdout, one
// message per line, and works on the vault files directly, so Obsidian does not need to be open.
//
// The plugin writes this file to its own folder: <vault>/.obsidian/plugins/clarity/mcp-server.js. The vault is
// three folders up, or wherever --vault points. The protocol itself lives in protocol.ts.

import * as path from 'node:path';
import * as readline from 'node:readline';
import { VERSION, handleLine } from './protocol';

const pluginDir = __dirname;
const flag = process.argv.indexOf('--vault');
const vaultRoot = path.resolve(flag > 0 && process.argv[flag + 1] ? process.argv[flag + 1] : path.join(pluginDir, '..', '..', '..'));
const env = { vaultRoot, pluginDir, cwd: process.cwd() };

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  for (const reply of handleLine(line, env)) process.stdout.write(`${JSON.stringify(reply)}\n`);
});

process.stderr.write(`Clarity MCP server ${VERSION} for ${vaultRoot}\n`);
