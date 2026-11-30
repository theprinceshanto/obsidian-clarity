// The actions a note is linked to. Typing one in the note header creates its file in the Actions folder when it
// is new, and links the note there; nothing is stored on the note itself.

import type { App, TFile } from 'obsidian';
import { addLinkedNote, newActionNote } from '../core/actions';
import { makeId } from '../core/cards';
import type { ClaritySettings } from '../core/config';
import { toDateKey } from '../core/dates';
import { safeFileName, yamlFrontmatter } from '../core/notes';
import { removeSectionLink } from '../core/project-links';
import { HEADINGS } from '../core/types';
import { headingsLinking, linkMatcher } from './note-projects';
import { createNote, editBody, filesOfType } from './vault-io';

export const actionFiles = (app: App, s: ClaritySettings): TFile[] =>
  filesOfType(app, 'action', s.templatesFolder).sort((a, b) => a.basename.localeCompare(b.basename));

export const linkedActions = (app: App, s: ClaritySettings, note: TFile): TFile[] =>
  actionFiles(app, s).filter((a) => headingsLinking(app, a, note).has(HEADINGS.linkedNotes.toLowerCase()));

/** Links the note in the action called `name`, creating that action first when there is none. */
export async function addAction(app: App, s: ClaritySettings, name: string, note: TFile): Promise<TFile> {
  const wanted = safeFileName(name).toLowerCase();
  let action = actionFiles(app, s).find((f) => f.basename.toLowerCase() === wanted);
  if (!action) {
    const n = newActionNote(makeId(new Date(), Math.random), toDateKey(new Date()));
    action = await createNote(app, s.actionsFolder, name, yamlFrontmatter(n.props), n.body);
  }
  const file = action;
  await editBody(app, file, (md) => addLinkedNote(md, app.metadataCache.fileToLinktext(note, file.path, true)));
  return file;
}

export async function removeAction(app: App, action: TFile, note: TFile): Promise<void> {
  await editBody(app, action, (md) => removeSectionLink(md, HEADINGS.linkedNotes, linkMatcher(app, action, note)));
}
