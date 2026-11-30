// Renders the "Relevant resources" section of a project note. The note holds an empty
// ```clarity-resources block; this fills it with outgoing links and backlinks (and, for an area,
// the notes bound to it), leaving out the project's area and anything linked in its Outputs section.

import { MarkdownRenderChild, debounce, setIcon, type App, type MarkdownPostProcessorContext, type TFile } from 'obsidian';
import { groupResources } from '../core/resources';
import { HEADINGS } from '../core/types';
import type ClarityPlugin from '../main';
import { areaIndex } from './areas';
import { typeOf } from './vault-io';

export const RESOURCES_BLOCK = 'clarity-resources';

type Relation = 'bound' | 'outgoing' | 'incoming';
type Filter = 'all' | Relation;

const KIND: Record<string, { label: string; icon: string }> = {
  project: { label: 'Project', icon: 'folder-kanban' },
  area: { label: 'Area', icon: 'compass' },
  insight: { label: 'Insight', icon: 'lightbulb' },
  idea: { label: 'Idea', icon: 'sparkles' },
  reference: { label: 'Reference', icon: 'bookmark' },
  action: { label: 'Action', icon: 'zap' },
  daily: { label: 'Daily', icon: 'calendar' },
  planner: { label: 'Planner', icon: 'repeat' },
};
const NOTE_KIND = { label: 'Note', icon: 'file-text' };

const RELATION: Record<Relation, { chip: string; sub: (noun: string) => string }> = {
  bound: { chip: 'Bound', sub: (n) => `Bound to this ${n}` },
  outgoing: { chip: 'Links to', sub: (n) => `Linked in this ${n}` },
  incoming: { chip: 'Linked from', sub: (n) => `Mentions this ${n}` },
};

export function registerProjectResources(plugin: ClarityPlugin): void {
  plugin.registerMarkdownCodeBlockProcessor(RESOURCES_BLOCK, (_src: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    ctx.addChild(new ResourcesView(plugin, el, ctx.sourcePath));
  });
}

interface Item { file: TFile; relation: Relation; noun: string }

class ResourcesView extends MarkdownRenderChild {
  private readonly refresh = debounce(() => this.render(), 250, true);
  private filter: Filter = 'all';

  constructor(private readonly plugin: ClarityPlugin, el: HTMLElement, private readonly sourcePath: string) {
    super(el);
  }

  onload(): void {
    // A click inside the card must not drop the cursor into the code block and reveal its raw source.
    this.registerDomEvent(this.containerEl, 'mousedown', (e) => e.stopPropagation());
    this.render();
    const { metadataCache, vault } = this.plugin.app;
    this.registerEvent(metadataCache.on('resolved', this.refresh));
    this.registerEvent(metadataCache.on('changed', this.refresh));
    this.registerEvent(vault.on('rename', this.refresh));
    this.registerEvent(vault.on('delete', this.refresh));
  }

  private collect(): Item[] | null {
    const { app } = this.plugin;
    const project = app.vault.getFileByPath(this.sourcePath);
    if (!project) return null;
    // The same block serves projects and areas: an area binds notes through `area`, a project through `project`.
    const isArea = typeOf(app, project) === 'area';
    const noun = isArea ? 'area' : 'project';

    const cache = app.metadataCache.getFileCache(project);
    const outputsRange = sectionLines(cache?.headings ?? [], HEADINGS.outputs);
    const targetOf = (link: string): TFile | null => app.metadataCache.getFirstLinkpathDest(link.split('#')[0].split('|')[0], project.path);

    const outputs: string[] = [];
    const outgoing: string[] = [];
    for (const l of cache?.links ?? []) {
      const t = targetOf(l.link);
      if (!t) continue;
      const line = l.position.start.line;
      if (outputsRange && line > outputsRange.start && line < outputsRange.end) outputs.push(t.path);
      else outgoing.push(t.path);
    }

    const idx = areaIndex(app, this.plugin.settings.templatesFolder);
    // A project's own areas, and an area's parent and sub-areas, have their own places on the page.
    const parentArea = isArea ? idx.file(idx.parentOf(project.basename) ?? '') : null;
    const areaPaths = isArea
      ? [...idx.childrenOf(project), ...(parentArea ? [parentArea] : [])].map((f) => f.path)
      : idx.areasOf(project).map((n) => idx.file(n)!.path);

    const boundTo = app.vault.getMarkdownFiles()
      .filter((f) => isArea && f !== project && idx.areasOf(f).some((n) => n === project.basename));
    // An area lists its projects in their own section, so they stay out of the resources.
    const projectPaths = isArea ? boundTo.filter((f) => typeOf(app, f) === 'project').map((f) => f.path) : [];
    const bound = boundTo.filter((f) => !projectPaths.includes(f.path)).map((f) => f.path);
    const incoming = Object.entries(app.metadataCache.resolvedLinks)
      .filter(([src, targets]) => src !== project.path && targets[project.path])
      .map(([src]) => src);

    const groups = groupResources({
      bound,
      outgoing,
      incoming,
      exclude: [project.path, ...areaPaths, ...projectPaths, ...outputs],
    });

    const items: Item[] = [];
    for (const relation of ['bound', 'outgoing', 'incoming'] as Relation[]) {
      for (const path of groups[relation]) {
        const file = app.vault.getFileByPath(path);
        if (file) items.push({ file, relation, noun });
      }
    }
    return items;
  }

  private render(): void {
    const el = this.containerEl;
    el.empty();
    el.addClass('clarity-root', 'clarity-resources');
    const items = this.collect();
    if (!items) return;

    if (!items.length) {
      const empty = el.createDiv({ cls: 'clarity-res-empty' });
      setIcon(empty.createSpan({ cls: 'clarity-res-empty-icon' }), 'link-2');
      const area = typeOf(this.plugin.app, this.plugin.app.vault.getFileByPath(this.sourcePath)!) === 'area';
      empty.createSpan({ text: `Nothing yet. ${area ? 'Notes bound to this area, notes it links to' : 'Notes this project links to'} and notes that link to it show up here.` });
      return;
    }

    const count = (r: Relation): number => items.filter((i) => i.relation === r).length;
    if (this.filter !== 'all' && count(this.filter) === 0) this.filter = 'all';

    const bar = el.createDiv({ cls: 'clarity-res-filters', attr: { role: 'tablist' } });
    const chip = (f: Filter, label: string, n: number): void => {
      if (f !== 'all' && n === 0) return;
      const b = bar.createEl('button', { cls: `clarity-res-chip${this.filter === f ? ' is-active' : ''}`, attr: { role: 'tab', 'aria-selected': String(this.filter === f) } });
      b.createSpan({ text: label });
      b.createSpan({ cls: 'clarity-res-chip-n', text: String(n) });
      b.addEventListener('click', () => { this.filter = f; this.render(); });
    };
    chip('all', 'All', items.length);
    chip('bound', RELATION.bound.chip, count('bound'));
    chip('outgoing', RELATION.outgoing.chip, count('outgoing'));
    chip('incoming', RELATION.incoming.chip, count('incoming'));

    const list = el.createDiv({ cls: 'clarity-res-list' });
    for (const it of items.filter((i) => this.filter === 'all' || i.relation === this.filter)) this.row(list, it);
  }

  private row(list: HTMLElement, { file, relation, noun }: Item): void {
    resourceRow(this.plugin.app, list, file, RELATION[relation].sub(noun));
  }
}

/** One line in a resources-style list: type pill, then the note title. Click opens the note, Ctrl-click a new tab. */
export function resourceRow(app: App, list: HTMLElement, file: TFile, tip: string): void {
  const type = typeOf(app, file) ?? '';
  const kind = KIND[type] ?? NOTE_KIND;
  const row = list.createEl('a', { cls: `clarity-res-row is-${type || 'note'}`, href: '#', attr: { 'data-href': file.path, title: tip } });
  row.createSpan({ cls: 'clarity-res-kind', text: kind.label });
  row.createSpan({ cls: 'clarity-res-title', text: file.basename });
  row.addEventListener('click', (e) => {
    e.preventDefault();
    void app.workspace.getLeaf(e.ctrlKey || e.metaKey ? 'tab' : false).openFile(file);
  });
}

/** Line range strictly inside a level-2 section: after its heading, before the next heading. */
function sectionLines(headings: { heading: string; level: number; position: { start: { line: number } } }[], name: string): { start: number; end: number } | null {
  const i = headings.findIndex((h) => h.level === 2 && h.heading.trim().toLowerCase() === name.toLowerCase());
  if (i < 0) return null;
  return { start: headings[i].position.start.line, end: headings[i + 1]?.position.start.line ?? Infinity };
}
