// Which of today's reminders should fire now.

import type { Reminder } from './types';

export const DUE_WINDOW_MINUTES = 15;

export const minutesOf = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export const reminderKey = (dateKey: string, r: Reminder): string => `${dateKey}|${r.time}|${r.text}`;

/** Reminders whose time has come within the last `window` minutes and that have not fired yet. */
export function dueReminders(reminders: Reminder[], dateKey: string, nowMinutes: number, fired: Set<string>, window = DUE_WINDOW_MINUTES): Reminder[] {
  return reminders.filter((r) => {
    const t = minutesOf(r.time);
    return nowMinutes >= t && nowMinutes - t <= window && !fired.has(reminderKey(dateKey, r));
  });
}

/** Index of the first reminder at or after now, or -1 when all have passed. Expects reminders sorted by time. */
export const nextReminderIndex = (reminders: Reminder[], nowMinutes: number): number =>
  reminders.findIndex((r) => minutesOf(r.time) >= nowMinutes);
