import { describe, expect, test } from 'vitest';
import { addLinkedNote, newActionNote } from '../../src/core/actions';
import { DEFAULT_SETTINGS, withRoot } from '../../src/core/config';
import { removeSectionLink } from '../../src/core/project-links';

const { body, props } = newActionNote('20261130-1200', '2026-11-30');

describe('action notes', () => {
  test('a new action has its type, id, date and an empty Linked notes section', () => {
    expect(props).toEqual({ clarity: 'action', id: '20261130-1200', created: '2026-11-30' });
    expect(body).toBe('## Linked notes\n');
  });

  test('adds each note once, below the ones already there', () => {
    const one = addLinkedNote(body, 'A');
    expect(one).toBe('## Linked notes\n- [[A]]\n');
    expect(addLinkedNote(addLinkedNote(one, 'B'), 'a')).toBe('## Linked notes\n- [[A]]\n- [[B]]\n');
  });

  test('adds the section to a note that lost it, keeping what is there', () => {
    expect(addLinkedNote('Call first.\n', 'A')).toBe('Call first.\n\n## Linked notes\n- [[A]]\n');
  });

  test('a linked note can be removed again', () => {
    const md = '## Linked notes\n- [[A]]\n- [[B]]\n';
    expect(removeSectionLink(md, 'Linked notes', (t) => t === 'A')).toBe('## Linked notes\n- [[B]]\n');
  });

  test('the folder sits under Knowledge and follows the Clarity folder', () => {
    expect(DEFAULT_SETTINGS.actionsFolder).toBe('Clarity/Knowledge/Actions');
    expect(withRoot(DEFAULT_SETTINGS, 'Life').actionsFolder).toBe('Life/Knowledge/Actions');
  });
});
