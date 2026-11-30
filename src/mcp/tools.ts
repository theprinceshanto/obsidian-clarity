/// <reference types="node" />
// The tools Claude and Codex call. Each takes plain arguments and returns text for the model to read.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { frontmatter, linkTargets } from '../core/access';
import { addTask, parseDaily } from '../core/daily';
import { isInFolder } from '../core/notes';
import { addNoteLink } from '../core/project-links';
import { nextAction } from '../core/projects';
import { addToResearchEntry } from '../core/research';
import { appendToSection, parseCheckLine, sectionLines, toggleCheckLine } from '../core/sections';
import { HEADINGS } from '../core/types';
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

// ---------- projects ----------

function projects(ctx: ToolContext): string[] {
  const tpl = ctx.vault.settings.templatesFolder;
  return ctx.vault.visibleNotes().filter((p) => !isInFolder(p, tpl) && frontmatter(ctx.vault.raw(p)).clarity === 'project');
}

const nameOf = (rel: string): string => path.posix.basename(rel).replace(/\.md$/i, '');

function findProject(ctx: ToolContext, name: string): string {
  const all = projects(ctx);
  const want = name.trim().replace(/^\[\[|\]\]$/g, '').replace(/\.md$/i, '').toLowerCase();
  const exact = all.filter((p) => nameOf(p).toLowerCase() === want || p.toLowerCase().replace(/\.md$/, '') === want);
  const partial = exact.length ? exact : all.filter((p) => nameOf(p).toLowerCase().includes(want));
  if (partial.length === 1) return partial[0];
  const list = all.map((p) => `- ${nameOf(p)}`).join('\n') || '(none)';
  throw new ToolError(`${partial.length ? 'Several projects match' : 'No project matches'} "${name}". Projects:\n${list}`);
}

function projectLine(ctx: ToolContext, rel: string): string {
  const fm = frontmatter(ctx.vault.raw(rel));
  const next = nextAction(ctx.vault.raw(rel));
  const bits = [fm.status || 'active', fm.priority && `${fm.priority} priority`, fm.deadline && `due ${fm.deadline}`].filter(Boolean).join(', ');
  return `- ${nameOf(rel)} (${bits})${next ? ` — next: ${next}` : ''}`;
}

/** Visible notes that link to `rel`. */
function backlinks(ctx: ToolContext, rel: string): string[] {
  return ctx.vault.visibleNotes().filter((p) => p !== rel && linkTargets(ctx.vault.raw(p)).some((t) => ctx.vault.resolve(t) === rel));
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
  return `# Project: ${nameOf(rel)}\n${noteText(ctx, rel)}`;
}

function editProject(ctx: ToolContext, name: string, fn: (md: string) => string, done: (rel: string) => string): string {
  const rel = findProject(ctx, name);
  const before = ctx.vault.raw(rel);
  const after = fn(before);
  if (after === before) return `Nothing to change in ${nameOf(rel)}.`;
  ctx.vault.write(rel, after);
  return done(rel);
}

/** The project named in a .clarity file in `folder` or the nearest folder above it. */
function folderProject(folder: string): { file: string; name: string } | null {
  for (let dir = path.resolve(folder); ; dir = path.dirname(dir)) {
    const file = path.join(dir, CLARITY_FILE);
    try {
      if (fs.statSync(file).isFile()) {
        const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#')) ?? '';
        const name = line.replace(/^project\s*:\s*/i, '').replace(/^["']|["']$/g, '').replace(/^\[\[|\]\]$/g, '').trim();
        if (name) return { file, name };
      }
    } catch { /* keep looking */ }
    if (path.dirname(dir) === dir) return null;
  }
}

const bullets = (input: string): string[] =>
  input.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).map((l) => (/^\s*([-*+]|\d+[.)])\s/.test(l) ? l : `- ${l.trim()}`));

// ---------- the tools ----------

export const TOOLS: Tool[] = [
  {
    name: 'current_project',
    description: 'Start here. Loads the Clarity project linked to the folder you work in (through a .clarity file): its purpose, next actions, research log and outputs. Pass your working directory.',
    inputSchema: { type: 'object', properties: { folder: text('Your working directory. Defaults to the folder the client was started in.') } },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => {
      const folder = str(args, 'folder', false) || ctx.cwd;
      const link = folderProject(folder);
      if (!link) {
        return [`No ${CLARITY_FILE} file in ${folder} or above it, so this folder is not linked to a project.`,
          'Active projects:', ...projects(ctx).filter((p) => frontmatter(ctx.vault.raw(p)).status !== 'completed').map((p) => projectLine(ctx, p)),
          '', 'Ask the user which project this work belongs to, then call link_folder.'].join('\n');
      }
      return `Linked by ${link.file}\n\n${projectText(ctx, findProject(ctx, link.name))}`;
    },
  },
  {
    name: 'link_folder',
    description: 'Links a working folder (such as a code repository) to a Clarity project by writing a .clarity file in it. Only do this when the user agrees.',
    inputSchema: { type: 'object', properties: { project: text('Project name.'), folder: text('Folder to link. Defaults to the folder the client was started in.') }, required: ['project'] },
    run: (args, ctx) => {
      const rel = findProject(ctx, str(args, 'project'));
      const folder = path.resolve(str(args, 'folder', false) || ctx.cwd);
      if (!fs.statSync(folder).isDirectory()) throw new ToolError(`${folder} is not a folder.`);
      fs.writeFileSync(path.join(folder, CLARITY_FILE), `project: ${nameOf(rel)}\n`, 'utf8');
      return `Linked ${folder} to ${nameOf(rel)}. Future sessions in this folder load it with current_project.`;
    },
  },
  {
    name: 'list_projects',
    description: 'Lists Clarity projects with status, priority, deadline and next action.',
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['active', 'completed', 'all'], description: 'Defaults to active.' } } },
    annotations: { readOnlyHint: true },
    run: (args, ctx) => {
      const status = str(args, 'status', false) || 'active';
      const list = projects(ctx).filter((p) => status === 'all' || (frontmatter(ctx.vault.raw(p)).status === 'completed') === (status === 'completed'));
      return list.length ? list.map((p) => projectLine(ctx, p)).join('\n') : `No ${status === 'all' ? '' : `${status} `}projects.`;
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
          throw new ToolError(`${hits.length ? 'Several' : 'No'} open next actions match "${want}". Open ones:\n${open.map((l) => `- ${l.c!.text}`).join('\n') || '(none)'}`);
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
      const day = parseDaily(ctx.vault.raw(rel), ctx.today);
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
        const type = frontmatter(ctx.vault.raw(p)).clarity;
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
    description: 'Creates a note, appends to one, or replaces one in full (the old text is backed up). Prefer replace_in_note for small edits.',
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
  'At the start of work, call current_project with your working directory to load the project: purpose, next actions and the research log of earlier sessions.',
  'Keep it current as you go: log what you did, decided or left open with add_research_entry, add or tick off next actions, and link what you produce with link_output.',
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
