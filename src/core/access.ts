// What the AI connection (Claude, Codex) may see. A note is hidden when the "Hidden from AI" setting lists it or a
// folder above it, or when its own `ai-hidden` property is set. Hidden applies to the AI only: Obsidian is unchanged.
// Pure path and text logic; no Obsidian or Node imports.

export const AI_HIDDEN_PROP = 'ai-hidden';

/** Shown in place of a link to a hidden note, so the AI never sees its name. */
export const HIDDEN_LINK = '[[hidden note]]';

/** A vault-relative path with forward slashes, or null when it leaves the vault or points into a dot folder. */
export function cleanVaultPath(input: string): string | null {
  const p = input.trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+|\/+$/g, '');
  if (!p || /^[a-zA-Z]:/.test(p)) return null;
  if (p.split('/').some((part) => part === '' || part === '..' || part.startsWith('.'))) return null;
  return p;
}

/** Entries of the "Hidden from AI" setting: one per line, duplicates and unusable lines dropped. */
export function parseHiddenList(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const p = cleanVaultPath(line);
    if (p && !out.some((x) => x.toLowerCase() === p.toLowerCase())) out.push(p);
  }
  return out;
}

const stem = (p: string): string => p.toLowerCase().replace(/\.md$/, '');

/** True when the setting lists this note, or a folder it sits in. ".md" and letter case do not matter. */
export const hiddenByList = (path: string, hidden: readonly string[]): boolean => {
  const p = stem(path);
  return hidden.some((h) => {
    const e = stem(h);
    return e !== '' && (p === e || p.startsWith(`${e}/`));
  });
};

export const isTruthyFlag = (v: unknown): boolean => v === true || /^(true|yes|1)$/i.test(String(v ?? '').trim());

/** Top-level `key: value` pairs of a note's frontmatter, quotes removed. Enough for flags and Clarity properties. */
export function frontmatter(md: string): Record<string, string> {
  const m = /^﻿?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(md);
  const out: Record<string, string> = {};
  if (!m?.[1]) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):[ \t]*(.*?)[ \t]*$/.exec(line);
    if (kv) out[kv[1]] = kv[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

/** The note without its frontmatter. */
export const stripFrontmatter = (md: string): string => md.replace(/^﻿?---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/, '');

export const hiddenByProperty = (md: string): boolean => isTruthyFlag(frontmatter(md)[AI_HIDDEN_PROP]);

/** Link targets in a note: `[[target|alias]]`, `![[target]]` and `[label](target.md)`. */
export function linkTargets(md: string): string[] {
  const out: string[] = [];
  for (const m of md.matchAll(/!?\[\[([^\]|#]*)[^\]]*\]\]/g)) if (m[1].trim()) out.push(m[1].trim());
  for (const m of md.matchAll(/!?\[[^\]]*\]\(<?([^)>#]+?\.md)(?:#[^)>]*)?>?\)/g)) out.push(decodePath(m[1].trim()));
  return out;
}

const decodePath = (p: string): string => {
  try { return decodeURIComponent(p); } catch { return p; }
};

/** The note with every link to a hidden note replaced, so neither its name nor its alias reaches the AI. */
export function maskHiddenLinks(md: string, isHiddenTarget: (target: string) => boolean): string {
  return md
    .replace(/!?\[\[([^\]|#]*)[^\]]*\]\]/g, (all, target: string) => (target.trim() && isHiddenTarget(target.trim()) ? HIDDEN_LINK : all))
    .replace(/!?\[[^\]]*\]\(<?([^)>#]+?\.md)(?:#[^)>]*)?>?\)/g, (all, target: string) => (isHiddenTarget(decodePath(target.trim())) ? 'hidden note' : all));
}

/** The commands that register the server with Claude Code and Codex. */
export function setupCommands(serverPath: string): { claude: string; codex: string; codexToml: string } {
  const p = serverPath.replace(/\\/g, '/');
  return {
    claude: `claude mcp add --scope user clarity -- node "${p}"`,
    codex: `codex mcp add clarity -- node "${p}"`,
    codexToml: `[mcp_servers.clarity]\ncommand = "node"\nargs = ["${p}"]`,
  };
}
