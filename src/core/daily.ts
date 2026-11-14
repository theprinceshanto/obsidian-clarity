// Daily notes: build, seed from the planner, parse, and add tasks.

import { daysBetween, isDateKey } from './dates';
import { itemsForDate, validTime } from './recurrence';
import { appendToSection, parseCheckLine, sectionLines } from './sections';
import { HEADINGS, type CheckItem, type DailyState, type Planner, type Reminder } from './types';

const REMINDER = /^\s*[-*+]\s+(\d{2}:\d{2})\s+(.*\S)\s*$/;
const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');

interface Seed {
  reminders: string[];
  tasks: string[];
  habits: string[];
}

function seedLines(dateKey: string, planner: Planner): Seed {
  const items = itemsForDate(planner.recurring, dateKey);
  const reminders: Reminder[] = items.filter((i) => i.time).map((i) => ({ time: i.time!, text: i.text }));
  reminders.sort((a, b) => a.time.localeCompare(b.time));
  return {
    reminders: reminders.map((r) => `- ${r.time} ${r.text}`),
    tasks: items.map((i) => `- [ ] ${i.text}`),
    habits: planner.habits.map((h) => `- [ ] ${h}`),
  };
}

export function buildDailyBody(dateKey: string, planner: Planner): string {
  const s = seedLines(dateKey, planner);
  const block = (heading: string, lines: string[]): string => [`## ${heading}`, ...lines].join('\n');
  return [
    block(HEADINGS.reminders, s.reminders),
    block(HEADINGS.tasks, s.tasks),
    block(HEADINGS.habits, s.habits),
    `## ${HEADINGS.notes}\n`,
  ].join('\n\n');
}

function parseReminders(md: string): Reminder[] {
  const out: Reminder[] = [];
  for (const { text } of sectionLines(md, HEADINGS.reminders)) {
    const m = REMINDER.exec(text);
    if (m && validTime(m[1])) out.push({ time: m[1], text: m[2] });
  }
  return out;
}

function parseChecks(md: string, heading: string): CheckItem[] {
  const out: CheckItem[] = [];
  for (const { text, line } of sectionLines(md, heading)) {
    const c = parseCheckLine(text);
    if (c) out.push({ ...c, line });
  }
  return out;
}

export function parseDaily(md: string, dateKey: string): DailyState {
  return {
    date: dateKey,
    reminders: parseReminders(md),
    tasks: parseChecks(md, HEADINGS.tasks),
    habits: parseChecks(md, HEADINGS.habits),
  };
}

/** Adds the planner's items for the date that the note does not already have. Never removes or edits lines. */
export function seedDailyMarkdown(md: string, dateKey: string, planner: Planner): string {
  const s = seedLines(dateKey, planner);
  const have = parseDaily(md, dateKey);
  const haveReminders = new Set(have.reminders.map((r) => `${r.time} ${norm(r.text)}`));
  const haveTasks = new Set(have.tasks.map((t) => norm(t.text)));
  const haveHabits = new Set(have.habits.map((h) => norm(h.text)));

  const reminders = s.reminders.filter((l) => {
    const m = REMINDER.exec(l)!;
    return !haveReminders.has(`${m[1]} ${norm(m[2])}`);
  });
  const tasks = s.tasks.filter((l) => !haveTasks.has(norm(parseCheckLine(l)!.text)));
  const habits = s.habits.filter((l) => !haveHabits.has(norm(parseCheckLine(l)!.text)));

  let out = md;
  out = appendToSection(out, HEADINGS.reminders, reminders);
  out = appendToSection(out, HEADINGS.tasks, tasks);
  out = appendToSection(out, HEADINGS.habits, habits);
  return out;
}

/**
 * Daily notes that appear on their own (core Daily notes, Templater, sync, paste) are seeded only when they are
 * for yesterday, today or tomorrow. Older notes arriving by sync or import keep their history untouched.
 */
export function shouldAutoSeed(dateKey: string, todayKey: string): boolean {
  if (!isDateKey(dateKey)) return false;
  return Math.abs(daysBetween(todayKey, dateKey)) <= 1;
}

/** Reads `seeded: true` from the note's own frontmatter text, so a stale metadata cache cannot cause a second seeding. */
export function hasSeededFlag(md: string): boolean {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  return !!m && /^seeded:\s*true\s*$/m.test(m[1]);
}

export const addTask =(md: string, text: string): string => appendToSection(md, HEADINGS.tasks, [`- [ ] ${text.trim()}`]);
