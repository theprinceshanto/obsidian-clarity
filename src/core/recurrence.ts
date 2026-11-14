// Planner syntax and recurrence rules.
// Line formats: `- [daily] text`, `- [daily 08:30] text`, `- [weekly:Sat 10:00] text`, `- [monthly:15] text`,
// `- [once:2026-11-20 15:00] text` (one time, on that date).

import { daysInMonth, fromDateKey, isDateKey, shiftDateKey, toDateKey } from './dates';
import { findSection, sectionLines } from './sections';
import { HEADINGS, type Cadence, type Planner, type RecurringItem } from './types';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LIST_ITEM = /^\s*[-*+]\s+(.*)$/;
const MARKER = /^\[([^\]\s]+)(?:\s+([^\]\s]+))?\]\s+(.*\S)\s*$/;

type ParseResult = { item: RecurringItem } | { error: string };

export const validTime = (t: string): boolean => {
  const m = /^(\d{2}):(\d{2})$/.exec(t);
  return !!m && Number(m[1]) <= 23 && Number(m[2]) <= 59;
};

function parseItem(rest: string): ParseResult {
  const m = MARKER.exec(rest);
  if (!m) return { error: 'Expected a schedule in brackets, like [daily] or [weekly:Sat 10:00], then the text.' };
  const [, schedule, time, text] = m;
  if (time !== undefined && !validTime(time)) return { error: `"${time}" is not a 24-hour time like 08:30.` };
  const withTime = (item: RecurringItem): ParseResult => ({ item: time ? { ...item, time } : item });

  if (schedule === 'daily') return withTime({ text, cadence: 'daily' });
  const [kind, arg] = schedule.split(':');
  if (kind === 'weekly') {
    const weekday = WEEKDAYS.findIndex((d) => d.toLowerCase() === (arg ?? '').toLowerCase());
    if (weekday < 0) return { error: `"${arg ?? ''}" is not a weekday. Use Sun, Mon, Tue, Wed, Thu, Fri or Sat.` };
    return withTime({ text, cadence: 'weekly', weekday });
  }
  if (kind === 'once') {
    if (!isDateKey(arg ?? '')) return { error: `"${arg ?? ''}" is not a date like 2026-11-20.` };
    return withTime({ text, cadence: 'once', date: arg });
  }
  if (kind === 'monthly') {
    const day = /^\d{1,2}$/.test(arg ?? '') ? Number(arg) : NaN;
    if (!(day >= 1 && day <= 31)) return { error: `"${arg ?? ''}" is not a day of the month from 1 to 31.` };
    return withTime({ text, cadence: 'monthly', dayOfMonth: day });
  }
  return { error: `"${schedule}" is not a schedule. Use daily, weekly:<day>, monthly:<day> or once:<date>.` };
}

export function parsePlannerLine(text: string): RecurringItem | null {
  const li = LIST_ITEM.exec(text);
  if (!li) return null;
  const r = parseItem(li[1]);
  return 'item' in r ? r.item : null;
}

export function formatPlannerLine(item: RecurringItem): string {
  const schedule =
    item.cadence === 'daily' ? 'daily'
      : item.cadence === 'weekly' ? `weekly:${WEEKDAYS[item.weekday ?? 0]}`
      : item.cadence === 'once' ? `once:${item.date ?? toDateKey(new Date())}`
      : `monthly:${item.dayOfMonth ?? 1}`;
  return `- [${schedule}${item.time ? ` ${item.time}` : ''}] ${item.text}`;
}

export function parsePlanner(md: string): { planner: Planner; problems: { line: number; text: string; reason: string }[] } {
  const recurring: RecurringItem[] = [];
  const problems: { line: number; text: string; reason: string }[] = [];
  for (const { text, line } of [...sectionLines(md, HEADINGS.recurring), ...sectionLines(md, HEADINGS.recurringLegacy)]) {
    const li = LIST_ITEM.exec(text);
    if (!li) continue;
    const r = parseItem(li[1]);
    if ('item' in r) recurring.push(r.item);
    else problems.push({ line, text, reason: r.error });
  }
  const habits: string[] = [];
  for (const { text } of sectionLines(md, HEADINGS.habits)) {
    const li = LIST_ITEM.exec(text);
    if (!li) continue;
    const name = li[1].replace(/^\[[ xX]\]\s+/, '').trim();
    if (name) habits.push(name);
  }
  return { planner: { recurring, habits }, problems };
}

export function appliesOn(item: RecurringItem, dateKey: string): boolean {
  const d = fromDateKey(dateKey);
  switch (item.cadence) {
    case 'daily':
      return true;
    case 'weekly':
      return d.getDay() === item.weekday;
    case 'monthly':
      return item.dayOfMonth !== undefined && d.getDate() === Math.min(item.dayOfMonth, daysInMonth(dateKey));
    case 'once':
      return item.date === dateKey;
    default:
      return false;
  }
}

export const itemsForDate = (items: RecurringItem[], dateKey: string): RecurringItem[] => items.filter((i) => appliesOn(i, dateKey));

export function upcomingAgenda(items: RecurringItem[], fromKey: string, days: number): { date: string; items: RecurringItem[] }[] {
  const out: { date: string; items: RecurringItem[] }[] = [];
  for (let i = 1; i <= days; i++) {
    const date = shiftDateKey(fromKey, i);
    const due = items.filter((it) => it.cadence !== 'daily' && appliesOn(it, date));
    if (due.length) out.push({ date, items: due });
  }
  return out;
}

export const cadenceLabel = (item: RecurringItem): string =>
  item.cadence === 'daily' ? 'daily'
    : item.cadence === 'weekly' ? `weekly on ${WEEKDAYS[item.weekday ?? 0]}`
    : item.cadence === 'once' ? `once on ${item.date}`
    : `monthly on day ${item.dayOfMonth}`;

export const PLANNER_TEMPLATE = [
  '---',
  'clarity: planner',
  '---',
  'New daily notes get every item below that applies to their date. Timed items also become reminders.',
  '',
  '## Reminder & Recurring Tasks',
  '- [daily 08:30] Process inbox',
  '- [daily] Write 300 words',
  '- [weekly:Sat 10:00] Weekly review',
  '- [monthly:15] Pay invoices',
  '',
  '## Habits',
  '- Read 20 minutes',
  '- Walk outside',
  '',
].join('\n');

/** The item with a new cadence: weekday and day-of-month carry over when there is one, else a sensible default. */
export function withCadence(item: RecurringItem, cadence: Cadence, today: string = toDateKey(new Date())): RecurringItem {
  const { text, time } = item;
  const base: RecurringItem = { text, cadence, ...(time ? { time } : {}) };
  if (cadence === 'weekly') return { ...base, weekday: item.weekday ?? 1 };
  if (cadence === 'monthly') return { ...base, dayOfMonth: item.dayOfMonth ?? 1 };
  if (cadence === 'once') return { ...base, date: item.date ?? today };
  return base;
}

/** The item with its time set, or removed when `time` is empty. */
export function withTime(item: RecurringItem, time: string): RecurringItem {
  const { time: _old, ...rest } = item;
  return validTime(time) ? { ...rest, time } : rest;
}

/** The heading this planner uses for its reminders and recurring tasks: the current name, or the older "Recurring". */
export function recurringHeading(md: string): string {
  if (!findSection(md, HEADINGS.recurring) && findSection(md, HEADINGS.recurringLegacy)) return HEADINGS.recurringLegacy;
  return HEADINGS.recurring;
}
