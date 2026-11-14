// Reads and edits `## Heading` sections of a Markdown note without touching anything else.
// Line numbers are absolute 0-based indexes into the file. Line endings are preserved.

export interface Section {
  heading: string;
  headingLine: number;
  /** First body line. */
  start: number;
  /** Exclusive end: the next level-1/2 heading or the end of the file. */
  end: number;
}

const H2 = /^##(?!#)\s+(.*?)\s*#*\s*$/;
const H1_OR_H2 = /^#{1,2}(?!#)\s/;
const CHECK = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*\S)\s*$/;

const eolOf = (md: string): string => (md.includes('\r\n') ? '\r\n' : '\n');
const split = (md: string): { lines: string[]; eol: string } => {
  const eol = eolOf(md);
  return { lines: md.split(eol), eol };
};

/** Index of the first line after YAML frontmatter (0 when there is none). */
function bodyStart(lines: string[]): number {
  if (lines[0]?.trim() !== '---') return 0;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() === '---') return i + 1;
  return 0;
}

const norm = (s: string): string => s.trim().toLowerCase();

function findIn(lines: string[], heading: string): Section | null {
  const want = norm(heading);
  for (let i = bodyStart(lines); i < lines.length; i++) {
    const m = H2.exec(lines[i]);
    if (!m || norm(m[1]) !== want) continue;
    let end = lines.length;
    for (let j = i + 1; j < lines.length; j++) {
      if (H1_OR_H2.test(lines[j])) { end = j; break; }
    }
    return { heading: m[1], headingLine: i, start: i + 1, end };
  }
  return null;
}

export const findSection = (md: string, heading: string): Section | null => findIn(split(md).lines, heading);

export function sectionLines(md: string, heading: string): { text: string; line: number }[] {
  const { lines } = split(md);
  const s = findIn(lines, heading);
  if (!s) return [];
  const out: { text: string; line: number }[] = [];
  for (let i = s.start; i < s.end; i++) if (lines[i].trim() !== '') out.push({ text: lines[i], line: i });
  return out;
}

export function appendToSection(md: string, heading: string, add: string[]): string {
  if (add.length === 0) return md;
  const { lines, eol } = split(md);
  const s = findIn(lines, heading);
  if (!s) {
    if (md === '') return `## ${heading}${eol}${add.join(eol)}${eol}`;
    let base = md.endsWith(eol) ? md : md + eol;
    if (!base.endsWith(eol + eol)) base += eol;
    return `${base}## ${heading}${eol}${add.join(eol)}${eol}`;
  }
  let at = s.start;
  for (let i = s.end - 1; i >= s.start; i--) {
    if (lines[i].trim() !== '') { at = i + 1; break; }
  }
  lines.splice(at, 0, ...add);
  return lines.join(eol);
}

export function replaceLine(md: string, line: number, text: string): string {
  const { lines, eol } = split(md);
  if (line < 0 || line >= lines.length) return md;
  lines[line] = text;
  return lines.join(eol);
}

export function parseCheckLine(text: string): { done: boolean; text: string } | null {
  const m = CHECK.exec(text);
  return m ? { done: m[2] !== ' ', text: m[4] } : null;
}

/**
 * Toggles the checkbox for `text`, preferring `line` but searching the file when the note changed since
 * the line number was read. Leaves the note unchanged when the item no longer exists.
 */
export function toggleCheckByText(md: string, line: number, text: string): string {
  const { lines } = split(md);
  const matches = (i: number): boolean => parseCheckLine(lines[i] ?? '')?.text === text;
  if (matches(line)) return toggleCheckLine(md, line);
  const i = lines.findIndex((_, idx) => matches(idx));
  return i >= 0 ? toggleCheckLine(md, i) : md;
}

export function toggleCheckLine(md: string, line: number): string {
  const { lines } = split(md);
  const current = lines[line];
  if (current === undefined) return md;
  const m = CHECK.exec(current);
  if (!m) return md;
  const flipped = current.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/, (_all, a: string, mark: string, b: string) => `${a}${mark === ' ' ? 'x' : ' '}${b}`);
  return replaceLine(md, line, flipped);
}
