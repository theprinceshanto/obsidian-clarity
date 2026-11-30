import { expect, test } from 'vitest';
import { newAreaNote, newProjectNote, nextAction, priorityOf, priorityRank, projectProof, setProof } from '../../src/core/projects';

test('newAreaNote', () => {
  const n = newAreaNote('Writing', 'a1');
  expect(n.props).toEqual({ clarity: 'area', id: 'a1' });
  expect(n.body).toBe('## Purpose\n\n## Standards\n\n## Observations\n\n## Open questions\n\n## Bound projects\n```clarity-projects\n```\n\n## Relevant resources\n```clarity-resources\n```\n');
});

test('newProjectNote stores area as a wiki link', () => {
  const n = newProjectNote({ title: 'Newsletter relaunch', area: 'Writing', deadline: '2026-11-30' }, 'p1');
  expect(n.props).toEqual({ clarity: 'project', id: 'p1', status: 'active', priority: 'medium', area: '[[Writing]]', deadline: '2026-11-30' });
  expect(n.body).toBe('## Purpose\n\n## Proof\n\n## Next actions\n\n## Research & ideas\n\n## Outputs\n\n## Relevant resources\n```clarity-resources\n```\n');
});

test('newProjectNote leaves area and deadline empty when not given', () => {
  const n = newProjectNote({ title: 'X' }, 'p2');
  expect(n.props.area).toBe('');
  expect(n.props.deadline).toBe('');
});

test('nextAction skips checked items', () => {
  expect(nextAction('## Next actions\n- [x] a\n- [ ] b\n- [ ] c\n')).toBe('b');
  expect(nextAction('## Next actions\n- [x] a\n')).toBeNull();
  expect(nextAction('')).toBeNull();
});

test('projectProof', () => {
  expect(projectProof('## Proof\n\nFinished in 1:58:40.\nSecond line.\n\n## Next actions\n')).toBe('Finished in 1:58:40.\nSecond line.');
  expect(projectProof('## Proof\n\n## Next actions\n')).toBe('');
});

test('setProof replaces existing proof and keeps other sections', () => {
  const md = '## Purpose\nx\n\n## Proof\nold\n\n## Next actions\n- [ ] a\n';
  expect(setProof(md, 'new proof')).toBe('## Purpose\nx\n\n## Proof\nnew proof\n\n## Next actions\n- [ ] a\n');
});

test('setProof creates the section when missing', () => {
  expect(setProof('## Purpose\nx\n', 'done')).toBe('## Purpose\nx\n\n## Proof\ndone\n');
});

test('priorityOf falls back to medium and priorityRank orders high first', () => {
  expect(priorityOf('high')).toBe('high');
  expect(priorityOf(undefined)).toBe('medium');
  expect(priorityOf('urgent')).toBe('medium');
  expect(['low', 'high', 'medium'].sort((a, b) => priorityRank(a) - priorityRank(b))).toEqual(['high', 'medium', 'low']);
});

test('newProjectNote defaults priority to medium and keeps a chosen one', () => {
  expect(newProjectNote({ title: 'X' }, 'p3').props.priority).toBe('medium');
  expect(newProjectNote({ title: 'X', priority: 'high' }, 'p4').props.priority).toBe('high');
});

test('nextActionItem finds the first open action and its line', async () => {
  const { nextActionItem } = await import('../../src/core/projects');
  const md = '## Next actions\n- [x] Done\n- [ ] Ship it\n- [ ] Later\n';
  expect(nextActionItem(md)).toEqual({ text: 'Ship it', done: false, line: 2 });
  expect(nextActionItem('## Next actions\n- [x] Done\n')).toBeNull();
});
