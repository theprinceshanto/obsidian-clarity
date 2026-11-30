import { describe, expect, test } from 'vitest';
import { exampleFiles } from '../../src/core/examples';
import { DEFAULT_SETTINGS } from '../../src/core/config';
import { cardLinks } from '../../src/core/cards';
import { parseDaily } from '../../src/core/daily';
import { nextAction } from '../../src/core/projects';
import { researchEntries } from '../../src/core/research';

const TODAY = '2026-11-14';
const files = exampleFiles(DEFAULT_SETTINGS, TODAY);
const byPath = new Map(files.map((f) => [f.path, f.content]));
const get = (p: string): string => byPath.get(p) ?? '';

describe('exampleFiles', () => {
  test('paths are unique; only the plain notes sit outside the configured folder', () => {
    expect(new Set(files.map((f) => f.path)).size).toBe(files.length);
    expect(files.filter((f) => !f.path.startsWith('Clarity/')).map((f) => f.path)).toEqual([
      'Header image ideas.md', 'Meeting with the print shop.md', 'Reading notes - Deep Work.md',
    ]);
  });

  test('has areas, projects, cards, notes and seven daily notes', () => {
    const count = (prefix: string): number => files.filter((f) => f.path.startsWith(prefix)).length;
    expect(count('Clarity/Areas/')).toBe(3);
    expect(count('Clarity/Projects/')).toBe(3);
    expect(count('Clarity/Knowledge/Insights/')).toBe(2);
    expect(count('Clarity/Knowledge/Ideas/')).toBe(2);
    expect(count('Clarity/Knowledge/Reference/')).toBe(1);
    expect(count('Clarity/Notes/')).toBe(0);
    expect(count('Clarity/Daily/')).toBe(7);
  });

  test('file names are safe on every platform', () => {
    for (const f of files) expect(f.path).not.toMatch(/[:*?"<>|]/);
  });

  test('dates are relative to today', () => {
    expect(get('Clarity/Projects/Newsletter relaunch.md')).toContain('deadline: 2026-11-30');
    expect(get('Clarity/Projects/Newsletter relaunch.md')).toContain('### 2026-11-14');
    expect(get('Clarity/Daily/2026-11-14.md')).toContain('date: 2026-11-14');
    expect(get('Clarity/Daily/2026-11-08.md')).toContain('seeded: true');
  });

  test('the newsletter project has dated research entries and a next action', () => {
    const md = get('Clarity/Projects/Newsletter relaunch.md');
    expect(researchEntries(md).map((e) => e.date)).toEqual(['2026-11-14', '2026-11-12', '2026-11-10']);
    expect(nextAction(md)).toBe('Pick a new header image');
  });

  test('a linked card has a connection and a raw one has none', () => {
    expect(cardLinks(get('Clarity/Knowledge/Insights/Readers decide in the first line.md'), 'insight')).toHaveLength(1);
    expect(cardLinks(get('Clarity/Knowledge/Insights/Constraints make writing faster.md'), 'insight')).toHaveLength(0);
    expect(get('Clarity/Knowledge/Insights/Constraints make writing faster.md')).toContain('status: raw');
  });

  test("today's daily note parses with the expected state", () => {
    const day = parseDaily(get('Clarity/Daily/2026-11-14.md'), TODAY);
    expect(day.tasks.map((t) => t.done)).toEqual([true, false, false]);
    expect(day.habits.map((h) => h.text)).toEqual(['Read 20 minutes', 'Walk outside']);
  });

  test('uses custom folders from settings', () => {
    const custom = exampleFiles({ ...DEFAULT_SETTINGS, root: 'Life', projectsFolder: 'Life/Work', dailyFolder: 'Life/Days' }, TODAY);
    expect(custom.some((f) => f.path === 'Life/Work/Newsletter relaunch.md')).toBe(true);
    expect(custom.some((f) => f.path === 'Life/Days/2026-11-14.md')).toBe(true);
    expect(custom.some((f) => f.path === 'Header image ideas.md')).toBe(true);
  });
});
