import { expect, test } from 'vitest';
import { habitStreak, weekRings } from '../../src/core/streaks';
import { protoDoneOn, PROTO_PLANNER } from './fixtures';

test('habitStreak counts back from today, or from yesterday when not done today', () => {
  expect(habitStreak('Read 20 minutes', '2026-11-14', protoDoneOn)).toBe(7);
  expect(habitStreak('Walk outside', '2026-11-14', protoDoneOn)).toBe(2);
  expect(habitStreak('Phone off by 22:00', '2026-11-14', protoDoneOn)).toBe(0);
});

test('weekRings covers the Sunday-start week', () => {
  const rings = weekRings('2026-11-14', PROTO_PLANNER.habits, protoDoneOn);
  expect(rings.map((r) => r.date)).toEqual(['2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14']);
  expect(rings.every((r) => !r.future)).toBe(true);
  expect(rings[0].ratio).toBe(1);
  expect(rings[3].ratio).toBeCloseTo(1 / 3);
});

test('weekRings marks days after today as future with ratio 0', () => {
  const rings = weekRings('2026-11-11', PROTO_PLANNER.habits, protoDoneOn);
  expect(rings[4]).toEqual({ date: '2026-11-12', ratio: 0, future: true });
});

test('weekRings with no habits', () => {
  expect(weekRings('2026-11-14', [], protoDoneOn).every((r) => r.ratio === 0)).toBe(true);
});
