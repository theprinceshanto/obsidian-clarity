import { describe, expect, test } from 'vitest';
import { daysBetween, daysInMonth, fromDateKey, isDateKey, shiftDateKey, toDateKey, weekdayOf } from '../../src/core/dates';

describe('dates', () => {
  test('shiftDateKey crosses month ends', () => {
    expect(shiftDateKey('2026-02-28', 1)).toBe('2026-03-01');
    expect(shiftDateKey('2026-03-01', -1)).toBe('2026-02-28');
  });

  test('daysInMonth', () => {
    expect(daysInMonth('2026-02-10')).toBe(28);
    expect(daysInMonth('2028-02-10')).toBe(29);
    expect(daysInMonth('2026-11-14')).toBe(30);
  });

  test('weekdayOf uses 0 = Sunday', () => {
    expect(weekdayOf('2026-11-14')).toBe(6);
    expect(weekdayOf('2026-11-15')).toBe(0);
  });

  test('daysBetween', () => {
    expect(daysBetween('2026-11-14', '2026-11-30')).toBe(16);
    expect(daysBetween('2026-11-30', '2026-11-14')).toBe(-16);
  });

  test('isDateKey rejects impossible dates', () => {
    expect(isDateKey('2026-11-14')).toBe(true);
    expect(isDateKey('2026-13-01')).toBe(false);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('Meeting notes')).toBe(false);
  });

  test('toDateKey and fromDateKey round-trip in local time', () => {
    expect(toDateKey(fromDateKey('2026-01-05'))).toBe('2026-01-05');
    expect(toDateKey(new Date(2026, 10, 14, 23, 59))).toBe('2026-11-14');
  });
});
