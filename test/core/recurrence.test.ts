import { describe, expect, test } from 'vitest';
import {
  PLANNER_TEMPLATE, appliesOn, cadenceLabel, formatPlannerLine, itemsForDate, parsePlanner, parsePlannerLine, upcomingAgenda,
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
