import { describe, expect, test } from 'vitest';
import { appendToSection, findSection, parseCheckLine, replaceLine, sectionLines, toggleCheckByText, toggleCheckLine } from '../../src/core/sections';

const NOTE = [
  '---',
  'clarity: daily',
  'note: "## Tasks"',
  '---',
  '## Reminders',
  '- 08:30 Process inbox',
  '',
  '## tasks',
  '- [ ] Write 300 words',
  '- [x] Process inbox',
  '',
  '## Notes',
  'Free text.',
  '',
].join('\n');

describe('findSection', () => {
  test('ignores headings inside frontmatter and matches case-insensitively', () => {
    const s = findSection(NOTE, 'Tasks');
    expect(s).not.toBeNull();
    expect(s!.headingLine).toBe(7);
    expect(s!.start).toBe(8);
    expect(s!.end).toBe(11);
  });

  test('returns null when missing', () => {
    expect(findSection(NOTE, 'Habits')).toBeNull();
  });

  test('a ### subheading does not end the section, a ## does', () => {
    const md = '## Tasks\n- [ ] a\n### Later\n- [ ] b\n## Notes\n';
    const s = findSection(md, 'Tasks')!;
    expect(sectionLines(md, 'Tasks').map((l) => l.text)).toEqual(['- [ ] a', '### Later', '- [ ] b']);
    expect(s.end).toBe(4);
  });
});

describe('sectionLines', () => {
  test('returns non-blank body lines with absolute line numbers', () => {
    expect(sectionLines(NOTE, 'Tasks')).toEqual([
      { text: '- [ ] Write 300 words', line: 8 },
      { text: '- [x] Process inbox', line: 9 },
    ]);
  });
});

describe('appendToSection', () => {
  test('creates the heading at the end when missing', () => {
    expect(appendToSection('Hello\n', 'Tasks', ['- [ ] a'])).toBe('Hello\n\n## Tasks\n- [ ] a\n');
  });

  test('creates the heading in an empty file', () => {
    expect(appendToSection('', 'Tasks', ['- [ ] a'])).toBe('## Tasks\n- [ ] a\n');
  });

  test('inserts after the last non-blank line, before trailing blanks and the next heading', () => {
    const out = appendToSection(NOTE, 'Tasks', ['- [ ] New']);
    const lines = out.split('\n');
    expect(lines.slice(7, 13)).toEqual(['## tasks', '- [ ] Write 300 words', '- [x] Process inbox', '- [ ] New', '', '## Notes']);
  });

  test('sections preserve unknown lines', () => {
    const md = '## Tasks\nSome prose about today.\n> a quote\n- [ ] a\n\n## Notes\nx\n';
    const out = appendToSection(md, 'Tasks', ['- [ ] b']);
    expect(out).toBe('## Tasks\nSome prose about today.\n> a quote\n- [ ] a\n- [ ] b\n\n## Notes\nx\n');
  });

  test('appending to an empty section puts lines right under the heading', () => {
    expect(appendToSection('## Tasks\n\n## Notes\n', 'Tasks', ['- [ ] a'])).toBe('## Tasks\n- [ ] a\n\n## Notes\n');
  });

  test('keeps CRLF line endings', () => {
    const out = appendToSection('## Tasks\r\n- [ ] a\r\n', 'Tasks', ['- [ ] b']);
    expect(out).toBe('## Tasks\r\n- [ ] a\r\n- [ ] b\r\n');
  });

  test('adds nothing for an empty list', () => {
    expect(appendToSection(NOTE, 'Habits', [])).toBe(NOTE);
  });
});

describe('check lines', () => {
  test('parseCheckLine accepts bullet and mark variants', () => {
    expect(parseCheckLine('- [ ] a')).toEqual({ done: false, text: 'a' });
    expect(parseCheckLine('* [X] b')).toEqual({ done: true, text: 'b' });
    expect(parseCheckLine('  + [x] c ')).toEqual({ done: true, text: 'c' });
    expect(parseCheckLine('- a')).toBeNull();
    expect(parseCheckLine('- [ ]')).toBeNull();
  });

  test('toggleCheckLine flips the mark and keeps the bullet', () => {
    expect(toggleCheckLine('- [ ] x\n* [X] y\n', 0)).toBe('- [x] x\n* [X] y\n');
    expect(toggleCheckLine('- [ ] x\n* [X] y\n', 1)).toBe('- [ ] x\n* [ ] y\n');
  });

  test('toggleCheckLine leaves non-checkbox lines alone', () => {
    expect(toggleCheckLine('plain\n', 0)).toBe('plain\n');
  });

  test('toggleCheckByText toggles the expected line', () => {
    expect(toggleCheckByText('- [ ] a\n- [ ] b\n', 1, 'b')).toBe('- [ ] a\n- [x] b\n');
  });

  test('toggleCheckByText finds the item when lines moved since the view was drawn', () => {
    expect(toggleCheckByText('- [ ] new\n- [ ] a\n- [ ] b\n', 1, 'b')).toBe('- [ ] new\n- [ ] a\n- [x] b\n');
  });

  test('toggleCheckByText leaves the note alone when the item is gone', () => {
    expect(toggleCheckByText('- [ ] a\n', 0, 'b')).toBe('- [ ] a\n');
  });

  test('replaceLine', () => {
    expect(replaceLine('a\r\nb\r\n', 1, 'c')).toBe('a\r\nc\r\n');
  });
});
