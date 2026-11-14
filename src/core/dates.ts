// Date keys are YYYY-MM-DD in local time. Weekday numbering follows Date#getDay (0 = Sunday).

const pad = (n: number): string => String(n).padStart(2, '0');

export const toDateKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const fromDateKey = (k: string): Date => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const isDateKey = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && toDateKey(fromDateKey(s)) === s;

export const shiftDateKey = (k: string, days: number): string => {
  const d = fromDateKey(k);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
};

export const daysInMonth = (k: string): number => {
  const d = fromDateKey(k);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
};

export const weekdayOf = (k: string): number => fromDateKey(k).getDay();

export const daysBetween = (a: string, b: string): number =>
  Math.round((fromDateKey(b).getTime() - fromDateKey(a).getTime()) / 86_400_000);
