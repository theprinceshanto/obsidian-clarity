// Areas and projects.

import { toWikiValue } from './links';
import { sectionsBody, type NewNote } from './notes';
import { appendToSection, findSection, parseCheckLine, sectionLines } from './sections';
import { HEADINGS } from './types';

export function newAreaNote(_name: string, id: string): NewNote {
  return {
    props: { clarity: 'area', id },
    body: sectionsBody([
      [HEADINGS.purpose, ''], ['Standards', ''], ['Observations', ''], ['Open questions', ''],
      [HEADINGS.boundProjects, PROJECTS_BLOCK_MD], [HEADINGS.resources, RESOURCES_BLOCK_MD],
    ]),
  };
}

/** The block the plugin fills with bound notes, outgoing links and backlinks. */
export const RESOURCES_BLOCK_MD = ['```clarity-resources', '```'].join('\n');

/** The block the plugin fills with the projects bound to an area. */
export const PROJECTS_BLOCK_MD = ['```clarity-projects', '```'].join('\n');

export const PRIORITIES = ['high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** A project's priority; anything missing or unrecognised counts as medium. */
export function priorityOf(value: unknown): Priority {
  return (PRIORITIES as readonly unknown[]).includes(value) ? (value as Priority) : 'medium';
}

/** 0 for high, 1 for medium, 2 for low: sort ascending to put the most important first. */
export const priorityRank = (value: unknown): number => PRIORITIES.indexOf(priorityOf(value));

export function newProjectNote(input: { title: string; area?: string; deadline?: string; priority?: Priority }, id: string): NewNote {
  return {
    props: { clarity: 'project', id, status: 'active', priority: input.priority ?? 'medium', area: input.area ? toWikiValue(input.area) : '', deadline: input.deadline ?? '' },
    body: sectionsBody([
      [HEADINGS.purpose, ''], [HEADINGS.proof, ''], [HEADINGS.nextActions, ''], [HEADINGS.research, ''], [HEADINGS.outputs, ''],
      [HEADINGS.resources, RESOURCES_BLOCK_MD],
    ]),
  };
}

export function nextAction(md: string): string | null {
  for (const { text } of sectionLines(md, HEADINGS.nextActions)) {
    const c = parseCheckLine(text);
    if (c && !c.done) return c.text;
  }
  return null;
}

/** The first open item in Next actions, with its line, so it can be ticked where it is written. */
export function nextActionItem(md: string): { text: string; done: boolean; line: number } | null {
  for (const { text, line } of sectionLines(md, HEADINGS.nextActions)) {
    const c = parseCheckLine(text);
    if (c && !c.done) return { ...c, line };
  }
  return null;
}

/** The Proof section as written: indentation and inner blank lines kept, outer blank lines dropped. */
export function projectProof(md: string): string {
  const s = findSection(md, HEADINGS.proof);
  if (!s) return '';
  const lines = md.split(/\r?\n/).slice(s.start, s.end);
  while (lines.length && lines[0].trim() === '') lines.shift();
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  return lines.join('\n');
}

export function setProof(md: string, proof: string): string {
  const s = findSection(md, HEADINGS.proof);
  const add = proof.trim().split(/\r?\n/);
  if (!s) return appendToSection(md, HEADINGS.proof, add);
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  const lines = md.split(eol);
  let first = -1;
  let last = -1;
  for (let i = s.start; i < s.end; i++) {
    if (lines[i].trim() === '') continue;
    if (first < 0) first = i;
    last = i;
  }
  if (first < 0) lines.splice(s.start, 0, ...add);
  else lines.splice(first, last - first + 1, ...add);
  return lines.join(eol);
}
