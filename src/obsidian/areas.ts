// The area tree as Obsidian sees it: area notes, their `parent` links, and which projects and notes sit in each.

import type { App, TFile } from 'obsidian';
import { PARENT_PROP, areaNames, descendants, reachedThrough, wouldLoop } from '../core/areas';
import { parseWikiTarget } from '../core/links';
import { filesOfType, propsOf } from './vault-io';

const base = (name: string): string => name.split('/').pop()!.trim();

export interface AreaIndex {
  /** Every area note, by name. */
  areas: TFile[];
  file: (name: string) => TFile | null;
  /** The area's parent area name, or null at the top. */
  parentOf: (name: string) => string | null;
  childrenOf: (area: TFile) => TFile[];
  /** Areas the item lists in its `area` property that exist as area notes. */
  areasOf: (item: TFile) => string[];
  /** The area through which `item` belongs to `area` (itself or a sub-area), or null. */
  reached: (item: TFile, area: TFile) => string | null;
  /** True when `parent` may become the parent of `child` without a loop. */
  canNest: (child: TFile, parent: TFile) => boolean;
  /** Every area below `area`, at any depth. */
  below: (area: TFile) => TFile[];
}

export function areaIndex(app: App, templatesFolder: string): AreaIndex {
  const areas = filesOfType(app, 'area', templatesFolder).sort((a, b) => a.basename.localeCompare(b.basename));
  const byName = new Map(areas.map((a) => [a.basename.toLowerCase(), a]));
  const file = (name: string): TFile | null => byName.get(base(name).toLowerCase()) ?? null;
  const parentOf = (name: string): string | null => {
    const a = file(name);
    const p = a ? parseWikiTarget(propsOf(app, a)[PARENT_PROP]) : null;
    return p ? (file(p)?.basename ?? null) : null;
  };
  const names = areas.map((a) => a.basename);
  const areasOf = (item: TFile): string[] => areaNames(propsOf(app, item).area).map(base).filter((n) => !!file(n));
  return {
    areas,
    file,
    parentOf,
    childrenOf: (area) => areas.filter((a) => parentOf(a.basename) === area.basename),
    areasOf,
    reached: (item, area) => reachedThrough(areasOf(item), area.basename, parentOf),
    canNest: (child, parent) => !wouldLoop(child.basename, parent.basename, parentOf),
    below: (area) => descendants(area.basename, names, parentOf).map((n) => file(n)!).filter(Boolean),
  };
}
