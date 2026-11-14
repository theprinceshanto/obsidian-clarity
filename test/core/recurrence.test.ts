import { describe, expect, test } from 'vitest';
import {
  PLANNER_TEMPLATE, appliesOn, cadenceLabel, formatPlannerLine, itemsForDate, parsePlanner, parsePlannerLine, recurringHeading, upcomingAgenda, withCadence, withTime,
} from '../../src/core/recurrence';
import type { RecurringItem } from '../../src/core/types';

const PROTO: RecurringItem[] = [
  { text: 'Process inbox', cadence: 'daily', time: '08:30' },
  { text: 'Write 300 words', cadence: 'daily' },
  { text: 'Weekly review', cadence: 'weekly', weekday: 6, time: '10:00' },
  { text: 'Call Mum', cadence: 'weekly', weekday: 0, time: '18:00' },
  { text: 'Pay studio invoices', cadence: 'monthly', dayOfMonth: 15 },
  { text: 'Back up the vault', cadence: 'monthly', dayOfMonth: 31 },
];

describe('planner lines', () => {
  test.each(['- [daily] text', '- [daily 08:30] text', '- [weekly:Sat 10:00] text', '- [monthly:15] text'])('round-trips %s', (l) => {
    expect(formatPlannerLine(parsePlannerLine(l)!)).toBe(l);
  });

  test('parses fields', () => {
    expect(parsePlannerLine('- [weekly:sat 10:00] Weekly review')).toEqual({ text: 'Weekly review', cadence: 'weekly', weekday: 6, time: '10:00' });
    expect(parsePlannerLine('* [monthly:31] Back up')).toEqual({ text: 'Back up', cadence: 'monthly', dayOfMonth: 31 });
  });

  test('rejects malformed lines', () => {
    expect(parsePlannerLine('- [yearly] x')).toBeNull();
    expect(parsePlannerLine('- [daily 25:00] x')).toBeNull();
    expect(parsePlannerLine('- [daily 08:60] x')).toBeNull();
    expect(parsePlannerLine('- [weekly:Funday] x')).toBeNull();
    expect(parsePlannerLine('- [monthly:0] x')).toBeNull();
    expect(parsePlannerLine('- [monthly:32] x')).toBeNull();
    expect(parsePlannerLine('- plain item')).toBeNull();
  });
});

describe('appliesOn', () => {
  test('appliesOn clamps monthly', () => {
    const item: RecurringItem = { text: 'x', cadence: 'monthly', dayOfMonth: 31 };
    expect(appliesOn(item, '2026-11-30')).toBe(true);
    expect(appliesOn(item, '2026-02-28')).toBe(true);
    expect(appliesOn(item, '2026-11-29')).toBe(false);
    expect(appliesOn(item, '2026-12-31')).toBe(true);
    expect(appliesOn(item, '2026-12-30')).toBe(false);
  });

  test('weekly sunday', () => {
    const item: RecurringItem = { text: 'x', cadence: 'weekly', weekday: 0 };
    expect(appliesOn(item, '2026-11-15')).toBe(true);
    expect(appliesOn(item, '2026-11-14')).toBe(false);
  });

  test('itemsForDate keeps planner order', () => {
    expect(itemsForDate(PROTO, '2026-11-14').map((i) => i.text)).toEqual(['Process inbox', 'Write 300 words', 'Weekly review']);
  });
});

test('upcomingAgenda skips daily items and empty days', () => {
  expect(upcomingAgenda(PROTO, '2026-11-14', 7)).toEqual([
    { date: '2026-11-15', items: [PROTO[3], PROTO[4]] },
    { date: '2026-11-21', items: [PROTO[2]] },
  ]);
});

test('cadenceLabel', () => {
  expect(cadenceLabel(PROTO[0])).toBe('daily');
  expect(cadenceLabel(PROTO[2])).toBe('weekly on Sat');
  expect(cadenceLabel(PROTO[4])).toBe('monthly on day 15');
});

describe('parsePlanner', () => {
  test('reads recurring items and habits', () => {
    const md = '---\nclarity: planner\n---\n## Recurring\n- [daily 08:30] Process inbox\n- [weekly:Sat 10:00] Weekly review\n\n## Habits\n- Read 20 minutes\n- [ ] Walk outside\n';
    const { planner, problems } = parsePlanner(md);
    expect(problems).toEqual([]);
    expect(planner.recurring.map((r) => r.text)).toEqual(['Process inbox', 'Weekly review']);
    expect(planner.habits).toEqual(['Read 20 minutes', 'Walk outside']);
  });

  test('parsePlanner reports bad lines', () => {
    const md = '## Recurring\n- [yearly] a\n- [daily 25:00] b\n- [weekly:Funday] c\n- [daily] ok\n';
    let result: ReturnType<typeof parsePlanner> | undefined;
    expect(() => { result = parsePlanner(md); }).not.toThrow();
    expect(result!.planner.recurring).toEqual([{ text: 'ok', cadence: 'daily' }]);
    expect(result!.problems.map((p) => p.line)).toEqual([1, 2, 3]);
    expect(result!.problems[0].text).toBe('- [yearly] a');
    expect(result!.problems.every((p) => p.reason.length > 0)).toBe(true);
  });

  test('template parses cleanly', () => {
    const { planner, problems } = parsePlanner(PLANNER_TEMPLATE);
    expect(problems).toEqual([]);
    expect(planner.recurring).toHaveLength(4);
    expect(planner.habits.length).toBeGreaterThanOrEqual(2);
    expect(PLANNER_TEMPLATE.startsWith('---\nclarity: planner\n---\n')).toBe(true);
  });
});

describe('withCadence and withTime', () => {
  test('switching cadence keeps the text and time and picks sensible defaults', () => {
    const daily: RecurringItem = { text: 'Review', cadence: 'daily', time: '10:00' };
    expect(withCadence(daily, 'weekly')).toEqual({ text: 'Review', cadence: 'weekly', time: '10:00', weekday: 1 });
    expect(withCadence(daily, 'monthly')).toEqual({ text: 'Review', cadence: 'monthly', time: '10:00', dayOfMonth: 1 });
    const monthly: RecurringItem = { text: 'Pay', cadence: 'monthly', dayOfMonth: 15 };
    expect(withCadence(monthly, 'daily')).toEqual({ text: 'Pay', cadence: 'daily' });
    expect(withCadence({ text: 'A', cadence: 'weekly', weekday: 6 }, 'weekly').weekday).toBe(6);
  });

  test('withTime sets, replaces and removes the time; a bad time removes it', () => {
    const item: RecurringItem = { text: 'A', cadence: 'daily' };
    expect(withTime(item, '08:30')).toEqual({ text: 'A', cadence: 'daily', time: '08:30' });
    expect(withTime({ ...item, time: '09:00' }, '')).toEqual(item);
    expect(withTime({ ...item, time: '09:00' }, '25:00')).toEqual(item);
  });

  test('a changed item formats back to a valid planner line', () => {
    const line = formatPlannerLine(withTime(withCadence({ text: 'Weekly review', cadence: 'daily' }, 'weekly'), '10:00'));
    expect(line).toBe('- [weekly:Mon 10:00] Weekly review');
    expect(parsePlannerLine(line)).toEqual({ text: 'Weekly review', cadence: 'weekly', weekday: 1, time: '10:00' });
  });
});

describe('one-time items and the section name', () => {
  test('a one-time item parses, formats and applies on its date only', () => {
    const item = parsePlannerLine('- [once:2026-11-20 15:00] Call the dentist');
    expect(item).toEqual({ text: 'Call the dentist', cadence: 'once', date: '2026-11-20', time: '15:00' });
    expect(formatPlannerLine(item!)).toBe('- [once:2026-11-20 15:00] Call the dentist');
    expect(appliesOn(item!, '2026-11-20')).toBe(true);
    expect(appliesOn(item!, '2026-11-21')).toBe(false);
    expect(appliesOn(item!, '2027-11-20')).toBe(false);
    expect(cadenceLabel(item!)).toBe('once on 2026-11-20');
  });

  test('a one-time item needs a real date', () => {
    expect(parsePlannerLine('- [once:2026-13-40] x')).toBeNull();
    expect(parsePlannerLine('- [once] x')).toBeNull();
    expect(parsePlanner('## Reminder & Recurring Tasks\n- [once:soon] x\n').problems[0].reason).toContain('not a date');
  });

  test('withCadence moves to and from one time', () => {
    const daily: RecurringItem = { text: 'A', cadence: 'daily', time: '09:00' };
    expect(withCadence(daily, 'once', '2026-11-14')).toEqual({ text: 'A', cadence: 'once', time: '09:00', date: '2026-11-14' });
    const once: RecurringItem = { text: 'A', cadence: 'once', date: '2026-11-20' };
    expect(withCadence(once, 'once', '2026-11-14').date).toBe('2026-11-20');
    expect(withCadence(once, 'weekly')).toEqual({ text: 'A', cadence: 'weekly', weekday: 1 });
  });

  test('one-time items show in the next 7 days and are seeded on their day', () => {
    const items: RecurringItem[] = [{ text: 'Call the dentist', cadence: 'once', date: '2026-11-20', time: '15:00' }];
    expect(upcomingAgenda(items, '2026-11-18', 7)).toEqual([{ date: '2026-11-20', items }]);
    expect(itemsForDate(items, '2026-11-20')).toEqual(items);
    expect(itemsForDate(items, '2026-11-19')).toEqual([]);
  });

  test('the planner reads both the new section name and the old one', () => {
    const line = '- [daily 08:30] Process inbox\n';
    expect(parsePlanner(`## Reminder & Recurring Tasks\n${line}`).planner.recurring).toHaveLength(1);
    expect(parsePlanner(`## Recurring\n${line}`).planner.recurring).toHaveLength(1);
    expect(recurringHeading(`## Recurring\n${line}`)).toBe('Recurring');
    expect(recurringHeading(`## Reminder & Recurring Tasks\n${line}`)).toBe('Reminder & Recurring Tasks');
    expect(recurringHeading('## Habits\n')).toBe('Reminder & Recurring Tasks');
  });

  test('the starter planner uses the new name', () => {
    expect(PLANNER_TEMPLATE).toContain('## Reminder & Recurring Tasks');
    expect(PLANNER_TEMPLATE).not.toContain('## Recurring');
  });
});
