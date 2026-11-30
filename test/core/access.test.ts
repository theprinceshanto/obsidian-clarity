import { describe, expect, test } from 'vitest';
import {
  HIDDEN_LINK, cleanVaultPath, renameHiddenEntries, frontmatter, hiddenByList, hiddenByProperty, linkTargets, maskHiddenLinks, parseHiddenList, setupCommands,
  stripFrontmatter,
} from '../../src/core/access';
import { DEFAULT_SETTINGS, withRoot } from '../../src/core/config';

describe('vault paths', () => {
  test('keeps paths inside the vault and out of dot folders', () => {
    expect(cleanVaultPath(' Notes\\Plan.md ')).toBe('Notes/Plan.md');
    expect(cleanVaultPath('./Notes//Plan.md/')).toBe('Notes/Plan.md');
    expect(cleanVaultPath('../outside.md')).toBeNull();
    expect(cleanVaultPath('Notes/../../x.md')).toBeNull();
    expect(cleanVaultPath('C:/Windows/x.md')).toBeNull();
    expect(cleanVaultPath('.obsidian/plugins/clarity/data.json')).toBeNull();
    expect(cleanVaultPath('')).toBeNull();
  });
});

describe('hidden from AI', () => {
  const hidden = parseHiddenList('Private/\n\nClarity/Knowledge/Reference/Bank.md\nprivate\n../x');

  test('the setting is one path per line, without duplicates', () => {
    expect(hidden).toEqual(['Private', 'Clarity/Knowledge/Reference/Bank.md']);
  });

  test('a folder hides everything inside it; a note hides only itself', () => {
    expect(hiddenByList('Private/a.md', hidden)).toBe(true);
    expect(hiddenByList('private/deep/b.md', hidden)).toBe(true);
    expect(hiddenByList('Private notes/a.md', hidden)).toBe(false);
    expect(hiddenByList('Clarity/Knowledge/Reference/bank.md', hidden)).toBe(true);
    expect(hiddenByList('Clarity/Knowledge/Reference/Bank 2.md', hidden)).toBe(false);
    expect(hiddenByList('Clarity/Knowledge/Reference/Bank', hidden)).toBe(true);
  });

  test('a note can hide itself with its ai-hidden property', () => {
    expect(hiddenByProperty('---\nai-hidden: true\n---\nx')).toBe(true);
    expect(hiddenByProperty('---\r\nclarity: idea\r\nai-hidden: "yes"\r\n---\r\n')).toBe(true);
    expect(hiddenByProperty('---\nai-hidden: false\n---\n')).toBe(false);
    expect(hiddenByProperty('ai-hidden: true\n')).toBe(false);
  });

  test('frontmatter reads plain values and leaves the body alone', () => {
    const md = '---\nclarity: project\narea: "[[Writing]]"\n---\n# Body\n';
    expect(frontmatter(md)).toEqual({ clarity: 'project', area: '[[Writing]]' });
    expect(stripFrontmatter(md)).toBe('# Body\n');
    expect(frontmatter('---\n---\nx')).toEqual({});
  });

  test('links to hidden notes are masked, with their alias', () => {
    const isHidden = (t: string): boolean => t === 'Bank' || t === 'Private/Plan.md';
    const md = 'See [[Bank|money]], ![[Bank#Top]] and [[Open]]; also [plan](Private/Plan.md) and [x](Open.md).';
    expect(maskHiddenLinks(md, isHidden)).toBe(`See ${HIDDEN_LINK}, ${HIDDEN_LINK} and [[Open]]; also hidden note and [x](Open.md).`);
    expect(linkTargets(md)).toEqual(['Bank', 'Bank', 'Open', 'Private/Plan.md', 'Open.md']);
  });

  test('a new Clarity folder setting leaves hidden paths alone (no files move)', () => {
    const s = { ...DEFAULT_SETTINGS, aiHidden: ['Clarity/Private', 'Elsewhere'] };
    expect(withRoot(s, 'Life').aiHidden).toEqual(['Clarity/Private', 'Elsewhere']);
  });

  test('a renamed or moved note or folder keeps its hidden entry', () => {
    const list = ['Clarity/Knowledge/Reference/Bank.md', 'Private', 'Other.md'];
    expect(renameHiddenEntries(list, 'Clarity/Knowledge/Reference/Bank.md', 'Vault/Bank details.md'))
      .toEqual(['Vault/Bank details.md', 'Private', 'Other.md']);
    expect(renameHiddenEntries(list, 'Private', 'Personal')).toEqual(['Clarity/Knowledge/Reference/Bank.md', 'Personal', 'Other.md']);
    expect(renameHiddenEntries(['Private/Deep/a.md'], 'Private', 'Personal')).toEqual(['Personal/Deep/a.md']);
    expect(renameHiddenEntries(['other.md'], 'Other.md', 'Moved/Other.md')).toEqual(['Moved/Other.md']);
    expect(renameHiddenEntries(list, 'Notes/x.md', 'Notes/y.md')).toBeNull();
  });
});

test('setup commands use forward slashes', () => {
  const c = setupCommands('C:\\Vault\\.obsidian\\plugins\\clarity\\mcp-server.js');
  expect(c.claude).toBe('claude mcp add --scope user clarity -- node "C:/Vault/.obsidian/plugins/clarity/mcp-server.js"');
  expect(c.codexToml).toContain('args = ["C:/Vault/.obsidian/plugins/clarity/mcp-server.js"]');
});
