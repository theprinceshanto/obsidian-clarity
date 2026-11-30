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
    expect(call('current_project').text).toContain('not linked to Clarity');
    expect(call('link_folder', { folder: repo, project: 'Alpha' }).isError).toBe(false);
    expect(fs.readFileSync(path.join(repo, '.clarity'), 'utf8')).toBe('project: Alpha\n');
    const sub = path.join(repo, 'src');
    fs.mkdirSync(sub);
    expect(call('current_project', {}, sub).text).toContain('# Project: Alpha');
  });

  test('a folder linked to an area picks among its projects', () => {
    put('Clarity/Areas/Jonodut.md', '---\nclarity: area\n---\n## Purpose\nA product.\n\n## Bound projects\n```clarity-projects\n```\n');
    const bill = PROJECT.replace('priority: high', 'priority: high\narea: "[[Jonodut]]"');
    expect(call('link_folder', { folder: repo, area: 'jonodut' }).text).toContain('to the area Jonodut');
    expect(fs.readFileSync(path.join(repo, '.clarity'), 'utf8')).toBe('area: Jonodut\n');

    let r = call('current_project').text;
    expect(r).toContain('# Area: Jonodut');
    expect(r).toContain('A product.');
    expect(r).not.toContain('clarity-projects');
    expect(r).toContain('no active project');

    put('Clarity/Projects/Billing.md', bill);
    expect(call('current_project').text).toContain('its one active project:\n\n# Project: Billing');

    put('Clarity/Projects/Onboarding.md', bill);
    put('Clarity/Projects/Old.md', bill.replace('status: active', 'status: completed'));
    r = call('current_project').text;
    expect(r).toContain('- Billing (active');
    expect(r).toContain('- Onboarding (active');
    expect(r).not.toContain('- Old');
    expect(r).toContain('call current_project again');
    expect(call('current_project', { project: 'onboarding' }).text).toContain('# Project: Onboarding');
    expect(call('current_project', { project: 'Alpha' }).text).toContain('Alpha is not in the Jonodut area');

    // a new project in the area keeps the area link
    expect(call('create_project', { title: 'Referrals', area: 'Jonodut', link_folder: true, folder: repo }).text).toContain('links the area Jonodut, which now includes it');
    expect(fs.readFileSync(path.join(repo, '.clarity'), 'utf8')).toBe('area: Jonodut\n');
    expect(call('link_folder', { folder: repo, area: 'Jonodut', project: 'Billing' }).isError).toBe(true);
    expect(call('link_folder', { folder: repo, area: 'Nope' }).isError).toBe(true);
  });

  test('projects in several areas, and areas inside areas', () => {
    put('Clarity/Areas/Workshop.md', '---\nclarity: area\n---\n## Purpose\nBuild things.\n');
    put('Clarity/Areas/Venture.md', '---\nclarity: area\n---\n');
    expect(call('create_area', { name: 'Jonodut', parent: 'workshop', purpose: 'A product.' }).text).toBe('Created area Jonodut at Clarity/Areas/Jonodut.md, inside Workshop.');
    expect(get('Clarity/Areas/Jonodut.md')).toContain('parent: "[[Workshop]]"');
    expect(get('Clarity/Areas/Workshop.md')).toContain('## Sub-areas\n```clarity-subareas\n```\n');

    call('create_project', { title: 'Billing', areas: ['Jonodut', 'Venture'] });
    expect(get('Clarity/Projects/Billing.md')).toContain('area:\n  - "[[Jonodut]]"\n  - "[[Venture]]"\n');
    call('create_project', { title: 'Tooling', area: 'Workshop' });

    expect(call('list_areas').text).toBe('- Venture (1 active project)\n- Workshop (2 active projects)\n  - Jonodut (1 active project)');

    call('link_folder', { folder: repo, area: 'Workshop' });
    const r = call('current_project').text;
    expect(r).toContain('Areas inside it: Jonodut');
    expect(r).toContain('- Billing (active, medium priority) [via Jonodut]');
    expect(r).toContain('- Tooling (active, medium priority)\n');

    // a project in a sub-area keeps the parent's folder link
    expect(call('create_project', { title: 'Referrals', area: 'Jonodut', link_folder: true, folder: repo }).text).toContain('links the area Workshop');

    expect(call('set_area_parent', { area: 'Workshop', parent: 'Jonodut' }).isError).toBe(true);
    expect(call('set_area_parent', { area: 'Jonodut', parent: 'Venture' }).text).toBe('Jonodut now sits inside Venture.');
    expect(get('Clarity/Areas/Venture.md')).toContain('## Sub-areas');
    expect(get('Clarity/Areas/Jonodut.md')).toMatch(/^---\nclarity: area\nid: \S+\nparent: "\[\[Venture\]\]"\n---\n/);
    expect(call('set_area_parent', { area: 'Jonodut' }).text).toBe('Jonodut is now a top-level area.');
    expect(get('Clarity/Areas/Jonodut.md')).not.toContain('parent:');
    expect(call('create_project', { title: 'X', areas: ['Nope'] }).isError).toBe(true);
  });

  test('promote a project to an area inside its own area', () => {
    put('Clarity/Areas/Workshop.md', '---\nclarity: area\n---\n## Purpose\nBuild.\n\n## Bound projects\n```clarity-projects\n```\n');
    call('create_project', { title: 'Jonodut', area: 'Workshop', purpose: 'A reading app.' });
    call('add_research_entry', { project: 'Jonodut', text: 'Shipped beta' });
    call('link_folder', { folder: repo, project: 'Jonodut' });

    const r = call('promote_project', { project: 'jonodut' });
    expect(r.text).toContain('Jonodut is now an area inside Workshop, at Clarity/Areas/Jonodut.md');
    expect(fs.existsSync(path.join(root, 'Clarity/Projects/Jonodut.md'))).toBe(false);
    const md = get('Clarity/Areas/Jonodut.md');
    expect(md).toMatch(/^---\nclarity: area\nid: \S+\nparent: "\[\[Workshop\]\]"\npromoted: 2026-11-30\n---\n## Purpose\nA reading app.\n\n## Standards\n/);
    expect(md).toContain('- Shipped beta');
    expect(md).toContain('```clarity-projects');
    expect(get('Clarity/Areas/Workshop.md')).toContain('## Sub-areas');
    expect(call('promote_project', { project: 'Jonodut' }).text).toContain('already an area');

    // a folder linked to the old project now loads the area; the log tools still reach it by name
    expect(call('current_project').text).toContain('# Area: Jonodut');
    expect(call('current_project').text).toContain('Promoted from a project on 2026-11-30. It keeps working like a project');
    expect(call('get_project', { project: 'jono' }).text).toContain('# Area: Jonodut\nPromoted from a project on 2026-11-30');
    expect(call('list_projects').text).toContain('Promoted to areas, still worked like projects:\n- Jonodut (area since 2026-11-30)');
    expect(call('list_areas').text).toContain('- Jonodut (0 active projects; promoted from a project on 2026-11-30)');
    expect(call('get_project', { project: 'nothing like it' }).text).toContain('- Jonodut (promoted to an area on 2026-11-30)');
    expect(call('add_research_entry', { project: 'Jonodut', text: 'After promotion' }).isError).toBe(false);
    expect(get('Clarity/Areas/Jonodut.md')).toContain('- After promotion');

    call('add_to_area', { area: 'Jonodut', section: 'standards', text: 'Ship weekly\nTest on real phones' });
    expect(call('add_to_area', { area: 'Jonodut', section: 'open_questions', text: 'Freemium or trial?' }).text).toContain('Use add_research_entry');
    const area = get('Clarity/Areas/Jonodut.md');
    expect(area).toContain('## Standards\n- Ship weekly\n- Test on real phones\n');
    expect(area).not.toContain('## Open questions');
    expect(area).not.toContain('## Observations');

    expect(call('bind_note_to_area', { note: 'Plain', area: 'Jonodut' }).text).toBe('Bound Plain to Jonodut.');
    expect(get('Notes/Plain.md')).toBe('---\narea: "[[Jonodut]]"\n---\nplain words\n');
    call('bind_note_to_area', { note: 'Plain', area: 'Workshop' });
    expect(get('Notes/Plain.md')).toContain('area:\n  - "[[Jonodut]]"\n  - "[[Workshop]]"\n');
    call('bind_note_to_area', { note: 'Plain', area: 'Jonodut', bound: false });
    call('bind_note_to_area', { note: 'Plain', area: 'Workshop', bound: false });
    expect(get('Notes/Plain.md')).toBe('plain words\n');
    expect(call('bind_note_to_area', { note: 'Clarity/Areas/Workshop.md', area: 'Jonodut' }).isError).toBe(true);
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

  test('create a project, filled in and linked to the working folder', () => {
    put('Clarity/Areas/Writing.md', '---\nclarity: area\n---\n');
    const r = call('create_project', {
      title: 'Gamma launch', purpose: 'Launch Gamma.', next_actions: ['Draft plan', 'Book venue'], area: 'writing', priority: 'high', deadline: '2027-01-15', link_folder: true, folder: repo,
    });
    expect(r.text).toContain('Created project Gamma launch at Clarity/Projects/Gamma launch.md.');
    const md = get('Clarity/Projects/Gamma launch.md');
    expect(md).toMatch(/^---\nclarity: project\nid: \S+\nstatus: active\npriority: high\narea: "\[\[Writing\]\]"\ndeadline: 2027-01-15\n---\n/);
    expect(md).toContain('## Purpose\nLaunch Gamma.\n');
    expect(md).toContain('## Next actions\n- [ ] Draft plan\n- [ ] Book venue\n');
    expect(md).toContain('```clarity-resources');
    expect(fs.readFileSync(path.join(repo, '.clarity'), 'utf8')).toBe('project: Gamma launch\n');
    expect(call('current_project').text).toContain('# Project: Gamma launch');
    expect(call('create_project', { title: 'gamma LAUNCH' }).isError).toBe(true);
    expect(call('create_project', { title: 'Delta', area: 'Nope' }).text).toContain('- Writing');
    expect(call('create_project', { title: 'Delta', deadline: 'soon' }).isError).toBe(true);
    expect(fs.existsSync(path.join(root, 'Clarity/Projects/Delta.md'))).toBe(false);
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

  test('create each Clarity note type', () => {
    const card = call('create_card', {
      type: 'insight', title: 'Small batches win', text: 'Ship less, more often.', possible_use: 'Planning talks.',
      links: [{ note: 'Plain', direction: 'downstream', reason: 'Example' }],
    });
    expect(card.text).toBe('Created insight Small batches win at Clarity/Knowledge/Insights/Small batches win.md.');
    const insight = get('Clarity/Knowledge/Insights/Small batches win.md');
    expect(insight).toContain('clarity: insight');
    expect(insight).toContain('status: linked');
    expect(insight).toContain('## Short explanation\nShip less, more often.\n');
    expect(insight).toContain('## Possible use\nPlanning talks.\n');
    expect(insight).toContain('## Connections\n- [[Plain]] · downstream · Example\n');

    call('create_card', { type: 'idea', title: 'Thread on batches', text: 'A thread.', context: 'From work.', possible_output: 'X thread', format: 'thread' });
    const idea = get('Clarity/Knowledge/Ideas/Thread on batches.md');
    expect(idea).toContain('status: raw');
    expect(idea).toContain('format: thread');
    expect(idea).toContain('## Context\nFrom work.\n');
    expect(idea).toContain('## Possible output\nX thread\n');

    call('create_card', { type: 'reference', title: 'Review checklist', text: 'Check inbox.', category: 'checklist' });
    expect(get('Clarity/Knowledge/Reference/Review checklist.md')).toMatch(/category: checklist[\s\S]*---\nCheck inbox.\n$/);
    expect(call('create_card', { type: 'reference', title: 'X', links: [{ note: 'Plain' }] }).isError).toBe(true);
    expect(call('create_card', { type: 'idea', title: 'Y', links: [{ note: 'Plan' }] }).isError).toBe(true);
    expect(call('create_card', { type: 'idea', title: 'Small batches win' }).isError).toBe(false);
    expect(call('create_card', { type: 'insight', title: 'Small batches win' }).isError).toBe(true);

    call('create_area', { name: 'Health', purpose: 'Stay strong.', standards: ['Walk daily', 'Sleep by 11'] });
    const area = get('Clarity/Areas/Health.md');
    expect(area).toContain('clarity: area');
    expect(area).toContain('## Purpose\nStay strong.\n');
    expect(area).toContain('## Standards\n- Walk daily\n- Sleep by 11\n');
    expect(area).toContain('```clarity-projects');

    expect(call('create_action', { name: 'Call Sam', notes: ['Plain', 'Public'] }).text).toBe('Created action Call Sam at Clarity/Knowledge/Actions/Call Sam.md, linking Plain, Public.');
    expect(get('Clarity/Knowledge/Actions/Call Sam.md')).toContain('## Linked notes\n- [[Plain]]\n- [[Public]]\n');
    expect(call('create_action', { name: 'Z', notes: ['Private'] }).isError).toBe(true);

    put('Clarity/Planner.md', '## Reminder & Recurring Tasks\n- [daily 08:30] Inbox\n\n## Habits\n- Walk\n');
    expect(call('create_daily_note').text).toBe('Created the daily note Clarity/Daily/2026-11-30.md.');
    const daily = get('Clarity/Daily/2026-11-30.md');
    expect(daily).toContain('clarity: daily');
    expect(daily).toContain('- 08:30 Inbox');
    expect(daily).toContain('- [ ] Walk');
    expect(call('create_daily_note').isError).toBe(true);
    expect(call('create_daily_note', { date: 'tomorrow' }).isError).toBe(true);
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
