// Knowledge cards: insight, idea, reference. Link lines: `- [[Target]] · direction · reason`.

import { parseWikiTarget } from './links';
import { sectionsBody, type NewNote } from './notes';
import { sectionLines } from './sections';
import { HEADINGS, LINK_DIRECTIONS, type CardLink, type CardStatus, type CardType, type LinkDirection } from './types';

export const IDEA_FORMATS = ['newsletter', 'thread', 'video', 'post', 'none'] as const;
export const REFERENCE_CATEGORIES = ['framework', 'template', 'bookmark', 'checklist', 'tool', 'definition', 'other'] as const;

const SEP = ' · ';
const LINK_LINE = /^\s*[-*+]\s+(\[\[[^\]]+\]\])(.*)$/;

export const linkSectionFor = (type: CardType): string | null =>
  type === 'insight' ? HEADINGS.links : type === 'idea' ? HEADINGS.sourceConnections : null;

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
  const heading = linkSectionFor(type);
  if (!heading) return [];
  return sectionLines(md, heading)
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
  const dates = { tags: [] as string[], created: todayKey, updated: todayKey };
  if (type === 'insight') {
    return {
      props: { ...base, status: 'raw', ...dates },
      body: sectionsBody([['Preview', input.body], ['Possible use', ''], [HEADINGS.links, '']]),
    };
  }
  if (type === 'idea') {
    return {
      props: { ...base, status: 'raw', format: input.format || 'none', ...dates },
      body: sectionsBody([['Idea', input.body], ['Context', ''], [HEADINGS.sourceConnections, ''], ['Possible outputs', '']]),
    };
  }
  return {
    props: { ...base, category: input.category || 'other', ...dates },
    body: sectionsBody([['Content', input.body]]),
  };
}
