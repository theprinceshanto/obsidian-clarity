import { describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/config';
import { safeFileName, yamlFrontmatter } from '../../src/core/notes';
import { PLANNER_TEMPLATE } from '../../src/core/recurrence';
import { scaffoldFiles } from '../../src/core/scaffold';

describe('scaffoldFiles', () => {
  const files = scaffoldFiles(DEFAULT_SETTINGS);
  const byPath = new Map(files.map((f) => [f.path, f.content]));

  test('planner', () => {
    expect(byPath.get('Clarity/Planner.md')).toBe(PLANNER_TEMPLATE);
  });

  test('six templates with the right clarity type', () => {
    const expected: Record<string, string> = { Daily: 'daily', Insight: 'insight', Idea: 'idea', Reference: 'reference', Area: 'area', Project: 'project' };
    for (const [name, type] of Object.entries(expected)) {
      const content = byPath.get(`Clarity/Templates/${name}.md`);
      expect(content, name).toBeDefined();
      expect(content!.startsWith('---\n')).toBe(true);
      expect(content!).toContain(`\nclarity: ${type}\n`);
    }
  });

  test('three bases', () => {
    for (const name of ['Projects', 'Knowledge', 'Areas']) expect(byPath.has(`Clarity/Views/${name}.base`), name).toBe(true);
    expect(byPath.get('Clarity/Views/Projects.base')).toContain('clarity == "project"');
    expect(byPath.get('Clarity/Views/Projects.base')).toContain('status == "active"');
    expect(byPath.get('Clarity/Views/Knowledge.base')).toContain('clarity == "insight"');
  });

  test('the area template has bound projects, then relevant resources, last', () => {
    const t = byPath.get('Clarity/Templates/Area.md') ?? '';
    expect(t).toContain('```clarity-projects');
    expect(t.indexOf('## Bound projects')).toBeLessThan(t.indexOf('## Relevant resources'));
    expect(t).toContain('```clarity-resources');
  });

  test('the project template ends with the relevant resources block', () => {
    const t = byPath.get('Clarity/Templates/Project.md') ?? '';
    expect(t).toContain('## Research & ideas');
    expect(t.indexOf('## Outputs')).toBeLessThan(t.indexOf('## Relevant resources'));
    expect(t).toContain('```clarity-resources');
  });

  test('total count', () => {
    expect(files).toHaveLength(10);
  });

  test('a custom root moves every path', () => {
    const custom = scaffoldFiles({
      ...DEFAULT_SETTINGS,
      root: 'Work',
      plannerPath: 'Work/Planner.md',
      templatesFolder: 'Work/Templates',
      viewsFolder: 'Work/Views',
    });
    expect(custom.every((f) => f.path.startsWith('Work/'))).toBe(true);
  });
});

test('yamlFrontmatter', () => {
  expect(yamlFrontmatter({ clarity: 'insight', tags: [], status: 'raw', area: '[[Writing]]', n: 3, seeded: true, title: 'a: b' })).toBe(
    '---\nclarity: insight\ntags: []\nstatus: raw\narea: "[[Writing]]"\nn: 3\nseeded: true\ntitle: "a: b"\n---\n',
  );
  expect(yamlFrontmatter({ tags: ['a', 'b'] })).toBe('---\ntags:\n  - a\n  - b\n---\n');
  expect(yamlFrontmatter({ empty: '' })).toBe('---\nempty: ""\n---\n');
});

test('safeFileName', () => {
  expect(safeFileName('Thread: why notes fail?')).toBe('Thread why notes fail');
  expect(safeFileName('a/b\\c*d"e<f>g|h')).toBe('a b c d e f g h');
  expect(safeFileName('   ')).toBe('Untitled');
  expect(safeFileName('#tag [x] ^y')).toBe('tag x y');
});
