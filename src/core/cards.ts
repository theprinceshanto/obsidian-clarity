// Knowledge cards: insight, idea, reference. Link lines: `- [[Target]] · direction · reason`.

import { parseWikiTarget } from './links';
import { sectionsBody, type NewNote } from './notes';
import { findSection, sectionLines } from './sections';
import { HEADINGS, LINK_DIRECTIONS, type CardLink, type CardStatus, type CardType, type LinkDirection } from './types';

export const IDEA_FORMATS = ['newsletter', 'thread', 'video', 'post', 'none'] as const;
export const REFERENCE_CATEGORIES = ['framework', 'template', 'bookmark', 'checklist', 'tool', 'definition', 'other'] as const;

const SEP = ' · ';
const LINK_LINE = /^\s*[-*+]\s+(\[\[[^\]]+\]\])(.*)$/;

/** The block the plugin fills with notes that link to this card. */
export const BACKLINKS_BLOCK_MD = ['```clarity-backlinks', '```'].join('\n');

/** Insights keep their links under "Connections"; notes made before that rename used "Links". */
const LEGACY_INSIGHT_LINKS = HEADINGS.links;

/**
 * The section a card's link lines live in. Pass the note's text so an older insight that only has a
 * "Links" section keeps using it instead of growing a second one.
 */
export function linkSectionFor(type: CardType, md?: string): string | null {
  if (type === 'idea') return HEADINGS.sourceConnections;
  if (type !== 'insight') return null;
  if (md !== undefined && !findSection(md, HEADINGS.connections) && findSection(md, LEGACY_INSIGHT_LINKS)) return LEGACY_INSIGHT_LINKS;
  return HEADINGS.connections;
}

export const formatLinkLine = (l: CardLink): string => `- [[${l.target}]]${SEP}${l.direction}${SEP}${l.reason}`;

export function parseLinkLine(text: string): CardLink | null {
  const m = LINK_LINE.exec(text);
  if (!m) return null;
  const target = parseWikiTarget(m[1]);
  if (!target) return null;
  const parts = m[2].split(SEP);
  const dir = (parts[1] ?? '').trim();
  const direction: LinkDirection = (LINK_DIRECTIONS as string[]).includes(dir) ? (dir as LinkDirection) : 'none';
  return { target, direction, reason: parts.slice(2).join(SEP).trim() };
}

export function cardLinks(md: string, type: CardType): CardLink[] {
  const headings = type === 'insight' ? [HEADINGS.connections, LEGACY_INSIGHT_LINKS] : type === 'idea' ? [HEADINGS.sourceConnections] : [];
  return headings
    .flatMap((h) => sectionLines(md, h))
    .map((l) => parseLinkLine(l.text))
    .filter((l): l is CardLink => l !== null);
}

/** Insights and ideas start raw and become linked once they have a link. They never go back to raw. */
export function statusAfterLinks(type: CardType, current: string | undefined, linkCount: number): CardStatus | undefined {
  if (type === 'reference') return undefined;
  if (current === 'linked' || linkCount > 0) return 'linked';
  return 'raw';
}

export function makeId(now: Date, random: () => number): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  const suffix = Math.floor(random() * 36 ** 4).toString(36).padStart(4, '0').slice(-4);
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${suffix}`;
}

export function newCardNote(
  type: CardType,
  input: { title: string; body: string; format?: string; category?: string },
  id: string,
  todayKey: string,
): NewNote {
  const base = { clarity: type, id };
  const dates = { created: todayKey, updated: todayKey };
  if (type === 'insight') {
    return {
      props: { ...base, status: 'raw', ...dates },
      body: sectionsBody([[HEADINGS.explanation, input.body], ['Possible use', ''], [HEADINGS.connections, ''], [HEADINGS.backlinks, BACKLINKS_BLOCK_MD]]),
    };
  }
  if (type === 'idea') {
    return {
      props: { ...base, status: 'raw', format: input.format || 'none', ...dates },
      body: sectionsBody([[HEADINGS.description, input.body], ['Context', ''], [HEADINGS.possibleOutput, ''], [HEADINGS.sourceConnections, ''], [HEADINGS.backlinks, BACKLINKS_BLOCK_MD]]),
    };
  }
  return {
    props: { ...base, category: input.category || 'other', ...dates },
    // A reference is free-form: no headings, just whatever you write in it.
    body: input.body.trim() ? `${input.body.trim()}\n` : '',
  };
}
