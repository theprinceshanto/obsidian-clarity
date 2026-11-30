/// <reference types="node" />
// The tools Claude and Codex call. Each takes plain arguments and returns text for the model to read.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { frontmatterList, linkTargets } from '../core/access';
import { PARENT_PROP, areaNames, areaValue, ensureSubAreasSection, reachedThrough, toggleArea, wouldLoop } from '../core/areas';
import { promoteNote, setFrontmatterKeys } from '../core/promote';
import { addLinkedNote, newActionNote } from '../core/actions';
import { IDEA_FORMATS, REFERENCE_CATEGORIES, formatLinkLine, linkSectionFor, makeId, newCardNote } from '../core/cards';
import { addTask, buildDailyBody, parseDaily } from '../core/daily';
import { isDateKey } from '../core/dates';
import { parseWikiTarget } from '../core/links';
import { isInFolder, safeFileName, yamlFrontmatter } from '../core/notes';
import { addNoteLink } from '../core/project-links';
import { PRIORITIES, newAreaNote, newProjectNote, nextAction, priorityOf } from '../core/projects';
import { parsePlanner } from '../core/recurrence';
import { addToResearchEntry } from '../core/research';
import { appendToSection, parseCheckLine, sectionLines, toggleCheckLine } from '../core/sections';
import { HEADINGS, LINK_DIRECTIONS, type CardLink, type CardType, type LinkDirection } from '../core/types';
import { ToolError, type VaultAccess } from './vault';

export interface ToolContext {
  vault: VaultAccess;
  /** The folder the AI client was started in. */
  cwd: string;
  today: string;
}

type Args = Record<string, unknown>;

interface Tool {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  run: (args: Args, ctx: ToolContext) => string;
}

export const CLARITY_FILE = '.clarity';

const str = (args: Args, key: string, required = true): string => {
  const v = args[key];
  if (typeof v === 'string' && v.trim()) return v;
  if (required) throw new ToolError(`"${key}" is required.`);
  return '';
};
const text = (description: string): Record<string, string> => ({ type: 'string', description });

/** Works out a value once per call; dropped when the call writes a file. */
function memo<T>(ctx: ToolContext, key: string, make: () => T): T {
  if (!ctx.vault.memo.has(key)) ctx.vault.memo.set(key, make());
  return ctx.vault.memo.get(key) as T;
}

// ---------- projects ----------

function projects(ctx: ToolContext): string[] {
  const tpl = ctx.vault.settings.templatesFolder;
  return memo(ctx, 'projects', () => ctx.vault.visibleNotes().filter((p) => !isInFolder(p, tpl) && ctx.vault.fm(p).clarity === 'project'));
}

const nameOf = (rel: string): string => path.posix.basename(rel).replace(/\.md$/i, '');

/** When the note is an area promoted from a project, the date it was promoted; otherwise null. */
function promotedOn(ctx: ToolContext, rel: string): string | null {
  const fm = ctx.vault.fm(rel);
  return fm.clarity === 'area' && fm.promoted ? fm.promoted : null;
}

/** Areas promoted from a project. They keep a project's research log, next actions and outputs. */
const promotedAreas = (ctx: ToolContext): string[] => areas(ctx).filter((p) => !!promotedOn(ctx, p));

/** A project, or an area promoted from one, by exact name, path or a unique part of its name. */
function findProject(ctx: ToolContext, name: string): string {
  const all = [...projects(ctx), ...promotedAreas(ctx)];
  const want = name.trim().replace(/^\[\[|\]\]$/g, '').replace(/\.md$/i, '').toLowerCase();
  const exact = all.filter((p) => nameOf(p).toLowerCase() === want || p.toLowerCase().replace(/\.md$/, '') === want);
  const partial = exact.length ? exact : all.filter((p) => nameOf(p).toLowerCase().includes(want));
  if (partial.length === 1) return partial[0];
  // An area created as an area, asked for by its exact name, still has sections the work tools can use.
  const area = !exact.length && !partial.length ? areas(ctx).find((p) => nameOf(p).toLowerCase() === want) : undefined;
  if (area) return area;
  const list = projects(ctx).map((p) => `- ${nameOf(p)}`).join('\n') || '(none)';
  const promoted = promotedAreas(ctx).map((p) => `- ${nameOf(p)} (promoted to an area on ${promotedOn(ctx, p)})`);
  throw new ToolError(`${partial.length ? 'Several projects match' : 'No project matches'} "${name}". Projects:\n${list}`
    + (promoted.length ? `\nPromoted to areas, still worked like projects:\n${promoted.join('\n')}` : ''));
}

const promotedNote = (date: string): string =>
  `Promoted from a project on ${date}. It keeps working like a project: log in its Research & ideas, keep its Next actions current, link outputs. It is now an area too: rules go in Standards, notes can be bound to it, and projects can sit inside it.`;

function projectLine(ctx: ToolContext, rel: string): string {
  const fm = ctx.vault.fm(rel);
  const next = nextAction(ctx.vault.masked(rel));
  const bits = [fm.status || 'active', fm.priority && `${fm.priority} priority`, fm.deadline && `due ${fm.deadline}`].filter(Boolean).join(', ');
  return `- ${nameOf(rel)} (${bits})${next ? ` — next: ${next}` : ''}`;
}

/** Visible notes that link to `rel`, from an index of every visible note's links built once per call. */
function backlinks(ctx: ToolContext, rel: string): string[] {
  const index = memo(ctx, 'backlinks', () => {
    const into = new Map<string, string[]>();
    for (const p of ctx.vault.visibleNotes()) {
      for (const t of new Set(linkTargets(ctx.vault.raw(p)).map((x) => ctx.vault.resolve(x)))) {
        if (t && t !== p) into.set(t, [...(into.get(t) ?? []), p]);
      }
    }
    return into;
  });
  return index.get(rel) ?? [];
}

function noteText(ctx: ToolContext, rel: string): string {
  const back = backlinks(ctx, rel);
  return [
    `Path: ${rel}`,
    '',
    ctx.vault.masked(rel).trimEnd(),
    '',
    `Linked from: ${back.length ? back.map((p) => `[[${ctx.vault.linktext(p)}]]`).join(', ') : 'nothing'}`,
  ].join('\n');
}

function projectText(ctx: ToolContext, rel: string): string {
  const isArea = ctx.vault.fm(rel).clarity === 'area';
  const promoted = promotedOn(ctx, rel);
  return `# ${isArea ? 'Area' : 'Project'}: ${nameOf(rel)}\n${promoted ? `${promotedNote(promoted)}\n` : ''}${noteText(ctx, rel)}`;
}

function editProject(ctx: ToolContext, name: string, fn: (md: string) => string, done: (rel: string) => string): string {
  const rel = findProject(ctx, name);
  // An area made as an area keeps its thinking in Observations and Open questions, not in a project's log.
  if (ctx.vault.fm(rel).clarity === 'area' && !promotedOn(ctx, rel)) {
    throw new ToolError(`${nameOf(rel)} is an area, not a project. Use add_to_area for its observations and open questions, or work in one of its projects (create_project in this area for new work).`);
  }
  const before = ctx.vault.raw(rel);
  const after = fn(before);
  if (after === before) return `Nothing to change in ${nameOf(rel)}.`;
  ctx.vault.write(rel, after);
  return done(rel);
}

/** What a .clarity file links a folder to: one project, or an area and with it all the area's projects. */
interface FolderLink { file: string; kind: 'project' | 'area'; name: string }

/**
 * True for folders a .clarity file must never sit in or be read from: the home folder and any drive root, where it
 * would link every folder below them, and the system's own folders.
 */
function isUnsafeFolder(dir: string): boolean {
  const d = path.resolve(dir).toLowerCase();
  const home = path.resolve(os.homedir()).toLowerCase();
  const system = [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData, '/usr', '/etc', '/bin', '/System', '/Library']
    .filter((x): x is string => !!x).map((x) => path.resolve(x).toLowerCase());
  return d === home || path.parse(d).root === d || system.some((x) => d === x || d.startsWith(x + path.sep));
}

/** The link in a .clarity file in `folder` or the nearest folder above it. A bare name means a project. */
function folderLink(folder: string): FolderLink | null {
  for (let dir = path.resolve(folder); !isUnsafeFolder(dir); dir = path.dirname(dir)) {
    const file = path.join(dir, CLARITY_FILE);
    try {
      if (fs.statSync(file).isFile()) {
        const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#')) ?? '';
        const m = /^(project|area)\s*:\s*(.*)$/i.exec(line);
        const name = (m ? m[2] : line).replace(/^["']|["']$/g, '').replace(/^\[\[|\]\]$/g, '').trim();
        if (name) return { file, kind: m?.[1].toLowerCase() === 'area' ? 'area' : 'project', name };
      }
    } catch { /* keep looking */ }
    if (path.dirname(dir) === dir) return null;
  }
  return null;
}

function writeFolderLink(folderArg: string, kind: 'project' | 'area', rel: string): string {
  if (!folderArg.trim() || !path.isAbsolute(folderArg)) throw new ToolError('Pass "folder": the full path of the folder to link (your working directory).');
  const folder = path.resolve(folderArg);
  let isDir = false;
  try { isDir = fs.statSync(folder).isDirectory(); } catch { /* missing */ }
  if (!isDir) throw new ToolError(`${folder} is not a folder.`);
  if (isUnsafeFolder(folder)) throw new ToolError(`Won't link ${folder}: a .clarity file there would link every folder below it. Link the project's own folder.`);
  fs.writeFileSync(path.join(folder, CLARITY_FILE), `${kind}: ${nameOf(rel)}\n`, 'utf8');
  return folder;
}

function areas(ctx: ToolContext): string[] {
  const tpl = ctx.vault.settings.templatesFolder;
  return memo(ctx, 'areas', () => ctx.vault.visibleNotes().filter((p) => !isInFolder(p, tpl) && ctx.vault.fm(p).clarity === 'area'));
}

function findArea(ctx: ToolContext, name: string): string {
  const all = areas(ctx);
  const want = name.trim().replace(/^\[\[|\]\]$/g, '').replace(/\.md$/i, '').toLowerCase();
  const hit = all.find((p) => nameOf(p).toLowerCase() === want);
  if (!hit) throw new ToolError(`No area called "${name}". Areas:\n${all.map((p) => `- ${nameOf(p)}`).join('\n') || '(none)'}`);
  return hit;
}

/** Gives an area the Sub-areas section once an area sits inside it. */
function addSubAreasSection(ctx: ToolContext, name: string): void {
  const rel = findArea(ctx, name);
  const md = ctx.vault.raw(rel);
  const next = ensureSubAreasSection(md);
  if (next !== md) ctx.vault.write(rel, next);
}

const isActive = (ctx: ToolContext, rel: string): boolean => ctx.vault.fm(rel).status !== 'completed';

/** The area an area note sits inside, by its `parent` property, or null at the top. Built once per call. */
function parentArea(ctx: ToolContext, name: string): string | null {
  const parents = memo(ctx, 'parents', () => {
    const all = areas(ctx);
    const out = new Map<string, string | null>();
    for (const a of all) {
      const target = parseWikiTarget(ctx.vault.fm(a)[PARENT_PROP]);
      const hit = target ? ctx.vault.resolve(target) : null;
      out.set(nameOf(a).toLowerCase(), hit && all.includes(hit) ? nameOf(hit) : null);
    }
    return out;
  });
  return parents.get(name.toLowerCase()) ?? null;
}

/** The area names an item lists in its `area` property, as they resolve to area notes. */
const itemAreas = (ctx: ToolContext, rel: string): string[] =>
  areaNames(frontmatterList(ctx.vault.raw(rel), 'area')).map((n) => ctx.vault.resolve(n)).filter((p): p is string => !!p).map(nameOf);

/** The projects in an area or any area inside it. */
const areaProjects = (ctx: ToolContext, area: string): string[] =>
  projects(ctx).filter((p) => !!reachedThrough(itemAreas(ctx, p), nameOf(area), (n) => parentArea(ctx, n)));

/** What a session needs when its folder is linked to an area: the area, where it sits, then its active projects. */
function areaText(ctx: ToolContext, area: string, active: string[]): string {
  const body = ctx.vault.masked(area).replace(/^\uFEFF?---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*\r?\n/, '').replace(/```clarity-[\s\S]*?```/g, '').replace(/\n{3,}/g, '\n\n').trim();
  const parent = parentArea(ctx, nameOf(area));
  const subs = areas(ctx).filter((p) => parentArea(ctx, nameOf(p)) === nameOf(area)).map(nameOf);
  const line = (p: string): string => {
    const through = reachedThrough(itemAreas(ctx, p), nameOf(area), (n) => parentArea(ctx, n));
    return `${projectLine(ctx, p)}${through && through !== nameOf(area) ? ` [via ${through}]` : ''}`;
  };
  const promoted = promotedOn(ctx, area);
  return [`# Area: ${nameOf(area)}`, `Path: ${area}`, ...(promoted ? [promotedNote(promoted)] : []), ...(parent ? [`Inside: ${parent}`] : []), ...(subs.length ? [`Areas inside it: ${subs.join(', ')}`] : []),
    '', body, '', `Active projects in ${nameOf(area)}${subs.length ? ' and the areas inside it' : ''}:`,
    ...(active.length ? active.map(line) : ['(none)'])].join('\n');
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim());
const firstLine = (s: string): string => s.trim().split(/\r?\n/)[0].trim();
const newId = (): string => makeId(new Date(), Math.random);

/** Fills a section with text, leaving it as it is when the text is empty. */
const fill = (md: string, heading: string, value: string): string => (value.trim() ? appendToSection(md, heading, value.trim().split(/\r?\n/)) : md);

/** A path for a new note called `title` in `folder`, refusing a name that is taken. */
function newIn(ctx: ToolContext, folder: string, title: string): string {
  const name = safeFileName(firstLine(title));
  return ctx.vault.newNotePath(`${folder}/${name}.md`);
}

const bullets = (input: string): string[] =>
  input.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).map((l) => (/^\s*([-*+]|\d+[.)])\s/.test(l) ? l : `- ${l.trim()}`));

// ---------- the tools ----------

export const TOOLS: Tool[] = [
  {
    name: 'current_project',
    description: "Start here. Loads the Clarity project for the folder you work in, through its .clarity file: purpose, next actions, research log and outputs. A folder can be linked to one project or to an area (a product, say); for an area, pass the project the user's request is about, or you get the area and its active projects to choose from. Pass your working directory.",
    inputSchema: {
      type: 'object',
      properties: {
        folder: text('Your working directory. Defaults to the folder the client was started in.'),
        project: text("For a folder linked to an area: the area's project to load."),
      },
    },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => {
      const folder = str(args, 'folder', false) || ctx.cwd;
      const link = folderLink(folder);
      const wanted = str(args, 'project', false);
      if (!link) {
        if (wanted) return projectText(ctx, findProject(ctx, wanted));
        return [`No ${CLARITY_FILE} file in ${folder} or above it, so this folder is not linked to Clarity.`,
          'Active projects:', ...projects(ctx).filter((p) => isActive(ctx, p)).map((p) => projectLine(ctx, p)),
          'Areas:', ...areas(ctx).map((p) => `- ${nameOf(p)}`),
          '', 'Ask the user what this work belongs to, then call link_folder: with an area when the folder serves several projects (a product repository), with a project otherwise.'].join('\n');
      }
      if (link.kind === 'project') {
        const rel = findProject(ctx, link.name);
        if (ctx.vault.fm(rel).clarity !== 'area') return `Linked by ${link.file}\n\n${projectText(ctx, rel)}`;
        // The project was promoted to an area since the folder was linked: carry on as an area link.
      }

      const area = findArea(ctx, link.name);
      const inArea = areaProjects(ctx, area);
      const active = inArea.filter((p) => isActive(ctx, p));
      if (wanted) {
        const rel = findProject(ctx, wanted);
        const note = inArea.includes(rel) ? '' : `\n(Note: ${nameOf(rel)} is not in the ${nameOf(area)} area.)`;
        return `Linked by ${link.file} to the area ${nameOf(area)}${note}\n\n${projectText(ctx, rel)}`;
      }
      if (active.length === 1) return `Linked by ${link.file} to the area ${nameOf(area)}; its one active project:\n\n${projectText(ctx, active[0])}`;
      const next = active.length
        ? "Pick the project the user's request is about and call current_project again with it. If it is unclear, ask the user. If the work fits none of them, offer create_project in this area."
        : "This area has no active project. Work that belongs to the area itself is logged in its own Research & ideas (add_research_entry with the area's name); for a new piece of work with an end, ask the user whether to create a project in this area.";
      return `Linked by ${link.file} to the area ${nameOf(area)}.\n\n${areaText(ctx, area, active)}\n\n${next}`;
    },
  },
  {
    name: 'link_folder',
    description: 'Links a working folder (such as a code repository) to Clarity by writing a .clarity file in it: to an area when the folder serves several projects over time (a product), or to a single project. Only do this when the user agrees.',
    inputSchema: {
      type: 'object',
      properties: {
        area: text('Area name. Use this or project.'),
        project: text('Project name. Use this or area.'),
        folder: text('Full path of the folder to link: your working directory.'),
      },
      required: ['folder'],
    },
    run: (args, ctx) => {
      const area = str(args, 'area', false);
      const project = str(args, 'project', false);
      if (!!area === !!project) throw new ToolError('Pass either area or project.');
      const rel = area ? findArea(ctx, area) : findProject(ctx, project);
      const folder = writeFolderLink(str(args, 'folder', false), area ? 'area' : 'project', rel);
      return `Linked ${folder} to the ${area ? 'area' : 'project'} ${nameOf(rel)}. Future sessions in this folder start with current_project.`;
    },
  },
  {
    name: 'create_project',
    description: 'Creates a Clarity project note in the Projects folder, with the standard sections. Optionally fills its purpose and first next actions, and links the working folder to it.',
    inputSchema: {
      type: 'object',
      properties: {
        title: text('Project name; becomes the note name.'),
        purpose: text('Why the project exists and what done looks like. Optional.'),
        next_actions: { type: 'array', items: { type: 'string' }, description: 'First next actions, one per item. Optional.' },
        area: text('Name of an existing area. Optional; use areas for several.'),
        areas: { type: 'array', items: { type: 'string' }, description: 'Names of existing areas, when the project belongs to several. Optional.' },
        priority: { type: 'string', enum: [...PRIORITIES], description: 'Defaults to medium.' },
        deadline: text('YYYY-MM-DD. Optional.'),
        link_folder: { type: 'boolean', description: "Also link a folder to the new project (writes a .clarity file); pass folder too. A folder already linked to this project's area keeps that link. Only when the user agrees." },
        folder: text('With link_folder: full path of the folder to link, your working directory.'),
      },
      required: ['title'],
    },
    run: (args, ctx) => {
      const title = firstLine(str(args, 'title'));
      const s = ctx.vault.settings;
      const rel = ctx.vault.newNotePath(`${s.projectsFolder}/${safeFileName(title)}.md`);
      const taken = projects(ctx).find((p) => nameOf(p).toLowerCase() === safeFileName(title).toLowerCase());
      if (taken) throw new ToolError(`A project called "${nameOf(taken)}" already exists. Use get_project to read it.`);

      const chosen = [...new Set([str(args, 'area', false), ...list(args.areas)].filter((a) => a.trim()).map((a) => nameOf(findArea(ctx, a))))];
      const deadline = str(args, 'deadline', false).trim();
      if (deadline && !isDateKey(deadline)) throw new ToolError('deadline must be a date like 2026-12-31.');

      const n = newProjectNote({ title, deadline: deadline || undefined, priority: priorityOf(args.priority) }, newId());
      n.props.area = areaValue(chosen);
      let body = n.body;
      body = fill(body, HEADINGS.purpose, str(args, 'purpose', false));
      const actions = list(args.next_actions);
      if (actions.length) body = appendToSection(body, HEADINGS.nextActions, actions.map((a) => `- [ ] ${firstLine(a)}`));
      ctx.vault.write(rel, yamlFrontmatter(n.props) + body);

      let linked = '';
      if (args.link_folder === true) {
        const folderArg = str(args, 'folder', false);
        if (!folderArg) throw new ToolError(`Created project ${nameOf(rel)} at ${rel}, but did not link a folder: pass "folder" with link_folder.`);
        const existing = folderLink(folderArg);
        // A folder linked to the project's area already reaches the new project through it.
        const covering = existing?.kind === 'area' ? chosen.find((a) => reachedThrough([a], existing.name, (x) => parentArea(ctx, x))) : undefined;
        if (existing && covering) linked = ` ${existing.file} links the area ${existing.name}, which now includes it.`;
        else linked = ` Linked ${writeFolderLink(folderArg, 'project', rel)} to it.`;
      }
      return `Created project ${nameOf(rel)} at ${rel}.${linked}`;
    },
  },
  {
    name: 'create_card',
    description: 'Creates a knowledge card: an insight, an idea or a reference, with its sections and properties, in its Knowledge folder. Insights and ideas start raw and become linked once they link to another note.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['insight', 'idea', 'reference'] },
        title: text('Card name; becomes the note name.'),
        text: text('Insight: short explanation. Idea: short description. Reference: the whole content.'),
        possible_use: text('Insight only: where it could be used.'),
        context: text('Idea only: where it came from.'),
        possible_output: text('Idea only: what it could become.'),
        format: { type: 'string', enum: [...IDEA_FORMATS], description: 'Idea only. Defaults to none.' },
        category: { type: 'string', enum: [...REFERENCE_CATEGORIES], description: 'Reference only. Defaults to other.' },
        links: {
          type: 'array',
          description: 'Insight and idea only: notes this card connects to.',
          items: {
            type: 'object',
            properties: {
              note: text('Path or name of an existing note.'),
              direction: { type: 'string', enum: [...LINK_DIRECTIONS], description: 'upstream: it feeds this card; downstream: this card feeds it; lateral: related. Defaults to none.' },
              reason: text('Why they connect, in a few words.'),
            },
            required: ['note'],
          },
        },
      },
      required: ['type', 'title'],
    },
    run: (args, ctx) => {
      const type = str(args, 'type') as CardType;
      if (!['insight', 'idea', 'reference'].includes(type)) throw new ToolError('type must be insight, idea or reference.');
      const s = ctx.vault.settings;
      const folder = type === 'insight' ? s.insightsFolder : type === 'idea' ? s.ideasFolder : s.referenceFolder;
      const rel = newIn(ctx, folder, str(args, 'title'));
      const format = str(args, 'format', false);
      const category = str(args, 'category', false);
      if (format && !(IDEA_FORMATS as readonly string[]).includes(format)) throw new ToolError(`format must be one of ${IDEA_FORMATS.join(', ')}.`);
      if (category && !(REFERENCE_CATEGORIES as readonly string[]).includes(category)) throw new ToolError(`category must be one of ${REFERENCE_CATEGORIES.join(', ')}.`);

      const links: CardLink[] = [];
      for (const raw of Array.isArray(args.links) ? args.links : []) {
        const l = (raw ?? {}) as Record<string, unknown>;
        const target = ctx.vault.findNote(typeof l.note === 'string' ? l.note : '');
        const direction = (typeof l.direction === 'string' && (LINK_DIRECTIONS as string[]).includes(l.direction) ? l.direction : 'none') as LinkDirection;
        links.push({ target: ctx.vault.linktext(target), direction, reason: typeof l.reason === 'string' ? firstLine(l.reason) : '' });
      }
      if (links.length && type === 'reference') throw new ToolError('A reference has no connections section; put links in its text instead.');

      const n = newCardNote(type, { title: nameOf(rel), body: typeof args.text === 'string' ? args.text : '', format: format || undefined, category: category || undefined }, newId(), ctx.today);
      let body = n.body;
      if (type === 'insight') body = fill(body, 'Possible use', str(args, 'possible_use', false));
      if (type === 'idea') body = fill(fill(body, 'Context', str(args, 'context', false)), HEADINGS.possibleOutput, str(args, 'possible_output', false));
      const section = linkSectionFor(type);
      if (section && links.length) body = appendToSection(body, section, links.map(formatLinkLine));
      const props = { ...n.props, ...(links.length && 'status' in n.props ? { status: 'linked' } : {}) };
      ctx.vault.write(rel, yamlFrontmatter(props) + body);
      return `Created ${type} ${nameOf(rel)} at ${rel}.`;
    },
  },
  {
    name: 'create_area',
    description: 'Creates an area: an ongoing responsibility such as Health or Writing, with Purpose, Standards, Observations, Open questions, and the plugin-filled Bound projects and Relevant resources.',
    inputSchema: {
      type: 'object',
      properties: {
        name: text('Area name; becomes the note name.'),
        purpose: text('What the area is for. Optional.'),
        standards: { type: 'array', items: { type: 'string' }, description: 'Standards to keep, one per item. Optional.' },
        parent: text('An existing area this one sits inside, such as Workshop for a product. Optional.'),
      },
      required: ['name'],
    },
    run: (args, ctx) => {
      const rel = newIn(ctx, ctx.vault.settings.areasFolder, str(args, 'name'));
      const parentArg = str(args, 'parent', false);
      const parent = parentArg ? nameOf(findArea(ctx, parentArg)) : '';
      const n = newAreaNote(nameOf(rel), newId());
      if (parent) n.props[PARENT_PROP] = `[[${parent}]]`;
      let body = fill(n.body, HEADINGS.purpose, str(args, 'purpose', false));
      const standards = list(args.standards);
      if (standards.length) body = appendToSection(body, 'Standards', standards.map((x) => `- ${firstLine(x)}`));
      ctx.vault.write(rel, yamlFrontmatter(n.props) + body);
      if (parent) addSubAreasSection(ctx, parent);
      return `Created area ${nameOf(rel)} at ${rel}${parent ? `, inside ${parent}` : ''}.`;
    },
  },
  {
    name: 'create_action',
    description: 'Creates an action note in Knowledge/Actions, optionally linking the notes it comes from under Linked notes. In Obsidian, a note header shows the actions that link to it.',
    inputSchema: {
      type: 'object',
      properties: {
        name: text('Action name; becomes the note name.'),
        notes: { type: 'array', items: { type: 'string' }, description: 'Paths or names of notes to link. Optional.' },
      },
      required: ['name'],
    },
    run: (args, ctx) => {
      const rel = newIn(ctx, ctx.vault.settings.actionsFolder, str(args, 'name'));
      const notes = list(args.notes).map((x) => ctx.vault.findNote(x));
      const n = newActionNote(newId(), ctx.today);
      const body = notes.reduce((md, note) => addLinkedNote(md, ctx.vault.linktext(note)), n.body);
      ctx.vault.write(rel, yamlFrontmatter(n.props) + body);
      return `Created action ${nameOf(rel)} at ${rel}${notes.length ? `, linking ${notes.map(nameOf).join(', ')}` : ''}.`;
    },
  },
  {
    name: 'create_daily_note',
    description: "Creates the daily note for a date (today by default), filled from the Planner's reminders, recurring tasks and habits, exactly as Obsidian would.",
    inputSchema: { type: 'object', properties: { date: text('YYYY-MM-DD. Defaults to today.') } },
    run: (args, ctx) => {
      const date = str(args, 'date', false).trim() || ctx.today;
      if (!isDateKey(date)) throw new ToolError('date must be like 2026-12-31.');
      const s = ctx.vault.settings;
      const rel = ctx.vault.newNotePath(`${s.dailyFolder}/${date}.md`);
      const plannerRel = s.plannerPath.replace(/\\/g, '/');
      const planner = ctx.vault.exists(plannerRel) && !ctx.vault.isHidden(plannerRel) ? parsePlanner(ctx.vault.raw(plannerRel)).planner : { recurring: [], habits: [] };
      ctx.vault.write(rel, yamlFrontmatter({ clarity: 'daily', date, seeded: true }) + buildDailyBody(date, planner));
      return `Created the daily note ${rel}.`;
    },
  },
  {
    name: 'list_areas',
    description: 'Lists the areas as a tree (areas can sit inside other areas), with how many active projects each has, its own and those of the areas inside it.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: (_args, ctx) => {
      const all = areas(ctx);
      if (!all.length) return 'No areas.';
      const lines: string[] = [];
      const walk = (parent: string | null, depth: number, seen: Set<string>): void => {
        for (const a of all.filter((p) => parentArea(ctx, nameOf(p)) === parent)) {
          if (seen.has(a)) continue;
          seen.add(a);
          const n = areaProjects(ctx, a).filter((p) => isActive(ctx, p)).length;
          const promoted = promotedOn(ctx, a);
          lines.push(`${'  '.repeat(depth)}- ${nameOf(a)} (${n} active project${n === 1 ? '' : 's'}${promoted ? `; promoted from a project on ${promoted}` : ''})`);
          walk(nameOf(a), depth + 1, seen);
        }
      };
      const seen = new Set<string>();
      walk(null, 0, seen);
      for (const a of all) if (!seen.has(a)) lines.push(`- ${nameOf(a)} (inside a loop of areas)`);
      return lines.join('\n');
    },
  },
  {
    name: 'set_area_parent',
    description: 'Puts an area inside another area, or back at the top level. An area cannot go inside itself or one of its own sub-areas.',
    inputSchema: { type: 'object', properties: { area: text('The area to move.'), parent: text('The area to put it inside. Leave out for the top level.') }, required: ['area'] },
    run: (args, ctx) => {
      const rel = findArea(ctx, str(args, 'area'));
      const parentArg = str(args, 'parent', false);
      const parent = parentArg ? nameOf(findArea(ctx, parentArg)) : '';
      if (parent && wouldLoop(nameOf(rel), parent, (n) => parentArea(ctx, n))) throw new ToolError(`${nameOf(rel)} can't go inside ${parent}: ${parent} is ${nameOf(rel)} or sits inside it.`);
      const next = setFrontmatterKeys(ctx.vault.raw(rel), { [PARENT_PROP]: parent ? `[[${parent}]]` : null });
      ctx.vault.write(rel, next);
      if (parent) addSubAreasSection(ctx, parent);
      return parent ? `${nameOf(rel)} now sits inside ${parent}.` : `${nameOf(rel)} is now a top-level area.`;
    },
  },
  {
    name: 'promote_project',
    description: 'Promotes a project that has grown into something ongoing (a product, say) to an area inside the area it belonged to. The note moves to the Areas folder and keeps its purpose, research log, next actions, outputs and links; its Proof becomes Standards (written proof moves to the research log), it gains Bound projects, and notes can be bound to it. Only when the user asks.',
    inputSchema: {
      type: 'object',
      properties: {
        project: text('Project name.'),
        parent: text("Area to put it inside. Defaults to the project's own area."),
        top_level: { type: 'boolean', description: 'Make it a top-level area instead of nesting it.' },
      },
      required: ['project'],
    },
    run: (args, ctx) => {
      const rel = findProject(ctx, str(args, 'project'));
      if (ctx.vault.fm(rel).clarity !== 'project') throw new ToolError(`${nameOf(rel)} is already an area.`);
      const parentArg = str(args, 'parent', false);
      const parent = parentArg ? nameOf(findArea(ctx, parentArg)) : args.top_level === true ? null : (itemAreas(ctx, rel)[0] ?? null);
      const dest = ctx.vault.newNotePath(`${ctx.vault.settings.areasFolder}/${nameOf(rel)}.md`);
      ctx.vault.write(dest, promoteNote(ctx.vault.raw(rel), parent, ctx.today));
      ctx.vault.remove(rel);
      if (parent) addSubAreasSection(ctx, parent);
      return `${nameOf(dest)} is now an area${parent ? ` inside ${parent}` : ''}, at ${dest}. Its purpose, research log and outputs are kept. `
        + "It works as before: keep logging in its Research & ideas and keep its Next actions current (the first one shows in the user's Today tasks). Add rules it keeps to Standards (add_to_area), bind notes that belong to it (bind_note_to_area), and create projects in it for work with an end.";
    },
  },
  {
    name: 'add_to_area',
    description: "Adds to one of an area's ongoing sections: Purpose, Standards (rules it keeps), Observations (patterns noticed) or Open questions. Each line of a list section becomes a bullet.",
    inputSchema: {
      type: 'object',
      properties: {
        area: text('Area name.'),
        section: { type: 'string', enum: ['purpose', 'standards', 'observations', 'open_questions'] },
        text: text('One or more lines.'),
      },
      required: ['area', 'section', 'text'],
    },
    run: (args, ctx) => {
      const rel = findArea(ctx, str(args, 'area'));
      const headings: Record<string, string> = { purpose: HEADINGS.purpose, standards: 'Standards', observations: 'Observations', open_questions: 'Open questions' };
      const heading = headings[str(args, 'section')];
      if (!heading) throw new ToolError('section must be purpose, standards, observations or open_questions.');
      if (ctx.vault.fm(rel).promoted && (heading === 'Observations' || heading === 'Open questions')) {
        throw new ToolError(`${nameOf(rel)} was promoted from a project: it logs observations and questions in its Research & ideas. Use add_research_entry.`);
      }
      const add = heading === HEADINGS.purpose ? str(args, 'text').trim().split(/\r?\n/) : bullets(str(args, 'text'));
      ctx.vault.write(rel, appendToSection(ctx.vault.raw(rel), heading, add));
      return `Added to ${heading} in ${nameOf(rel)}.`;
    },
  },
  {
    name: 'bind_note_to_area',
    description: "Binds a note (or project) to an area, or unbinds it, through the note's own area property. A note can belong to several areas; bound notes show in the area's Relevant resources.",
    inputSchema: {
      type: 'object',
      properties: { note: text('Path or name of the note.'), area: text('Area name.'), bound: { type: 'boolean', description: 'false unbinds. Defaults to true.' } },
      required: ['note', 'area'],
    },
    run: (args, ctx) => {
      const note = ctx.vault.findNote(str(args, 'note'));
      const type = ctx.vault.fm(note).clarity;
      if (type === 'area') throw new ToolError('An area sits inside another area through set_area_parent, not through binding.');
      const area = nameOf(findArea(ctx, str(args, 'area')));
      const on = args.bound !== false;
      const value = toggleArea(frontmatterList(ctx.vault.raw(note), 'area'), area, on);
      ctx.vault.write(note, setFrontmatterKeys(ctx.vault.raw(note), { area: value === '' && type !== 'project' ? null : value }));
      return `${on ? 'Bound' : 'Unbound'} ${nameOf(note)} ${on ? 'to' : 'from'} ${area}.`;
    },
  },
  {
    name: 'list_projects',
    description: 'Lists Clarity projects with status, priority, deadline and next action.',
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['active', 'completed', 'all'], description: 'Defaults to active.' } } },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => {
      const status = str(args, 'status', false) || 'active';
      const list = projects(ctx).filter((p) => status === 'all' || (ctx.vault.fm(p).status === 'completed') === (status === 'completed'));
      const text = list.length ? list.map((p) => projectLine(ctx, p)).join('\n') : `No ${status === 'all' ? '' : `${status} `}projects.`;
      const promoted = status === 'completed' ? [] : promotedAreas(ctx);
      if (!promoted.length) return text;
      return `${text}\n\nPromoted to areas, still worked like projects:\n${promoted.map((p) => {
        const next = nextAction(ctx.vault.masked(p));
        return `- ${nameOf(p)} (area since ${promotedOn(ctx, p)})${next ? ` — next: ${next}` : ''}`;
      }).join('\n')}`;
    },
  },
  {
    name: 'get_project',
    description: 'Reads a project in full: properties, purpose, proof, next actions, research log, outputs, and the notes linking to it.',
    inputSchema: { type: 'object', properties: { project: text('Project name.') }, required: ['project'] },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => projectText(ctx, findProject(ctx, str(args, 'project'))),
  },
  {
    name: 'add_research_entry',
    description: "Logs work on a project under today's date in its Research & ideas section: what you did, decided, found or left open. Use it at the end of a session so the next one (any model, any tool) can pick up. Each line becomes a bullet.",
    inputSchema: { type: 'object', properties: { project: text('Project name.'), text: text('One or more lines.') }, required: ['project', 'text'] },
    run: (args, ctx) => editProject(ctx, str(args, 'project'), (md) => addToResearchEntry(md, ctx.today, bullets(str(args, 'text'))),
      (rel) => `Logged under ${ctx.today} in ${nameOf(rel)}.`),
  },
  {
    name: 'add_next_action',
    description: "Adds an unchecked item to a project's Next actions.",
    inputSchema: { type: 'object', properties: { project: text('Project name.'), text: text('The action, one line.') }, required: ['project', 'text'] },
    run: (args, ctx) => editProject(ctx, str(args, 'project'), (md) => appendToSection(md, HEADINGS.nextActions, [`- [ ] ${str(args, 'text').trim().split(/\r?\n/)[0]}`]),
      (rel) => `Added to the next actions of ${nameOf(rel)}.`),
  },
  {
    name: 'complete_next_action',
    description: "Ticks off an item in a project's Next actions, matched by its text.",
    inputSchema: { type: 'object', properties: { project: text('Project name.'), text: text('The action, or a distinctive part of it.') }, required: ['project', 'text'] },
    run: (args, ctx) => {
      const want = str(args, 'text').trim().toLowerCase();
      return editProject(ctx, str(args, 'project'), (md) => {
        const open = sectionLines(md, HEADINGS.nextActions).map((l) => ({ ...l, c: parseCheckLine(l.text) })).filter((l) => l.c && !l.c.done);
        const exact = open.filter((l) => l.c!.text.toLowerCase() === want);
        const hits = exact.length ? exact : open.filter((l) => l.c!.text.toLowerCase().includes(want));
        if (hits.length !== 1) {
          throw new ToolError(`${hits.length ? 'Several' : 'No'} open next actions match "${want}". Open ones:\n${open.map((l) => `- ${ctx.vault.mask(l.c!.text)}`).join('\n') || '(none)'}`);
        }
        return toggleCheckLine(md, hits[0].line);
      }, (rel) => `Ticked off in ${nameOf(rel)}.`);
    },
  },
  {
    name: 'link_output',
    description: "Links a note in a project's Outputs section: something the project produced.",
    inputSchema: { type: 'object', properties: { project: text('Project name.'), note: text('Path or name of the note to link.') }, required: ['project', 'note'] },
    run: (args, ctx) => {
      const note = ctx.vault.findNote(str(args, 'note'));
      return editProject(ctx, str(args, 'project'), (md) => addNoteLink(md, 'outputs', ctx.vault.linktext(note), ctx.today),
        (rel) => `Linked ${nameOf(note)} under Outputs in ${nameOf(rel)}.`);
    },
  },
  {
    name: 'get_today',
    description: "Today's Clarity daily note: reminders, tasks and habits.",
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: (_args, ctx) => {
      const rel = `${ctx.vault.settings.dailyFolder}/${ctx.today}.md`;
      if (!ctx.vault.exists(rel) || ctx.vault.isHidden(rel)) return `No daily note for ${ctx.today} yet. It is created when the user opens Obsidian.`;
      const day = parseDaily(ctx.vault.masked(rel), ctx.today);
      const check = (c: { done: boolean; text: string }): string => `- [${c.done ? 'x' : ' '}] ${c.text}`;
      return [`Daily note ${rel}`, '', 'Reminders:', ...day.reminders.map((r) => `- ${r.time} ${r.text}`), '', 'Tasks:', ...day.tasks.map(check),
        '', 'Habits:', ...day.habits.map(check)].join('\n');
    },
  },
  {
    name: 'add_task',
    description: "Adds a task to today's daily note.",
    inputSchema: { type: 'object', properties: { text: text('The task, one line.') }, required: ['text'] },
    run: (args, ctx) => {
      const rel = `${ctx.vault.settings.dailyFolder}/${ctx.today}.md`;
      if (!ctx.vault.exists(rel) || ctx.vault.isHidden(rel)) throw new ToolError(`No daily note for ${ctx.today} yet. It is created when the user opens Obsidian.`);
      ctx.vault.write(rel, addTask(ctx.vault.raw(rel), str(args, 'text').split(/\r?\n/)[0]));
      return `Added to today's tasks.`;
    },
  },
  {
    name: 'search_notes',
    description: 'Finds notes whose title or text contains every word of the query. Returns paths with a short excerpt.',
    inputSchema: { type: 'object', properties: { query: text('Words to look for.'), limit: { type: 'number', description: 'Most results to return. Defaults to 20.' } }, required: ['query'] },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => {
      const words = str(args, 'query').toLowerCase().split(/\s+/).filter(Boolean);
      const limit = Math.max(1, Math.min(100, Number(args.limit) || 20));
      const hits: { rel: string; score: number; excerpt: string }[] = [];
      for (const rel of ctx.vault.visibleNotes()) {
        const body = ctx.vault.masked(rel);
        const hay = `${rel}\n${body}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) continue;
        const inTitle = words.filter((w) => nameOf(rel).toLowerCase().includes(w)).length;
        const at = body.toLowerCase().indexOf(words[0]);
        const excerpt = at < 0 ? '' : body.slice(Math.max(0, at - 60), at + 100).replace(/\s+/g, ' ').trim();
        hits.push({ rel, score: inTitle, excerpt });
      }
      hits.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
      if (!hits.length) return 'No notes match.';
      return hits.slice(0, limit).map((h) => `- ${h.rel}${h.excerpt ? `\n  …${h.excerpt}…` : ''}`).join('\n')
        + (hits.length > limit ? `\n(${hits.length - limit} more)` : '');
    },
  },
  {
    name: 'list_notes',
    description: 'Lists notes in a folder (and its subfolders) with their Clarity type. Without a folder, lists the whole vault.',
    inputSchema: { type: 'object', properties: { folder: text('Folder path inside the vault, like "Clarity/Projects".') } },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => {
      const folder = str(args, 'folder', false).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const list = ctx.vault.visibleNotes().filter((p) => !folder || isInFolder(p, folder));
      if (!list.length) return 'No notes there.';
      const shown = list.slice(0, 500).map((p) => {
        const type = ctx.vault.fm(p).clarity;
        return `- ${p}${type ? ` (${type})` : ''}`;
      });
      return shown.join('\n') + (list.length > 500 ? `\n(${list.length - 500} more; pass a folder)` : '');
    },
  },
  {
    name: 'read_note',
    description: 'Reads a note by path or name, with the notes that link to it.',
    inputSchema: { type: 'object', properties: { path: text('Path or name of the note.') }, required: ['path'] },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => noteText(ctx, ctx.vault.findNote(str(args, 'path'))),
  },
  {
    name: 'write_note',
    description: 'Creates a plain note, appends to one, or replaces one in full (the old text is backed up). For Clarity notes use create_project, create_area, create_card, create_action or create_daily_note, which add the right properties and sections. Prefer replace_in_note for small edits.',
    inputSchema: {
      type: 'object',
      properties: {
        path: text('Path inside the vault, like "Notes/Plan.md".'),
        content: text('Markdown text.'),
        mode: { type: 'string', enum: ['create', 'append', 'overwrite'], description: 'Defaults to create.' },
      },
      required: ['path', 'content'],
    },
    annotations: { destructiveHint: true },
    run: (args, ctx) => {
      const mode = str(args, 'mode', false) || 'create';
      const content = typeof args.content === 'string' ? args.content : '';
      if (mode === 'create') {
        const rel = ctx.vault.newNotePath(str(args, 'path'));
        ctx.vault.write(rel, content.endsWith('\n') ? content : `${content}\n`);
        return `Created ${rel}.`;
      }
      const rel = ctx.vault.findNote(str(args, 'path'));
      const before = ctx.vault.raw(rel);
      const eol = before.includes('\r\n') ? '\r\n' : '\n';
      if (mode === 'append') {
        const add = content.replace(/\r?\n/g, eol);
        ctx.vault.write(rel, `${before}${before === '' || before.endsWith('\n') ? '' : eol}${add}${add.endsWith(eol) ? '' : eol}`);
        return `Appended to ${rel}.`;
      }
      if (mode !== 'overwrite') throw new ToolError('mode must be create, append or overwrite.');
      if (ctx.vault.hasHiddenLinks(rel)) throw new ToolError(`${rel} links to notes you can't see, so it can't be replaced in full. Use replace_in_note or append instead.`);
      const saved = ctx.vault.backup(rel);
      ctx.vault.write(rel, content.endsWith('\n') ? content : `${content}\n`);
      return `Replaced ${rel}. The previous text was saved to ${saved}.`;
    },
  },
  {
    name: 'replace_in_note',
    description: 'Replaces one exact passage in a note. The passage must appear exactly once; include more surrounding text if it appears more often.',
    inputSchema: {
      type: 'object',
      properties: { path: text('Path or name of the note.'), find: text('Exact text to replace.'), replace: text('New text. Empty removes the passage.') },
      required: ['path', 'find'],
    },
    run: (args, ctx) => {
      const rel = ctx.vault.findNote(str(args, 'path'));
      const before = ctx.vault.raw(rel);
      const eol = before.includes('\r\n') ? '\r\n' : '\n';
      const find = str(args, 'find').replace(/\r?\n/g, eol);
      const replace = (typeof args.replace === 'string' ? args.replace : '').replace(/\r?\n/g, eol);
      const count = before.split(find).length - 1;
      if (count !== 1) throw new ToolError(count ? `That text appears ${count} times in ${rel}; include more around it.` : `That text is not in ${rel}. Read the note again and copy it exactly.`);
      ctx.vault.write(rel, before.replace(find, () => replace));
      return `Updated ${rel}.`;
    },
  },
  {
    name: 'delete_note',
    description: "Deletes a note by moving it to the vault's .trash folder, where the user can restore it.",
    inputSchema: { type: 'object', properties: { path: text('Path or name of the note.') }, required: ['path'] },
    annotations: { destructiveHint: true },
    run: (args, ctx) => {
      const rel = ctx.vault.findNote(str(args, 'path'));
      return `Moved ${rel} to ${ctx.vault.trash(rel)}.`;
    },
  },
];

export const SERVER_INSTRUCTIONS = [
  "Clarity is the user's Obsidian vault and the shared memory for their projects, used across Claude, Codex, models and sessions.",
  'When the working folder (or one above it) has a .clarity file, or the user mentions Clarity or a project, call current_project with the full path of your working directory to load the project: purpose, next actions and the research log of earlier sessions. A folder linked to an area (such as a product) has several projects: load the one the request is about, and ask when unsure. Elsewhere, leave Clarity alone; link a folder only when the user asks, always passing its full path.',
  'Keep it current as you go: log what you did, decided or left open with add_research_entry, add or tick off next actions, and link what you produce with link_output.',
  'Areas hold what lasts: add to their Standards, Observations and Open questions with add_to_area, and bind notes that belong to an area with bind_note_to_area. An area promoted from a project keeps working like one: log observations and questions in its Research & ideas, keep its Next actions current, and add rules to its Standards.',
  'Some notes are hidden from you by the user; links to them read "hidden note". Do not try to guess or recreate them.',
].join(' ');

export function runTool(name: string, args: Args, ctx: ToolContext): { text: string; isError: boolean } {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { text: `Unknown tool ${name}.`, isError: true };
  try {
    return { text: tool.run(args ?? {}, ctx), isError: false };
  } catch (e) {
    if (e instanceof ToolError) return { text: e.message, isError: true };
    return { text: `Clarity could not do that: ${e instanceof Error ? e.message : String(e)}`, isError: true };
  }
}
