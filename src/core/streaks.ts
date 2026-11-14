// Habit streaks and the week of habit rings shown in the Today view.

import { shiftDateKey, weekdayOf } from './dates';

export type DoneOn = (dateKey: string, name: string) => boolean;

/** Consecutive days the habit was done, counting back from today (or from yesterday if not yet done today). */
export function habitStreak(name: string, todayKey: string, doneOn: DoneOn, maxDays = 3660): number {
  let day = doneOn(todayKey, name) ? todayKey : shiftDateKey(todayKey, -1);
  let n = 0;
  // Bounded so callers that only loaded a window of history can show "N+" at the cap.
  while (n < maxDays && doneOn(day, name)) {
    n++;
    day = shiftDateKey(day, -1);
  }
  return n;
}

export function weekRings(todayKey: string, habits: string[], doneOn: DoneOn): { date: string; ratio: number; future: boolean }[] {
  const start = shiftDateKey(todayKey, -weekdayOf(todayKey));
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftDateKey(start, i);
    const future = date > todayKey;
    const done = future || habits.length === 0 ? 0 : habits.filter((h) => doneOn(date, h)).length;
    return { date, ratio: habits.length ? done / habits.length : 0, future };
  });
}
