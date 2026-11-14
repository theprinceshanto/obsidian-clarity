import { describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/config';
import { hasSeededFlag, shouldAutoSeed } from '../../src/core/daily';
import { bindingUpdate } from '../../src/core/links';
import { isInFolder } from '../../src/core/notes';
import { projectProof, setProof } from '../../src/core/projects';
import { scaffoldFiles } from '../../src/core/scaffold';
import { habitStreak } from '../../src/core/streaks';

describe('review fix 1: streaks longer than the loaded window', () => {
  test('habitStreak stops at maxDays so the view can show "N+"', () => {
    expect(habitStreak('x', '2026-11-14', () => true, 60)).toBe(60);
  });
});

describe('review fix 2: templates are not real notes', () => {
  test('isInFolder', () => {
    expect(isInFolder('Clarity/Templates/Insight.md', 'Clarity/Templates')).toBe(true);
    expect(isInFolder('Clarity/Templates', 'Clarity/Templates')).toBe(false);
    expect(isInFolder('Clarity/TemplatesOld/x.md', 'Clarity/Templates')).toBe(false);
    expect(isInFolder('x.md', '')).toBe(false);
  });

  test('every base excludes the templates folder', () => {
    const bases = scaffoldFiles(DEFAULT_SETTINGS).filter((f) => f.path.endsWith('.base'));
    expect(bases).toHaveLength(3);
    for (const b of bases) expect(b.content, b.path).toContain(`'!file.inFolder("Clarity/Templates")'`);
  });
});

describe('review fix 3: seeding only for recent daily notes, flag read from text', () => {
  test('shouldAutoSeed accepts today, yesterday and tomorrow only', () => {
    expect(shouldAutoSeed('2026-11-14', '2026-11-14')).toBe(true);
    expect(shouldAutoSeed('2026-11-13', '2026-11-14')).toBe(true);
    expect(shouldAutoSeed('2026-11-15', '2026-11-14')).toBe(true);
    expect(shouldAutoSeed('2026-11-12', '2026-11-14')).toBe(false);
    expect(shouldAutoSeed('2025-11-14', '2026-11-14')).toBe(false);
    expect(shouldAutoSeed('not-a-date', '2026-11-14')).toBe(false);
  });

  test('hasSeededFlag reads the frontmatter text', () => {
    expect(hasSeededFlag('---\nclarity: daily\nseeded: true\n---\n## Tasks\n')).toBe(true);
    expect(hasSeededFlag('---\nclarity: daily\n---\nseeded: true\n')).toBe(false);
    expect(hasSeededFlag('---\nseeded: false\n---\n')).toBe(false);
    expect(hasSeededFlag('')).toBe(false);
  });
});

describe('review fix 5: binding only changes what the user changed', () => {
  test('unchanged dropdown keeps the original value, even when it does not resolve', () => {
    expect(bindingUpdate('', false)).toEqual({ action: 'keep' });
  });
  test('changed to a value sets a wiki link', () => {
    expect(bindingUpdate('Writing', true)).toEqual({ action: 'set', value: '[[Writing]]' });
  });
  test('changed to none deletes', () => {
    expect(bindingUpdate('', true)).toEqual({ action: 'delete' });
  });
});

describe('review fix 6: proof keeps its shape', () => {
  const md = '## Proof\n\nShipped issue #1.\n\n- Open rate 48%\n  - up from 31%\n\n## Next actions\n- [ ] a\n';

  test('projectProof keeps indentation and inner blank lines', () => {
    expect(projectProof(md)).toBe('Shipped issue #1.\n\n- Open rate 48%\n  - up from 31%');
  });

  test('setProof with the same text leaves the note unchanged', () => {
    expect(setProof(md, projectProof(md))).toBe(md);
  });
});
