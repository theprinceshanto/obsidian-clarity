/// <reference types="node" />
// The audit fixes: settings that fail closed, masking everywhere, the edit guard, folder links and backups.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/config';
import { runTool, type ToolContext } from '../../src/mcp/tools';
import { ToolError, VaultAccess } from '../../src/mcp/vault';

let root = '';
let plugin = '';
const put = (rel: string, text: string): void => {
  const a = path.join(root, rel);
  fs.mkdirSync(path.dirname(a), { recursive: true });
  fs.writeFileSync(a, text);
};
const vault = (busyMs = 0): VaultAccess =>
  new VaultAccess(root, { ...DEFAULT_SETTINGS, aiHidden: ['Bank.md'] }, path.join(plugin, 'ai-backups'), { busyMs });
const call = (name: string, args: Record<string, unknown> = {}, v = vault()): { text: string; isError: boolean } =>
  runTool(name, args, { vault: v, cwd: root, today: '2026-11-30' } satisfies ToolContext);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-safety-'));
  plugin = path.join(root, '.obsidian/plugins/clarity');
  fs.mkdirSync(plugin, { recursive: true });
  put('Bank.md', 'account 123\n');
  put('Clarity/Projects/Alpha.md', '---\nclarity: project\nstatus: active\n---\n## Next actions\n- [ ] Email [[Bank|the bank]]\n\n## Research & ideas\n');
  put('Clarity/Areas/Health.md', '---\nclarity: area\n---\n## Purpose\n\n## Observations\n');
  put('Clarity/Daily/2026-11-30.md', '## Reminders\n- 09:00 Call [[Bank]]\n\n## Tasks\n- [ ] Pay [[Bank]]\n\n## Habits\n');
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('settings fail closed', () => {
  test('a half-written settings file stops the call instead of showing hidden notes', () => {
    fs.writeFileSync(path.join(plugin, 'data.json'), '{"aiHidden":["Bank.md"');
    expect(() => VaultAccess.load(root, plugin)).toThrow(ToolError);
    fs.writeFileSync(path.join(plugin, 'data.json'), '{"aiHidden":"Bank.md"}');
    expect(() => VaultAccess.load(root, plugin)).toThrow(/damaged/);
    fs.writeFileSync(path.join(plugin, 'data.json'), '{"aiHidden":["Bank.md"]}');
    expect(VaultAccess.load(root, plugin).settings.aiHidden).toEqual(['Bank.md']);
  });
});

describe('hidden names never leak', () => {
  test('next actions, today and errors are masked', () => {
    for (const [name, args] of [['list_projects', {}], ['get_today', {}], ['complete_next_action', { project: 'Alpha', text: 'nothing' }]] as const) {
      const out = call(name, args).text;
      expect(out, name).not.toMatch(/Bank|the bank/);
      expect(out, name).toContain('[[hidden note]]');
    }
  });
});

describe('plain areas', () => {
  test('project tools do not grow a research log in an area', () => {
    const r = call('add_research_entry', { project: 'Health', text: 'x' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('add_to_area');
    expect(fs.readFileSync(path.join(root, 'Clarity/Areas/Health.md'), 'utf8')).not.toContain('Research');
  });
});

describe('edit guard', () => {
  test('a note changed between reading and writing is not overwritten', () => {
    const v = vault();
    v.raw('Clarity/Projects/Alpha.md');
    put('Clarity/Projects/Alpha.md', 'changed in Obsidian\n');
    expect(() => v.write('Clarity/Projects/Alpha.md', 'from the AI\n')).toThrow(/changed while you were working/);
    expect(fs.readFileSync(path.join(root, 'Clarity/Projects/Alpha.md'), 'utf8')).toBe('changed in Obsidian\n');
  });

  test('a note edited seconds ago by someone else waits; our own recent write does not', () => {
    put('Notes/Busy.md', 'typing\n');
    expect(call('write_note', { path: 'Notes/Busy.md', content: 'more', mode: 'append' }, vault(60_000)).text).toContain('being edited in Obsidian');
    put('Notes/Mine.md', 'x\n');
    const old = Date.now() / 1000 - 120;
    fs.utimesSync(path.join(root, 'Notes/Mine.md'), old, old);
    expect(call('write_note', { path: 'Notes/Mine.md', content: 'one', mode: 'append' }, vault(60_000)).isError).toBe(false);
    expect(call('write_note', { path: 'Notes/Mine.md', content: 'two', mode: 'append' }, vault(60_000)).isError).toBe(false);
  });
});

describe('folder links', () => {
  test('need an explicit folder and refuse the home folder or a drive root', () => {
    expect(call('link_folder', { project: 'Alpha' }).text).toContain('Pass "folder"');
    expect(call('link_folder', { project: 'Alpha', folder: os.homedir() }).text).toContain("Won't link");
    expect(call('link_folder', { project: 'Alpha', folder: path.parse(root).root }).text).toContain("Won't link");
    expect(call('link_folder', { project: 'Alpha', folder: 'relative/path' }).text).toContain('full path');
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'clarity-repo-'));
    expect(call('link_folder', { project: 'Alpha', folder: repo }).isError).toBe(false);
    fs.rmSync(repo, { recursive: true, force: true });
  });
});

describe('backups', () => {
  test('old backups are cleared when a new one is made', () => {
    const dir = path.join(plugin, 'ai-backups');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'old'), 'x');
    const old = Date.now() / 1000 - 40 * 24 * 60 * 60;
    fs.utimesSync(path.join(dir, 'old'), old, old);
    put('Notes/Page.md', 'v1\n');
    call('write_note', { path: 'Notes/Page.md', content: 'v2', mode: 'overwrite' });
    const left = fs.readdirSync(dir);
    expect(left).not.toContain('old');
    expect(left).toHaveLength(1);
  });
});
