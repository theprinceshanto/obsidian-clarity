import { describe, expect, test } from 'vitest';
import { ancestors, ensureSubAreasSection, areaNames, areaValue, descendants, reachedThrough, toggleArea, wouldLoop } from '../../src/core/areas';
import { frontmatterList } from '../../src/core/access';

describe('several areas', () => {
  test('reads one link, a list, or nothing', () => {
    expect(areaNames('[[Workshop]]')).toEqual(['Workshop']);
    expect(areaNames(['[[Workshop]]', '[[Venture|v]]', '[[workshop]]', ''])).toEqual(['Workshop', 'Venture']);
    expect(areaNames('')).toEqual([]);
    expect(areaNames(undefined)).toEqual([]);
  });

  test('stores text for one, a list for several', () => {
    expect(areaValue([])).toBe('');
    expect(areaValue(['A'])).toBe('[[A]]');
    expect(areaValue(['A', 'B'])).toEqual(['[[A]]', '[[B]]']);
  });

  test('toggles one area, keeping the rest', () => {
    expect(toggleArea('[[A]]', 'B', true)).toEqual(['[[A]]', '[[B]]']);
    expect(toggleArea(['[[A]]', '[[B]]'], 'a', false)).toBe('[[B]]');
    expect(toggleArea('[[A]]', 'A', false)).toBe('');
    expect(toggleArea('[[A]]', 'a', true)).toBe('[[A]]');
  });

  test('frontmatter lists are read in any YAML form', () => {
    expect(frontmatterList('---\narea:\n  - "[[A]]"\n  - "[[B]]"\nstatus: active\n---\n', 'area')).toEqual(['[[A]]', '[[B]]']);
    expect(frontmatterList('---\narea: ["[[A]]", "[[B]]"]\n---\n', 'area')).toEqual(['[[A]]', '[[B]]']);
    expect(frontmatterList('---\r\narea: "[[A]]"\r\n---\r\n', 'area')).toEqual(['[[A]]']);
    expect(frontmatterList('---\narea: ""\n---\n', 'area')).toEqual([]);
    expect(frontmatterList('---\nstatus: x\n---\n', 'area')).toEqual([]);
  });
});

describe('areas inside areas', () => {
  // Workshop > Jonodut > Billing team; Venture stands alone; Loop1 and Loop2 point at each other.
  const parents: Record<string, string> = { jonodut: 'Workshop', 'billing team': 'Jonodut', loop1: 'Loop2', loop2: 'Loop1' };
  const parentOf = (n: string): string | null => parents[n.toLowerCase()] ?? null;
  const all = ['Workshop', 'Jonodut', 'Billing team', 'Venture', 'Loop1', 'Loop2'];

  test('ancestors and descendants', () => {
    expect(ancestors('Billing team', parentOf)).toEqual(['Jonodut', 'Workshop']);
    expect(descendants('Workshop', all, parentOf)).toEqual(['Jonodut', 'Billing team']);
    expect(descendants('Venture', all, parentOf)).toEqual([]);
  });

  test('a loop ends instead of running forever', () => {
    expect(ancestors('Loop1', parentOf)).toEqual(['Loop2']);
  });

  test('an area cannot go inside itself or its own sub-area', () => {
    expect(wouldLoop('Workshop', 'Workshop', parentOf)).toBe(true);
    expect(wouldLoop('Workshop', 'Billing team', parentOf)).toBe(true);
    expect(wouldLoop('Billing team', 'Venture', parentOf)).toBe(false);
  });

  test('an item reaches an area directly or through a sub-area', () => {
    expect(reachedThrough(['Jonodut', 'Venture'], 'Venture', parentOf)).toBe('Venture');
    expect(reachedThrough(['Billing team'], 'Workshop', parentOf)).toBe('Billing team');
    expect(reachedThrough(['Venture'], 'Workshop', parentOf)).toBeNull();
  });
});

describe('Sub-areas section', () => {
  const area = '---\nclarity: area\n---\n## Purpose\nx\n\n## Bound projects\n```clarity-projects\n```\n';

  test('goes just above Bound projects, once', () => {
    const md = ensureSubAreasSection(area);
    expect(md).toBe('---\nclarity: area\n---\n## Purpose\nx\n\n## Sub-areas\n```clarity-subareas\n```\n\n## Bound projects\n```clarity-projects\n```\n');
    expect(ensureSubAreasSection(md)).toBe(md);
  });

  test('goes at the end when there is no Bound projects, keeping CRLF', () => {
    expect(ensureSubAreasSection('## Purpose\r\nx\r\n')).toBe('## Purpose\r\nx\r\n\r\n## Sub-areas\r\n```clarity-subareas\r\n```\r\n');
  });
});
