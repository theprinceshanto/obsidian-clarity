/// <reference types="node" />
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/config';
import { runTool, type ToolContext } from '../../src/mcp/tools';
import { VaultAccess } from '../../src/mcp/vault';

const TODAY = '2026-11-30';
let root = '';
let repo = '';

const put = (rel: string, text: string): void => {
  const a = path.join(root, rel);
  fs.mkdirSync(path.dirname(a), { recursive: true });
  fs.writeFileSync(a, text);
};
const get = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf8');
const ctx = (cwd = repo): ToolContext => ({
  vault: new VaultAccess(root, { ...DEFAULT_SETTINGS, aiHidden: ['Secret', 'Clarity/Knowledge/Reference/Bank.md'] }, path.join(root, '.obsidian/plugins/clarity/ai-backups')),
  cwd,
  today: TODAY,
});
const call = (name: string, args: Record<string, unknown> = {}, cwd?: string): { text: string; isError: boolean } => runTool(name, args, ctx(cwd));

const PROJECT = [
  '---', 'clarity: project', 'status: active', 'priority: high', '---',
  '## Purpose', 'Ship it.', '', '## Next actions', '- [ ] Write tests', '- [ ] Ship', '', '## Research & ideas', '', '## Outputs', '', '## Relevant resources', '',
].join('\n');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-vault-'));
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-repo-'));
  put('Clarity/Projects/Alpha.md', PROJECT);
  put('Clarity/Projects/Beta.md', PROJECT.replace('status: active', 'status: completed'));
  put('Secret/Plan.md', 'top secret plan\n');
  put('Clarity/Knowledge/Reference/Bank.md', 'account 123\n');
  put('Private.md', '---\nai-hidden: true\n---\nprivate words\n');
  put('Notes/Public.md', 'Public words. See [[Plan|the plan]], [[Bank]] and [[Alpha]].\n');
  put('Notes/Plain.md', 'plain words\n');
  put('.obsidian/app.json', '{}');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(repo, { recursive: true, force: true });
});

describe('hidden notes are invisible to the AI', () => {
  test('search and lists leave them out', () => {
    expect(call('search_notes', { query: 'secret' }).text).toBe('No notes match.');
    expect(call('search_notes', { query: 'words' }).text).not.toMatch(/Private|Secret|Bank/);
    const list = call('list_notes').text;
    expect(list).toContain('Notes/Public.md');
    expect(list).not.toMatch(/Secret|Private|Bank|\.obsidian/);
  });

  test('reading one answers like a missing note', () => {
    for (const p of ['Secret/Plan.md', 'Plan', 'Private', 'Bank', 'Clarity/Knowledge/Reference/bank.md']) {
      const r = call('read_note', { path: p });
      expect(r.isError, p).toBe(true);
      expect(r.text).toContain('No note at');
    }
  });

  test('links to them are masked, alias included', () => {
    const r = call('read_note', { path: 'Public' });
    expect(r.text).toContain('See [[hidden note]], [[hidden note]] and [[Alpha]].');
    expect(r.text).not.toMatch(/the plan|Bank/);
  });

  test('backlinks never come from hidden notes', () => {
    put('Secret/Ref.md', 'about [[Plain]]\n');
    expect(call('read_note', { path: 'Plain' }).text).toContain('Linked from: nothing');
  });

  test('no writing into hidden places or outside the vault', () => {
    expect(call('write_note', { path: 'Secret/New.md', content: 'x' }).isError).toBe(true);
    expect(call('write_note', { path: '../escape.md', content: 'x' }).isError).toBe(true);
    expect(call('write_note', { path: '.obsidian/evil.md', content: 'x' }).isError).toBe(true);
    expect(call('replace_in_note', { path: 'Private', find: 'private', replace: 'x' }).isError).toBe(true);
    expect(call('delete_note', { path: 'Secret/Plan.md' }).isError).toBe(true);
    expect(get('Private.md')).toContain('private words');
    expect(fs.existsSync(path.join(root, 'Secret/Plan.md'))).toBe(true);
  });

  test('a note linking to hidden notes cannot be replaced in full', () => {
    const r = call('write_note', { path: 'Notes/Public.md', content: 'gone', mode: 'overwrite' });
    expect(r.isError).toBe(true);
    expect(get('Notes/Public.md')).toContain('[[Plan|the plan]]');
  });
});

describe('projects', () => {
  test('list and read', () => {
    expect(call('list_projects').text).toBe('- Alpha (active, high priority) — next: Write tests');
    expect(call('list_projects', { status: 'completed' }).text).toContain('Beta');
    const p = call('get_project', { project: 'alpha' }).text;
    expect(p).toContain('# Project: Alpha');
    expect(p).toContain('Linked from: [[Public]]');
  });

  test('a .clarity file links a working folder; link_folder writes one', () => {
    expect(call('current_project').text).toContain('not linked to a project');
    expect(call('link_folder', { project: 'Alpha' }).isError).toBe(false);
    expect(fs.readFileSync(path.join(repo, '.clarity'), 'utf8')).toBe('project: Alpha\n');
    const sub = path.join(repo, 'src');
    fs.mkdirSync(sub);
    expect(call('current_project', {}, sub).text).toContain('# Project: Alpha');
  });

  test('log, next actions and outputs', () => {
    call('add_research_entry', { project: 'Alpha', text: 'Wired the server\n- Decided on stdio' });
    call('add_research_entry', { project: 'Alpha', text: 'Wrote tests' });
    call('add_next_action', { project: 'Alpha', text: 'Write docs' });
    expect(call('complete_next_action', { project: 'Alpha', text: 'tests' }).isError).toBe(false);
    expect(call('complete_next_action', { project: 'Alpha', text: 'nope' }).isError).toBe(true);
    call('link_output', { project: 'Alpha', note: 'Notes/Plain.md' });
    const md = get('Clarity/Projects/Alpha.md');
    expect(md).toContain('## Research & ideas\n### 2026-11-30\n- Wired the server\n- Decided on stdio\n- Wrote tests\n');
    expect(md).toContain('- [x] Write tests\n- [ ] Ship\n- [ ] Write docs\n');
    expect(md).toContain('## Outputs\n- [[Plain]]\n');
  });

  test('an unknown project lists the ones there are', () => {
    const r = call('get_project', { project: 'Gamma' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('- Alpha');
  });
});

describe('notes', () => {
  test('create, append, replace and overwrite with a backup', () => {
    expect(call('write_note', { path: 'Notes/New', content: 'one' }).text).toBe('Created Notes/New.md.');
    expect(call('write_note', { path: 'Notes/New.md', content: 'again' }).isError).toBe(true);
    call('write_note', { path: 'Notes/New.md', content: 'two', mode: 'append' });
    expect(get('Notes/New.md')).toBe('one\ntwo\n');
    expect(call('replace_in_note', { path: 'New', find: 'two', replace: 'three' }).text).toBe('Updated Notes/New.md.');
    expect(call('replace_in_note', { path: 'New', find: 'missing', replace: 'x' }).isError).toBe(true);
    const r = call('write_note', { path: 'Notes/New.md', content: 'fresh', mode: 'overwrite' });
    expect(get('Notes/New.md')).toBe('fresh\n');
    const backups = fs.readdirSync(path.join(root, '.obsidian/plugins/clarity/ai-backups'));
    expect(backups).toHaveLength(1);
    expect(fs.readFileSync(path.join(root, '.obsidian/plugins/clarity/ai-backups', backups[0]), 'utf8')).toBe('one\nthree\n');
    expect(r.text).toContain('previous text was saved');
  });

  test('delete moves the note to .trash', () => {
    expect(call('delete_note', { path: 'Plain' }).text).toBe('Moved Notes/Plain.md to .trash/Plain.md.');
    expect(fs.readFileSync(path.join(root, '.trash/Plain.md'), 'utf8')).toBe('plain words\n');
    expect(call('read_note', { path: 'Plain' }).isError).toBe(true);
  });

  test('today', () => {
    expect(call('get_today').text).toContain('No daily note');
    put('Clarity/Daily/2026-11-30.md', '## Reminders\n- 08:30 Inbox\n\n## Tasks\n- [ ] Call\n\n## Habits\n- [x] Walk\n\n## Notes\n');
    call('add_task', { text: 'Email' });
    const t = call('get_today').text;
    expect(t).toContain('- 08:30 Inbox');
    expect(t).toContain('- [ ] Call\n- [ ] Email');
    expect(t).toContain('- [x] Walk');
  });
});
