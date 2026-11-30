// Areas and what belongs to them. A project (or note) can sit in several areas: its `area` property holds one link
// or a list. An area can sit inside another: its `parent` property links the area above it. Pure logic; names are
// compared without regard to letter case, the way Obsidian resolves links.

import { parseWikiTarget, toWikiValue } from './links';
import { findSection } from './sections';
import { HEADINGS } from './types';

export const PARENT_PROP = 'parent';

const key = (s: string): string => s.trim().toLowerCase();

/** The area names in an `area` property: one link, a list of links, or nothing. Duplicates dropped. */
export function areaNames(value: unknown): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(value) ? value : [value]) {
    const name = parseWikiTarget(v);
    if (name && !out.some((x) => key(x) === key(name))) out.push(name);
  }
  return out;
}

/** What to store for a set of areas: empty text, one link, or a list of links. */
export const areaValue = (names: string[]): string | string[] =>
  names.length === 0 ? '' : names.length === 1 ? toWikiValue(names[0]) : names.map(toWikiValue);

/** The `area` property with one area switched on or off, the others kept in order. */
export function toggleArea(value: unknown, name: string, on: boolean): string | string[] {
  const names = areaNames(value);
  if (on && hasArea(names, name)) return areaValue(names);
  const rest = names.filter((n) => key(n) !== key(name));
  return areaValue(on ? [...rest, name] : rest);
}

/** True when `names` includes `name`. */
export const hasArea = (names: string[], name: string): boolean => names.some((n) => key(n) === key(name));

/** The areas above `name`, nearest first. Stops at a loop or a missing parent. */
export function ancestors(name: string, parentOf: (name: string) => string | null): string[] {
  const out: string[] = [];
  const seen = new Set([key(name)]);
  for (let p = parentOf(name); p && !seen.has(key(p)); p = parentOf(p)) {
    out.push(p);
    seen.add(key(p));
  }
  return out;
}

/** Every area below `name`, at any depth. */
export function descendants(name: string, all: string[], parentOf: (name: string) => string | null): string[] {
  return all.filter((a) => key(a) !== key(name) && ancestors(a, parentOf).some((p) => key(p) === key(name)));
}

/** True when making `parent` the parent of `child` would put an area inside itself. */
export const wouldLoop = (child: string, parent: string, parentOf: (name: string) => string | null): boolean =>
  key(child) === key(parent) || ancestors(parent, parentOf).some((p) => key(p) === key(child));

/**
 * For an item's areas, the one through which it reaches `area`: `area` itself when listed directly, otherwise the
 * listed sub-area. Null when the item is not in `area` or any area below it.
 */
export function reachedThrough(itemAreas: string[], area: string, parentOf: (name: string) => string | null): string | null {
  if (hasArea(itemAreas, area)) return area;
  for (const a of itemAreas) if (ancestors(a, parentOf).some((p) => key(p) === key(area))) return a;
  return null;
}

/** The block the plugin fills with the areas inside an area. */
export const SUBAREAS_BLOCK_MD = ['```clarity-subareas', '```'].join('\n');

/**
 * The area note with a Sub-areas section, added when an area gets its first area inside it. It goes just above
 * Bound projects (or at the end), and a note that has one is returned unchanged.
 */
export function ensureSubAreasSection(md: string): string {
  if (findSection(md, HEADINGS.subAreas)) return md;
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  const block = [`## ${HEADINGS.subAreas}`, ...SUBAREAS_BLOCK_MD.split('\n'), ''];
  const lines = md.split(eol);
  const at = findSection(md, HEADINGS.boundProjects)?.headingLine;
  if (at !== undefined) {
    lines.splice(at, 0, ...block);
    return lines.join(eol);
  }
  const base = md === '' || md.endsWith(eol) ? md : md + eol;
  return `${base}${base === '' || base.endsWith(eol + eol) ? '' : eol}${block.join(eol)}`;
}
