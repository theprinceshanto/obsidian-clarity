import { expect, test } from 'vitest';
import { parseWikiTarget, toWikiValue } from '../../src/core/links';

test('parseWikiTarget handles alias and folder', () => {
  expect(parseWikiTarget('[[Writing]]')).toBe('Writing');
  expect(parseWikiTarget('[[Folder/Writing|alias]]')).toBe('Folder/Writing');
  expect(parseWikiTarget('[[Writing#Standards]]')).toBe('Writing');
  expect(parseWikiTarget('  Writing ')).toBe('Writing');
  expect(parseWikiTarget('')).toBeNull();
  expect(parseWikiTarget('[[ ]]')).toBeNull();
});

test('parseWikiTarget accepts Obsidian list values', () => {
  expect(parseWikiTarget(['[[Writing]]'] as unknown as string)).toBe('Writing');
  expect(parseWikiTarget(undefined as unknown as string)).toBeNull();
});

test('toWikiValue', () => {
  expect(toWikiValue('Writing')).toBe('[[Writing]]');
});
