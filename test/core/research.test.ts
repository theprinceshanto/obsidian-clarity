import { expect, test } from 'vitest';
import { insertResearchEntry, pastEntries, relativeDay, researchEntries } from '../../src/core/research';

const note = [
  '---', 'clarity: project', '---',
  '## Purpose', 'x', '',
  '## Research & ideas',
  '### 2026-11-12', '- b', '- b2', '',
  '### 2026-11-10', '- a', '',
  '## Outputs', '',
].join('\n');

test('researchEntries finds dated headings with their last content line', () => {
  const e = researchEntries(note);
  expect(e.map((x) => x.date)).toEqual(['2026-11-12', '2026-11-10']);
  const lines = note.split('\n');
  expect(lines[e[0].endLine]).toBe('- b2');
  expect(lines[e[1].endLine]).toBe('- a');
});

test('pastEntries leaves out today and later', () => {
  expect(pastEntries(note, '2026-11-12').map((x) => x.date)).toEqual(['2026-11-10']);
  expect(pastEntries(note, '2026-11-14').map((x) => x.date)).toEqual(['2026-11-12', '2026-11-10']);
});

test('a new entry goes above the newest one', () => {
  const r = insertResearchEntry(note, '2026-11-14');
  const lines = r.md.split('\n');
  expect(lines.indexOf('### 2026-11-14')).toBeLessThan(lines.indexOf('### 2026-11-12'));
  expect(lines[r.cursorLine]).toBe('- ');
  expect(r.existing).toBe(false);
});

test('adding today twice does not duplicate the entry', () => {
  const once = insertResearchEntry(note, '2026-11-14').md;
  const twice = insertResearchEntry(once, '2026-11-14');
  expect(twice.existing).toBe(true);
  expect(twice.md).toBe(once);
});

test('undated notes stay above the first entry; an empty section gets the entry directly', () => {
  const legacy = '## Research & ideas\n- old note\n\n## Outputs\n';
  const r = insertResearchEntry(legacy, '2026-11-14');
  expect(r.md).toBe('## Research & ideas\n- old note\n\n### 2026-11-14\n- \n\n## Outputs\n');
  const empty = insertResearchEntry('## Research & ideas\n\n## Outputs\n', '2026-11-14');
  expect(empty.md).toBe('## Research & ideas\n### 2026-11-14\n- \n\n## Outputs\n');
});

test('a note without the section gets one at the end', () => {
  const r = insertResearchEntry('## Purpose\nx\n', '2026-11-14');
  expect(r.md).toBe('## Purpose\nx\n\n## Research & ideas\n### 2026-11-14\n- \n');
  expect(r.md.split('\n')[r.cursorLine]).toBe('- ');
});

test('CRLF notes keep their line endings', () => {
  const crlf = '## Research & ideas\r\n- old\r\n\r\n## Outputs\r\n';
  expect(insertResearchEntry(crlf, '2026-11-14').md).toContain('\r\n### 2026-11-14\r\n- \r\n');
});

test('relativeDay reads like a person would say it', () => {
  const t = '2026-11-14';
  expect(relativeDay('2026-11-14', t)).toBe('Today');
  expect(relativeDay('2026-11-13', t)).toBe('Yesterday');
  expect(relativeDay('2026-11-11', t)).toBe('3 days ago');
  expect(relativeDay('2026-10-31', t)).toBe('2 weeks ago');
  expect(relativeDay('2026-07-14', t)).toBe('4 months ago');
  expect(relativeDay('2026-11-15', t)).toBe('Tomorrow');
});
