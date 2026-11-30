// Dated research entries inside a project's "Research & ideas" section:
//
//   ## Research & ideas
//   ### 2026-11-14
//   - what I found today
//   ### 2026-11-10
//   - an older entry
//
// Newest entries sit on top. Pure text logic; the Obsidian layer applies the edits and folds.

import { daysBetween } from './dates';
import { findSection } from './sections';
import { HEADINGS } from './types';

const DATED = /^###(?!#)\s+(\d{4}-\d{2}-\d{2})(?:\s.*)?$/;
const ANY_H3_OR_UP = /^#{1,3}(?!#)\s/;
const eolOf = (md: string): string => (md.includes('\r\n') ? '\r\n' : '\n');

export interface ResearchEntry {
  date: string;
  headingLine: number;
  /** Last line that belongs to the entry (trailing blank lines left out). */
  endLine: number;
}

export function researchEntries(md: string): ResearchEntry[] {
  const lines = md.split(eolOf(md));
  const s = findSection(md, HEADINGS.research);
  if (!s) return [];
  const out: ResearchEntry[] = [];
  for (let i = s.start; i < s.end; i++) {
    const m = DATED.exec(lines[i]);
    if (!m) continue;
    let next = s.end;
    for (let j = i + 1; j < s.end; j++) {
      if (ANY_H3_OR_UP.test(lines[j])) { next = j; break; }
    }
    let end = next - 1;
    while (end > i && lines[end].trim() === '') end--;
    out.push({ date: m[1], headingLine: i, endLine: end });
  }
  return out;
}

export interface Insertion {
  /** Line index the new lines go in front of (may equal the line count: append). */
  at: number;
  lines: string[];
  /** Where the cursor should land: the empty bullet of today's entry. */
  cursorLine: number;
  /** True when today's entry already existed and nothing is inserted. */
  existing: boolean;
}

/** Plans a new dated entry. Newest first: it goes above the first dated entry, or after any undated notes. */
export function planResearchEntry(md: string, date: string): Insertion {
  const lines = md.split(eolOf(md));
  const heading = `### ${date}`;
  const entries = researchEntries(md);
  const today = entries.find((e) => e.date === date);
  if (today) return { at: today.endLine + 1, lines: [], cursorLine: today.endLine, existing: true };

  const s = findSection(md, HEADINGS.research);
  if (!s) {
    // No section at all: add one at the end of the note.
    const atEnd = lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
    const block = [`## ${HEADINGS.research}`, heading, '- '];
    const pre = atEnd > 0 && lines[atEnd - 1]?.trim() !== '' ? [''] : [];
    return { at: atEnd, lines: [...pre, ...block], cursorLine: atEnd + pre.length + 2, existing: false };
  }

  if (entries.length) {
    const at = entries[0].headingLine;
    return { at, lines: [heading, '- ', ''], cursorLine: at + 1, existing: false };
  }

  let last = -1;
  for (let i = s.end - 1; i >= s.start; i--) {
    if (lines[i].trim() !== '') { last = i; break; }
  }
  if (last < 0) return { at: s.start, lines: [heading, '- '], cursorLine: s.start + 1, existing: false };
  return { at: last + 1, lines: ['', heading, '- '], cursorLine: last + 3, existing: false };
}

/** Applies a planned insertion to text. The editor path uses `plan` directly; this serves tests and fallbacks. */
export function insertResearchEntry(md: string, date: string): { md: string; cursorLine: number; existing: boolean } {
  const eol = eolOf(md);
  const plan = planResearchEntry(md, date);
  if (plan.existing) return { md, cursorLine: plan.cursorLine, existing: true };
  const lines = md.split(eol);
  lines.splice(plan.at, 0, ...plan.lines);
  return { md: lines.join(eol), cursorLine: plan.cursorLine, existing: false };
}

/**
 * The note with lines added to the dated entry for `date`, which is created when missing. A new entry's empty
 * bullet is filled first; otherwise the lines go below the entry's last line.
 */
export function addToResearchEntry(md: string, date: string, add: string[]): string {
  if (!add.length) return md;
  const withEntry = insertResearchEntry(md, date).md;
  const entry = researchEntries(withEntry).find((e) => e.date === date);
  if (!entry) return md;
  const eol = eolOf(withEntry);
  const lines = withEntry.split(eol);
  if (entry.endLine > entry.headingLine && /^\s*[-*+]\s*$/.test(lines[entry.endLine])) lines.splice(entry.endLine, 1, ...add);
  else lines.splice(entry.endLine + 1, 0, ...add);
  return lines.join(eol);
}

/** Entries older than `today`, which the fold toggle shrinks. */
export const pastEntries = (md: string, today: string): ResearchEntry[] => researchEntries(md).filter((e) => e.date < today);

/** "Today", "Yesterday", "3 days ago", "2 weeks ago", "4 months ago"; future dates read "In 3 days". */
export function relativeDay(date: string, today: string): string {
  const d = daysBetween(date, today);
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d === -1) return 'Tomorrow';
  const n = Math.abs(d);
  const unit = n < 14 ? `${n} day${n === 1 ? '' : 's'}` : n < 60 ? `${Math.round(n / 7)} weeks` : `${Math.round(n / 30)} months`;
  return d > 0 ? `${unit} ago` : `In ${unit}`;
}
