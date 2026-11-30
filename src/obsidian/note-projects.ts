// Which notes belong to a project. A note belongs when the project links to it under "Research & ideas" or
// "Outputs"; nothing is stored on the note itself.

import type { App, TFile } from 'obsidian';
import { SLOT_HEADING, removeNoteLink, type ProjectSlot } from '../core/project-links';
import { editBody } from './vault-io';

export const SLOTS: ProjectSlot[] = ['research', 'outputs'];

const targetOf = (app: App, link: string, from: TFile): TFile | null => app.metadataCache.getFirstLinkpathDest(link.split('#')[0].split('|')[0], from.path);

/** The sections of a project that link to a note, read from the metadata cache. */
export function linkedSlots(app: App, project: TFile, note: TFile): ProjectSlot[] {
  const cache = app.metadataCache.getFileCache(project);
  const sections = (cache?.headings ?? []).filter((h) => h.level === 2);
  const found = new Set<string>();
  for (const l of [...(cache?.links ?? []), ...(cache?.embeds ?? [])]) {
    if (targetOf(app, l.link, project) !== note) continue;
    const heading = sections.filter((h) => h.position.start.line < l.position.start.line).pop()?.heading.trim().toLowerCase();
    if (heading) found.add(heading);
  }
  return SLOTS.filter((s) => found.has(SLOT_HEADING[s].toLowerCase()));
}

/** Takes a note's links out of the given sections of a project. */
export async function unlinkNote(app: App, project: TFile, note: TFile, slots: ProjectSlot[]): Promise<void> {
  const isNote = (target: string): boolean => {
    let path = target;
    try { path = decodeURIComponent(target); } catch { /* not an encoded path */ }
    return targetOf(app, path, project) === note;
  };
  await editBody(app, project, (md) => slots.reduce((text, slot) => removeNoteLink(text, slot, isNote), md));
}
