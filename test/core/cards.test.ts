import { describe, expect, test } from 'vitest';
import {
  IDEA_FORMATS, REFERENCE_CATEGORIES, cardLinks, formatLinkLine, linkSectionFor, makeId, newCardNote, parseLinkLine, statusAfterLinks,
} from '../../src/core/cards';
import type { CardLink } from '../../src/core/types';

describe('link lines', () => {
  test.each<CardLink['direction']>(['none', 'lateral', 'downstream', 'upstream'])('round-trips %s', (direction) => {
    const link: CardLink = { target: 'Thread: why daily notes fail', direction, reason: 'Gives the thread its hook' };
    expect(parseLinkLine(formatLinkLine(link))).toEqual(link);
  });

  test('exact format', () => {
    expect(formatLinkLine({ target: 'A', direction: 'downstream', reason: 'r' })).toBe('- [[A]] · downstream · r');
  });

  test('reason containing the separator keeps everything after the second separator', () => {
    expect(parseLinkLine('- [[A]] · lateral · one · two')).toEqual({ target: 'A', direction: 'lateral', reason: 'one · two' });
  });

  test('bare link and unknown direction', () => {
    expect(parseLinkLine('- [[A]]')).toEqual({ target: 'A', direction: 'none', reason: '' });
    expect(parseLinkLine('* [[A|alias]] · sideways · r')).toEqual({ target: 'A', direction: 'none', reason: 'r' });
    expect(parseLinkLine('- no link here')).toBeNull();
  });
});

test('linkSectionFor', () => {
  expect(linkSectionFor('insight')).toBe('Connections');
  expect(linkSectionFor('insight', '## Preview\n\n## Links\n')).toBe('Links');
  expect(linkSectionFor('insight', '## Short explanation\n\n## Connections\n\n## Links\n')).toBe('Connections');
  expect(linkSectionFor('idea')).toBe('Source connections');
  expect(linkSectionFor('reference')).toBeNull();
});

test('cardLinks reads only from the type section', () => {
  const md = '## Short explanation\n- [[Not a link entry]]\n\n## Connections\n- [[A]] · upstream · r\n';
  expect(cardLinks(md, 'insight')).toEqual([{ target: 'A', direction: 'upstream', reason: 'r' }]);
  expect(cardLinks(md, 'idea')).toEqual([]);
  expect(cardLinks(md, 'reference')).toEqual([]);
});

test('statusAfterLinks promotes and never demotes', () => {
  expect(statusAfterLinks('insight', 'raw', 1)).toBe('linked');
  expect(statusAfterLinks('idea', 'raw', 0)).toBe('raw');
  expect(statusAfterLinks('insight', 'linked', 0)).toBe('linked');
  expect(statusAfterLinks('insight', undefined, 0)).toBe('raw');
  expect(statusAfterLinks('reference', undefined, 3)).toBeUndefined();
});

test('makeId', () => {
  expect(makeId(new Date(2026, 10, 14), () => 0.5)).toMatch(/^20261114-[0-9a-z]{4}$/);
  expect(makeId(new Date(2026, 10, 14), () => 0)).toMatch(/^20261114-[0-9a-z]{4}$/);
});

describe('newCardNote', () => {
  test('insight', () => {
    const n = newCardNote('insight', { title: 'T', body: 'Short preview.' }, 'id1', '2026-11-14');
    expect(n.props).toEqual({ clarity: 'insight', id: 'id1', status: 'raw', created: '2026-11-14', updated: '2026-11-14' });
    expect(n.body).toBe('## Short explanation\nShort preview.\n\n## Possible use\n\n## Connections\n\n## Backlinks\n```clarity-backlinks\n```\n');
  });

  test('idea defaults format to none', () => {
    const n = newCardNote('idea', { title: 'T', body: 'b' }, 'id2', '2026-11-14');
    expect(n.props.format).toBe('none');
    expect(n.props.status).toBe('raw');
    expect(n.body).toBe('## Short description\nb\n\n## Context\n\n## Possible output\n\n## Source connections\n\n## Backlinks\n```clarity-backlinks\n```\n');
  });

  test('reference uses category and has no status', () => {
    const n = newCardNote('reference', { title: 'T', body: '', category: 'checklist' }, 'id3', '2026-11-14');
    expect(n.props.category).toBe('checklist');
    expect('status' in n.props).toBe(false);
    expect(n.body).toBe('## Content\n');
  });

  test('value lists match the note format', () => {
    expect(IDEA_FORMATS).toEqual(['newsletter', 'thread', 'video', 'post', 'none']);
    expect(REFERENCE_CATEGORIES).toEqual(['framework', 'template', 'bookmark', 'checklist', 'tool', 'definition', 'other']);
  });
});
