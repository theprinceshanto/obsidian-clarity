// Thin helpers over the Obsidian vault. All body edits go through vault.process, all property edits
// through processFrontMatter, so Obsidian handles atomic writes and the metadata cache.

import { normalizePath, TFile, type App } from 'obsidian';
import { toDateKey } from '../core/dates';
import { parseWikiTarget } from '../core/links';
import { isInFolder, safeFileName } from '../core/notes';
import type { ClarityType } from '../core/types';

export async function ensureFolder(app: App, path: string): Promise<void> {
  const parts = normalizePath(path).split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!app.vault.getAbstractFileByPath(current)) await app.vault.createFolder(current);
  }
}

const parentOf = (path: string): string => path.split('/').slice(0, -1).join('/');

export async function createIfMissing(app: App, path: string, content: string): Promise<{ file: TFile; created: boolean }> {
  const p = normalizePath(path);
  const existing = app.vault.getAbstractFileByPath(p);
  if (existing instanceof TFile) return { file: existing, created: false };
  const parent = parentOf(p);
  if (parent) await ensureFolder(app, parent);
  return { file: await app.vault.create(p, content), created: true };
}

export async function editBody(app: App, file: TFile, fn: (md: string) => string): Promise<void> {
  await app.vault.process(file, fn);
}

export async function setProps(app: App, file: TFile, fn: (fm: Record<string, unknown>) => void, touch = true): Promise<void> {
  await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
    fn(fm);
    if (touch && 'updated' in fm) fm.updated = toDateKey(new Date());
  });
}

export const propsOf = (app: App, file: TFile): Record<string, unknown> => app.metadataCache.getFileCache(file)?.frontmatter ?? {};

export const typeOf = (app: App, file: TFile): ClarityType | undefined => propsOf(app, file).clarity as ClarityType | undefined;

/** Notes with `clarity: <type>`, leaving out the templates folder (templates carry the same properties). */
export const filesOfType = (app: App, type: ClarityType, templatesFolder: string): TFile[] =>
  app.vault.getMarkdownFiles().filter((f) => typeOf(app, f) === type && !isInFolder(f.path, normalizePath(templatesFolder)));

/**
 * Notes that work like a project: projects, and areas promoted from a project (which keep their research log,
 * next actions and outputs). They get the research styling, the Research entry button and the Project pill.
 */
export const isWorkNote = (app: App, file: TFile): boolean => {
  const t = typeOf(app, file);
  return t === 'project' || (t === 'area' && !!propsOf(app, file).promoted);
};

export const workNotes = (app: App, templatesFolder: string): TFile[] =>
  [...filesOfType(app, 'project', templatesFolder), ...filesOfType(app, 'area', templatesFolder).filter((f) => !!propsOf(app, f).promoted)];

export function resolveLink(app: App, value: unknown, from: string): TFile | null {
  const target = parseWikiTarget(value);
  return target ? app.metadataCache.getFirstLinkpathDest(target, from) : null;
}

/** A free path for a new note in `folder`, appending " 2", " 3"… when the name is taken. */
export function uniquePath(app: App, folder: string, title: string): string {
  const base = safeFileName(title);
  let n = 1;
  let path = normalizePath(`${folder}/${base}.md`);
  while (app.vault.getAbstractFileByPath(path)) {
    n++;
    path = normalizePath(`${folder}/${base} ${n}.md`);
  }
  return path;
}

/** Creates a note with frontmatter properties and a body, then returns it. */
export async function createNote(app: App, folder: string, title: string, frontmatter: string, body: string): Promise<TFile> {
  await ensureFolder(app, folder);
  return app.vault.create(uniquePath(app, folder, title), frontmatter + body);
}
