// Puts the Clarity MCP server next to the plugin so Claude Code and Codex can start it, and answers where it is.
// Desktop only: phones cannot run it.

import { FileSystemAdapter, Platform, normalizePath } from 'obsidian';
import serverSource from 'virtual:mcp-server';
import type ClarityPlugin from '../main';

export const SERVER_FILE = 'mcp-server.js';

const pluginDir = (plugin: ClarityPlugin): string =>
  normalizePath(plugin.manifest.dir ?? `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`);

/** Writes the server file when it is missing or out of date. Leaves it untouched otherwise, so sync stays quiet. */
export async function installServer(plugin: ClarityPlugin): Promise<void> {
  if (!Platform.isDesktopApp) return;
  const adapter = plugin.app.vault.adapter;
  const file = `${pluginDir(plugin)}/${SERVER_FILE}`;
  const current = (await adapter.exists(file)) ? await adapter.read(file) : '';
  if (current !== serverSource) await adapter.write(file, serverSource);
}

/** The server's full path on disk, or null where the vault is not a plain folder (such as on a phone). */
export function serverPath(plugin: ClarityPlugin): string | null {
  const adapter = plugin.app.vault.adapter;
  if (!(adapter instanceof FileSystemAdapter)) return null;
  return `${adapter.getBasePath().replace(/\\/g, '/')}/${pluginDir(plugin)}/${SERVER_FILE}`;
}
