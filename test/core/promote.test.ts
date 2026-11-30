import { describe, expect, test } from 'vitest';
import { addAreaSections, promoteNote, proofToStandards, setFrontmatterKeys } from '../../src/core/promote';
import { newProjectNote } from '../../src/core/projects';
import { yamlFrontmatter } from '../../src/core/notes';

describe('setFrontmatterKeys', () => {
  test('changes in place, removes with list lines, appends new keys', () => {
    const md = '---\nclarity: project\narea:\n  - "[[A]]"\n  - "[[B]]"\nstatus: active\n---\nBody\n';
    expect(setFrontmatterKeys(md, { clarity: 'area', area: null, parent: '[[A]]' }))
      .toBe('---\nclarity: area\nstatus: active\nparent: "[[A]]"\n---\nBody\n');
  });

  test('keeps CRLF and adds frontmatter to a note without it', () => {
    expect(setFrontmatterKeys('---\r\nx: 1\r\n---\r\nB\r\n', { y: 'two' })).toBe('---\r\nx: 1\r\ny: two\r\n---\r\nB\r\n');
    expect(setFrontmatterKeys('Body\n', { a: ['x', 'y'] })).toBe('---\na:\n  - x\n  - y\n---\nBody\n');
    expect(setFrontmatterKeys('Body\n', { a: null })).toBe('Body\n');
  });
});

describe('promoting a project to an area', () => {
  const n = newProjectNote({ title: 'Jonodut', area: 'Workshop', deadline: '2026-12-12', priority: 'high' }, 'p1');
  const project = yamlFrontmatter(n.props) + n.body
    .replace('## Purpose\n', '## Purpose\nA reading app.\n')
    .replace('## Research & ideas\n', '## Research & ideas\n### 2026-11-30\n- Shipped beta\n');

  test('becomes an area inside its area, keeping its history', () => {
    const md = promoteNote(project, 'Workshop', '2026-11-30');
    expect(md).toBe([
      '---', 'clarity: area', 'id: p1', 'parent: "[[Workshop]]"', 'promoted: 2026-11-30', '---',
      '## Purpose', 'A reading app.', '',
      '## Standards', '', '## Next actions', '',
      '## Research & ideas', '### 2026-11-30', '- Shipped beta', '',
      '## Outputs', '',
      '## Bound projects', '```clarity-projects', '```', '',
      '## Relevant resources', '```clarity-resources', '```', '',
    ].join('\n'));
  });

  test('top level when there is no parent; promoting twice changes nothing more', () => {
    const md = promoteNote(project, null, '2026-11-30');
    expect(md).not.toContain('parent:');
    expect(addAreaSections(md)).toBe(md);
  });

  test('written proof moves to the research log; Standards takes its place empty', () => {
    const md = promoteNote(project.replace('## Proof\n', '## Proof\nBeta live on the store.\n'), 'Workshop', '2026-11-30');
    expect(md).toContain('## Purpose\nA reading app.\n\n## Standards\n\n## Next actions\n');
    expect(md).not.toContain('## Proof');
    expect(md).toContain('### 2026-11-30\n- Shipped beta\n- Proof when promoted: Beta live on the store.\n');
  });

  test('several proof lines stay together under one bullet, in a new entry for another day', () => {
    const md = proofToStandards(project.replace('## Proof\n', '## Proof\n- 1,000 users\n- Store rating 4.5\n'), '2026-12-01');
    expect(md).toContain('### 2026-12-01\n- Proof when promoted:\n  - 1,000 users\n  - Store rating 4.5\n');
  });

  test('a note that already has Standards loses Proof (CRLF kept)', () => {
    const crlf = '## Purpose\r\nX\r\n\r\n## Standards\r\n- Ship weekly\r\n\r\n## Proof\r\n\r\n## Next actions\r\n';
    expect(proofToStandards(crlf, '2026-11-30')).toBe('## Purpose\r\nX\r\n\r\n## Standards\r\n- Ship weekly\r\n\r\n## Next actions\r\n');
  });

  test('a bare note gains the sections in order', () => {
    expect(addAreaSections('Some text.\n')).toBe('## Standards\n\nSome text.\n\n## Bound projects\n```clarity-projects\n```\n');
  });
});
