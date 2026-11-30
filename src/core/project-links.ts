// Adds a note's link to a project: under today's entry in "Research & ideas", or in "Outputs".

import { insertResearchEntry, researchEntries } from './research';
import { appendToSection, findSection, sectionLines } from './sections';
import { HEADINGS } from './types';

export type ProjectSlot = 'research' | 'outputs';

export const SLOT_HEADING: Record<ProjectSlot, string> = { research: HEADINGS.research, outputs: HEADINGS.outputs };

const EMPTY_BULLET = /^\s*[-*+]\s*$/;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when the section already links to `linktext` (with or without an alias or heading part). */
export const slotHasLink = (md: string, slot: ProjectSlot, linktext: string): boolean => sectionHasLink(md, SLOT_HEADING[slot], linktext);

export function sectionHasLink(md: string, heading: string, linktext: string): boolean {
  const re = new RegExp(`\\[\\[${escape(linktext)}(?:[#|][^\\]]*)?\\]\\]`, 'i');
  return sectionLines(md, heading).some((l) => re.test(l.text));
}

/**
 * The project note with `- [[linktext]]` added to the section. Research links go in today's dated entry, which is
 * created when missing. A section that already has the link is returned unchanged.
 */
export function addNoteLink(md: string, slot: ProjectSlot, linktext: string, today: string): string {
  if (slotHasLink(md, slot, linktext)) return md;
  const bullet = `- [[${linktext}]]`;
  if (slot === 'outputs') return appendToSection(md, HEADINGS.outputs, [bullet]);

  const withEntry = insertResearchEntry(md, today).md;
  const entry = researchEntries(withEntry).find((e) => e.date === today);
  if (!entry) return md;
  const eol = withEntry.includes('\r\n') ? '\r\n' : '\n';
  const lines = withEntry.split(eol);
  // Fill the empty bullet a new entry starts with; otherwise add below the entry's last line.
  if (entry.endLine > entry.headingLine && EMPTY_BULLET.test(lines[entry.endLine])) lines[entry.endLine] = bullet;
  else lines.splice(entry.endLine + 1, 0, bullet);
  return lines.join(eol);
}

const WIKI_LINK = /!?\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;
const MD_LINK = /!?\[([^\]]*)\]\(<?([^)>#]*)(?:#[^)>]*)?>?\)/g;
/** What is left of a line that held only a link: indentation, a list marker, a checkbox. */
const NOTHING_LEFT = /^\s*(?:[-*+]|\d+[.)])?\s*(?:\[[ xX]\])?\s*$/;

export const removeNoteLink = (md: string, slot: ProjectSlot, isNote: (target: string) => boolean): string => removeSectionLink(md, SLOT_HEADING[slot], isNote);

/**
 * The note without its links to one note in a section. `isNote` says whether a link target means that note.
 * A line holding only the link is removed; a line with other text keeps it, with the link turned into plain words.
 */
export function removeSectionLink(md: string, heading: string, isNote: (target: string) => boolean): string {
  const section = findSection(md, heading);
  if (!section) return md;
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  const lines = md.split(eol);
  // Bottom-up, so removing a line does not move the ones still to be checked.
  for (let i = section.end - 1; i >= section.start; i--) {
    let found = false;
    const swap = (text: (hit: string) => string): string => lines[i]
      .replace(WIKI_LINK, (all: string, target: string, alias?: string) => (isNote(target.trim()) ? ((found = true), text(alias || target)) : all))
      .replace(MD_LINK, (all: string, label: string, target: string) => (isNote(target.trim()) ? ((found = true), text(label)) : all));
    const bare = swap(() => '');
    if (!found) continue;
    if (!NOTHING_LEFT.test(bare)) { lines[i] = swap((name) => name); continue; }
    // A dated research entry keeps an empty bullet rather than being left with a heading alone.
    const alone = /^###\s/.test(lines[i - 1] ?? '') && (lines[i + 1] ?? '').trim().match(/^(#{1,3}\s.*)?$/) !== null;
    if (alone) lines[i] = '- ';
    else lines.splice(i, 1);
  }
  return lines.join(eol);
}
