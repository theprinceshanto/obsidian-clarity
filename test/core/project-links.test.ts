import { describe, expect, test } from 'vitest';
import { addNoteLink, removeNoteLink, slotHasLink } from '../../src/core/project-links';
import { newProjectNote } from '../../src/core/projects';

const TODAY = '2026-11-30';
const empty = newProjectNote({ title: 'P' }, 'p1').body;

describe('addNoteLink', () => {
  test('outputs: adds a bullet under Outputs, before the resources block', () => {
    const md = addNoteLink(empty, 'outputs', 'My note', TODAY);
    expect(md).toContain('## Outputs\n- [[My note]]\n');
    expect(md.indexOf('[[My note]]')).toBeLessThan(md.indexOf('## Relevant resources'));
  });

  test('research: creates today\'s entry and puts the link in its first bullet', () => {
    const md = addNoteLink(empty, 'research', 'My note', TODAY);
    expect(md).toContain('### 2026-11-30\n- [[My note]]\n');
    expect(md).not.toContain('- \n');
  });

  test('research: a second link joins the same entry', () => {
    const md = addNoteLink(addNoteLink(empty, 'research', 'A', TODAY), 'research', 'B', TODAY);
    expect(md).toContain('### 2026-11-30\n- [[A]]\n- [[B]]\n');
    expect(md.match(/### 2026-11-30/g)).toHaveLength(1);
  });

  test('research: today goes above older entries and leaves them alone', () => {
    const older = '## Research & ideas\n### 2026-11-20\n- old\n\n## Outputs\n';
    const md = addNoteLink(older, 'research', 'New', TODAY);
    expect(md).toBe('## Research & ideas\n### 2026-11-30\n- [[New]]\n\n### 2026-11-20\n- old\n\n## Outputs\n');
  });

  test('never adds the same link twice, whatever its alias or case', () => {
    const md = '## Outputs\n- [[My note|nice name]]\n';
    expect(addNoteLink(md, 'outputs', 'my note', TODAY)).toBe(md);
    expect(slotHasLink(md, 'outputs', 'My note')).toBe(true);
    expect(slotHasLink(md, 'research', 'My note')).toBe(false);
    expect(slotHasLink(md, 'outputs', 'My')).toBe(false);
  });

  test('handles names with regex characters and CRLF notes', () => {
    const md = '## Outputs\r\n';
    const out = addNoteLink(md, 'outputs', 'Plan (v2) [draft]', TODAY);
    expect(out).toContain('- [[Plan (v2) [draft]]]');
    expect(out).toContain('\r\n');
    expect(addNoteLink(out, 'outputs', 'Plan (v2) [draft]', TODAY)).toBe(out);
  });
});

describe('removeNoteLink', () => {
  const isNote = (target: string): boolean => target.toLowerCase() === 'my note' || target === 'My%20note.md';

  test('drops a line that holds only the link, in that section alone', () => {
    const md = '## Research & ideas\n- [[My note]]\n\n## Outputs\n- [ ] [[My note|alias]]\n- [[Other]]\n';
    expect(removeNoteLink(md, 'outputs', isNote)).toBe('## Research & ideas\n- [[My note]]\n\n## Outputs\n- [[Other]]\n');
  });

  test('keeps a sentence, leaving the name as plain text', () => {
    const md = '## Outputs\n- Draft is in [[My note#Part|the draft]] for now\n- See ![[My note]] and [[Other]]\n';
    expect(removeNoteLink(md, 'outputs', isNote)).toBe('## Outputs\n- Draft is in the draft for now\n- See My note and [[Other]]\n');
  });

  test('handles a bare link without a bullet and a markdown link', () => {
    const md = '## Outputs\r\n[[My note]] \r\n- [mine](My%20note.md)\r\n';
    expect(removeNoteLink(md, 'outputs', isNote)).toBe('## Outputs\r\n');
  });

  test('a dated entry left empty keeps an empty bullet', () => {
    const md = '## Research & ideas\n### 2026-11-30\n- [[My note]]\n\n### 2026-11-20\n- old\n';
    expect(removeNoteLink(md, 'research', isNote)).toBe('## Research & ideas\n### 2026-11-30\n- \n\n### 2026-11-20\n- old\n');
  });

  test('leaves the note unchanged when the section does not link to it', () => {
    const md = '## Next actions\n- [[My note]]\n\n## Outputs\n- [[Other]] [site](https://example.com)\n';
    expect(removeNoteLink(md, 'outputs', isNote)).toBe(md);
    expect(removeNoteLink(md, 'research', isNote)).toBe(md);
  });
});
