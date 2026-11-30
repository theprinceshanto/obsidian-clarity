// An action note gathers the notes it came from: each is linked under "Linked notes".

import type { NewNote } from './notes';
import { sectionHasLink } from './project-links';
import { appendToSection } from './sections';
import { HEADINGS } from './types';

export const newActionNote = (id: string, today: string): NewNote => ({
  props: { clarity: 'action', id, created: today },
  body: `## ${HEADINGS.linkedNotes}\n`,
});

/** The action note with `- [[linktext]]` added, unchanged when it already links there. */
export const addLinkedNote = (md: string, linktext: string): string =>
  (sectionHasLink(md, HEADINGS.linkedNotes, linktext) ? md : appendToSection(md, HEADINGS.linkedNotes, [`- [[${linktext}]]`]));
