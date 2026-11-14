// Shape shared by every "new note" builder: properties for processFrontMatter plus a Markdown body.

export interface NewNote {
  props: Record<string, unknown>;
  body: string;
}

const PLAIN = /^[A-Za-z0-9][A-Za-z0-9 _.-]*$/;
const scalar = (v: unknown): string => {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = String(v ?? '');
  return PLAIN.test(s) && s !== 'true' && s !== 'false' && s !== 'null' ? s : JSON.stringify(s);
};

/** Minimal YAML frontmatter for templates and new notes: scalars and string lists. */
export function yamlFrontmatter(props: Record<string, unknown>): string {
  const lines = ['---'];
  for (const [k, v] of Object.entries(props)) {
    if (Array.isArray(v)) {
      if (v.length === 0) lines.push(`${k}: []`);
      else lines.push(`${k}:`, ...v.map((x) => `  - ${scalar(x)}`));
    } else {
      lines.push(`${k}: ${scalar(v)}`);
    }
  }
  lines.push('---', '');
  return lines.join('\n');
}

/** True when `path` is a file somewhere inside `folder` (not the folder itself). */
export const isInFolder = (path: string, folder: string): boolean => {
  const f = folder.replace(/\/+$/, '');
  return f !== '' && path.startsWith(`${f}/`);
};

/** A title made safe for a file name on every platform Obsidian runs on. */
export function safeFileName(title: string): string {
  const s = title.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return s || 'Untitled';
}

/** `## A\ncontent\n\n## B\n` from ordered [heading, content] pairs. */
export const sectionsBody = (sections: [string, string][]): string =>
  sections.map(([h, content]) => `## ${h}\n${content.trim() ? `${content.trim()}\n` : ''}`).join('\n');
