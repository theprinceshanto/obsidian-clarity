// Promoting a project to an area: a project that keeps growing becomes an ongoing area, nested inside the area it
// belonged to. Its own sections and history stay; Proof becomes Standards and it gains Bound projects. Pure text logic.

import { yamlFrontmatter } from './notes';
import { PROJECTS_BLOCK_MD, projectProof } from './projects';
import { addToResearchEntry } from './research';
import { findSection } from './sections';
import { HEADINGS } from './types';

/**
 * Sections a promoted project gains after Purpose. Only Standards: what it notices and asks keeps going into its
 * dated Research & ideas, so it needs no separate Observations or Open questions.
 */
export const AREA_ONLY_SECTIONS = ['Standards'] as const;

/** Project properties that mean nothing on an area. */
export const PROJECT_ONLY_PROPS = ['status', 'priority', 'deadline', 'area'] as const;

const eolOf = (md: string): string => (md.includes('\r\n') ? '\r\n' : '\n');
const FM = /^(﻿?---\r?\n)((?:[\s\S]*?\r?\n)?)(---[ \t]*(?:\r?\n|$))/;

/**
 * The note with the area sections it lacks: Standards right after Purpose (or at the top of the body), and Bound
 * projects just above Relevant resources (or at the end). Nothing is removed.
 */
export function addAreaSections(md: string): string {
  const eol = eolOf(md);
  let out = md;

  const missing = AREA_ONLY_SECTIONS.filter((h) => !findSection(out, h));
  if (missing.length) {
    const lines = out.split(eol);
    const purpose = findSection(out, HEADINGS.purpose);
    const fm = FM.exec(out);
    let at = purpose ? purpose.end : fm ? fm[0].split(eol).length - 1 : 0;
    // At the very end, go in front of the empty string a final line break leaves.
    if (at === lines.length && lines[at - 1] === '') at--;
    const lead = at > 0 && lines[at - 1].trim() !== '' && purpose ? [''] : [];
    lines.splice(at, 0, ...lead, ...missing.flatMap((h) => [`## ${h}`, '']));
    out = lines.join(eol);
  }

  if (!findSection(out, HEADINGS.boundProjects)) {
    const block = [`## ${HEADINGS.boundProjects}`, ...PROJECTS_BLOCK_MD.split('\n'), ''];
    const resources = findSection(out, HEADINGS.resources);
    if (resources) {
      const lines = out.split(eol);
      lines.splice(resources.headingLine, 0, ...block);
      out = lines.join(eol);
    } else {
      const base = out.endsWith(eol) || out === '' ? out : out + eol;
      out = `${base}${base === '' || base.endsWith(eol + eol) ? '' : eol}${block.join(eol)}`;
    }
  }
  return out;
}

/**
 * The note's frontmatter with keys changed in place: a string or list sets the key (where it was, or at the end),
 * null removes it with any indented list lines under it. A note without frontmatter gains one when something is set.
 */
export function setFrontmatterKeys(md: string, changes: Record<string, string | string[] | null>): string {
  const eol = eolOf(md);
  const m = FM.exec(md);
  const lines = m ? m[2].split(/\r?\n/).filter((l, i, a) => !(i === a.length - 1 && l === '')) : [];
  const keyAt = (k: string): number => lines.findIndex((l) => l.startsWith(`${k}:`));
  const span = (i: number): number => {
    let n = 1;
    while (i + n < lines.length && /^(\s+|-\s)/.test(lines[i + n])) n++;
    return n;
  };
  for (const [k, v] of Object.entries(changes)) {
    const i = keyAt(k);
    const formatted = v === null ? [] : yamlFrontmatter({ [k]: v }).split('\n').slice(1, -2);
    if (i >= 0) lines.splice(i, span(i), ...formatted);
    else lines.push(...formatted);
  }
  if (!lines.length) return m ? md.slice(m[0].length) : md;
  const head = lines.length ? `${lines.join(eol)}${eol}` : '';
  const open = m ? m[1] : `---${eol}`;
  const close = m ? m[3] : `---${eol}`;
  return `${open}${head}${close}${m ? md.slice(m[0].length) : md}`;
}

/**
 * Proof turned into Standards. Proof says what shows a project is done; an area never finishes, so the section
 * becomes Standards in the same place. Proof already written is done-criteria, not a rule, so it moves to the
 * `date` entry of Research & ideas instead of into Standards. When Standards already exists, Proof is removed.
 */
export function proofToStandards(md: string, date: string): string {
  const s = findSection(md, HEADINGS.proof);
  if (!s) return md;
  const eol = eolOf(md);
  const text = projectProof(md).split('\n').filter((l) => l.trim() !== '');
  const lines = md.split(eol);
  if (findSection(md, 'Standards')) lines.splice(s.headingLine, s.end - s.headingLine);
  else lines.splice(s.headingLine, s.end - s.headingLine, '## Standards', '');
  let out = lines.join(eol);
  if (text.length === 1) out = addToResearchEntry(out, date, [`- Proof when promoted: ${text[0].replace(/^\s*[-*+]\s+/, '')}`]);
  else if (text.length > 1) out = addToResearchEntry(out, date, ['- Proof when promoted:', ...text.map((l) => `  ${l}`)]);
  return out;
}

/** The project note as an area: type changed, project-only properties dropped, parent and promotion date set. */
export function promoteNote(md: string, parent: string | null, today: string): string {
  const props: Record<string, string | null> = { clarity: 'area', parent: parent ? `[[${parent}]]` : null, promoted: today };
  for (const k of PROJECT_ONLY_PROPS) props[k] = null;
  return addAreaSections(proofToStandards(setFrontmatterKeys(md, props), today));
}
