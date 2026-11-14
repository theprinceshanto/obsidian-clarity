import { describe, expect, test } from 'vitest';
import { addTask, buildDailyBody, parseDaily, seedDailyMarkdown } from '../../src/core/daily';
import { sectionLines } from '../../src/core/sections';
import { PROTO_PLANNER } from './fixtures';

const DAY = '2026-11-14';

describe('buildDailyBody', () => {
  const body = buildDailyBody(DAY, PROTO_PLANNER);

  test('sections in order', () => {
    const order = ['## Reminders', '## Tasks', '## Habits', '## Notes'].map((h) => body.indexOf(h));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(body.startsWith('---')).toBe(false);
  });

  test('reminders sorted by time', () => {
    expect(sectionLines(body, 'Reminders').map((l) => l.text)).toEqual(['- 08:30 Process inbox', '- 10:00 Weekly review']);
  });

  test('tasks and habits unchecked', () => {
    expect(sectionLines(body, 'Tasks').map((l) => l.text)).toEqual(['- [ ] Process inbox', '- [ ] Write 300 words', '- [ ] Weekly review']);
    expect(sectionLines(body, 'Habits').map((l) => l.text)).toEqual(['- [ ] Read 20 minutes', '- [ ] Walk outside', '- [ ] Phone off by 22:00']);
  });
});

describe('seedDailyMarkdown', () => {
  test('seedDailyMarkdown merges into existing template and is idempotent', () => {
    const template = '---\nclarity: daily\n---\n## Tasks\n- [ ] Process inbox\n- [x] Custom thing\n\n## Notes\nMy own words.\n';
    const once = seedDailyMarkdown(template, DAY, PROTO_PLANNER);
    const tasks = sectionLines(once, 'Tasks').map((l) => l.text);
    expect(tasks).toEqual(['- [ ] Process inbox', '- [x] Custom thing', '- [ ] Write 300 words', '- [ ] Weekly review']);
    expect(once).toContain('My own words.');
    expect(sectionLines(once, 'Reminders').map((l) => l.text)).toEqual(['- 08:30 Process inbox', '- 10:00 Weekly review']);
    expect(sectionLines(once, 'Habits')).toHaveLength(3);
    expect(seedDailyMarkdown(once, DAY, PROTO_PLANNER)).toBe(once);
  });

  test('matching ignores case, spacing and check state', () => {
    const md = '## Tasks\n- [x]   process INBOX \n';
    const out = seedDailyMarkdown(md, DAY, { recurring: [{ text: 'Process inbox', cadence: 'daily' }], habits: [] });
    expect(out).toBe(md);
  });

  test('returns input unchanged when the planner is empty', () => {
    expect(seedDailyMarkdown('Hello\n', DAY, { recurring: [], habits: [] })).toBe('Hello\n');
  });
});

describe('parseDaily', () => {
  test('parseDaily tolerates variants', () => {
    const md = [
      '---', 'clarity: daily', '---',
      '## Reminders', '- 08:30 Process inbox', '- later Call back', '- 25:00 Bad time', '',
      '## tasks', '* [X] a', '', '- [ ] b', 'Some prose', '',
      '## Habits', '+ [x] Read',
    ].join('\n');
    const s = parseDaily(md, DAY);
    expect(s.date).toBe(DAY);
    expect(s.reminders).toEqual([{ time: '08:30', text: 'Process inbox' }]);
    expect(s.tasks).toEqual([{ text: 'a', done: true, line: 9 }, { text: 'b', done: false, line: 11 }]);
    expect(s.habits).toEqual([{ text: 'Read', done: true, line: 15 }]);
  });

  test('empty note gives empty state', () => {
    expect(parseDaily('', DAY)).toEqual({ date: DAY, reminders: [], tasks: [], habits: [] });
  });
});

test('addTask appends to Tasks', () => {
  expect(addTask('## Tasks\n- [ ] a\n', 'b')).toBe('## Tasks\n- [ ] a\n- [ ] b\n');
});
