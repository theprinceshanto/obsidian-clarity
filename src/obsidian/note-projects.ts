// Which notes belong to a project. A note belongs when the project links to it under "Research & ideas" or
// "Outputs"; nothing is stored on the note itself.

import type { App, TFile } from 'obsidian';
import { SLOT_HEADING, removeNoteLink, type ProjectSlot } from '../core/project-links';
import { editBody } from './vault-io';

export const SLOTS: ProjectSlot[] = ['research', 'outputs'];

const targetOf = (app: App, link: string, from: TFile): TFile | null => app.metadataCache.getFirstLinkpathDest(link.split('#')[0].split('|')[0], from.path);

/** The level-2 headings (lower case) under which `source` links to a note, read from the metadata cache. */
export function headingsLinking(app: App, source: TFile, note: TFile): Set<string> {
  const cache = app.metadataCache.getFileCache(source);
  const sections = (cache?.headings ?? []).filter((h) => h.level === 2);
  const found = new Set<string>();
  for (const l of [...(cache?.links ?? []), ...(cache?.embeds ?? [])]) {
    if (targetOf(app, l.link, source) !== note) continue;
    const heading = sections.filter((h) => h.position.start.line < l.position.start.line).pop()?.heading.trim().toLowerCase();
    if (heading) found.add(heading);
  }
  return found;
}

/** The sections of a project that link to a note. */
export function linkedSlots(app: App, project: TFile, note: TFile): ProjectSlot[] {
  const found = headingsLinking(app, project, note);
  return SLOTS.filter((s) => found.has(SLOT_HEADING[s].toLowerCase()));
}

/** Says whether a link target written in `source` means `note`. */
export const linkMatcher = (app: App, source: TFile, note: TFile) => (target: string): boolean => {
  let path = target;
  try { path = decodeURIComponent(target); } catch { /* not an encoded path */ }
  return targetOf(app, path, source) === note;
};

/** Takes a note's links out of the given sections of a project. */
export async function unlinkNote(app: App, project: TFile, note: TFile, slots: ProjectSlot[]): Promise<void> {
  const isNote = linkMatcher(app, project, note);
  await editBody(app, project, (md) => slots.reduce((text, slot) => removeNoteLink(text, slot, isNote), md));
}
