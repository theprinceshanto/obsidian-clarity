import { expect, test } from 'vitest';
import { dueReminders, minutesOf, nextReminderIndex, reminderKey } from '../../src/core/reminders';

const R = [
  { time: '08:30', text: 'Process inbox' },
  { time: '10:00', text: 'Weekly review' },
  { time: '18:00', text: 'Call Mum' },
];

test('minutesOf', () => {
  expect(minutesOf('08:30')).toBe(510);
  expect(minutesOf('00:00')).toBe(0);
});

test('dueReminders fires within 15 minutes after the time, once', () => {
  const fired = new Set<string>();
  expect(dueReminders(R, '2026-11-14', minutesOf('09:59'), fired)).toEqual([]);
  expect(dueReminders(R, '2026-11-14', minutesOf('10:00'), fired)).toEqual([R[1]]);
  expect(dueReminders(R, '2026-11-14', minutesOf('10:15'), fired)).toEqual([R[1]]);
  expect(dueReminders(R, '2026-11-14', minutesOf('10:16'), fired)).toEqual([]);
  fired.add(reminderKey('2026-11-14', R[1]));
  expect(dueReminders(R, '2026-11-14', minutesOf('10:05'), fired)).toEqual([]);
});

test('reminderKey depends on date, time and text', () => {
  expect(reminderKey('2026-11-14', R[0])).not.toBe(reminderKey('2026-11-15', R[0]));
  expect(reminderKey('2026-11-14', R[0])).toBe('2026-11-14|08:30|Process inbox');
});

test('nextReminderIndex', () => {
  expect(nextReminderIndex(R, minutesOf('07:00'))).toBe(0);
  expect(nextReminderIndex(R, minutesOf('09:41'))).toBe(1);
  expect(nextReminderIndex(R, minutesOf('10:00'))).toBe(1);
  expect(nextReminderIndex(R, minutesOf('19:00'))).toBe(-1);
});
