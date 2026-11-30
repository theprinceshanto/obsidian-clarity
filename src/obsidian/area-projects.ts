// Renders the "Bound projects" section of an area. The note holds an empty ```clarity-projects block; this
// fills it with the area's sub-areas, then every project in the area or any area below it: active ones first by
// priority and deadline, completed last. A project reached through a sub-area names that sub-area.

import { MarkdownRenderChild, debounce, setIcon, type MarkdownPostProcessorContext, type TFile } from 'obsidian';
import { priorityOf, priorityRank } from '../core/projects';
import type ClarityPlugin from '../main';
import { areaIndex } from './areas';
import { propsOf, typeOf } from './vault-io';

export const PROJECTS_BLOCK = 'clarity-projects';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function registerAreaProjects(plugin: ClarityPlugin): void {
  plugin.registerMarkdownCodeBlockProcessor(PROJECTS_BLOCK, (_src: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    ctx.addChild(new ProjectsView(plugin, el, ctx.sourcePath));
  });
}

class ProjectsView extends MarkdownRenderChild {
  private readonly refresh = debounce(() => this.render(), 250, true);

  constructor(private readonly plugin: ClarityPlugin, el: HTMLElement, private readonly sourcePath: string) {
    super(el);
  }

  onload(): void {
    this.registerDomEvent(this.containerEl, 'mousedown', (e) => e.stopPropagation());
    this.render();
    const { metadataCache, vault } = this.plugin.app;
    this.registerEvent(metadataCache.on('resolved', this.refresh));
    this.registerEvent(metadataCache.on('changed', this.refresh));
    this.registerEvent(vault.on('rename', this.refresh));
    this.registerEvent(vault.on('delete', this.refresh));
  }

  private render(): void {
    const { app } = this.plugin;
    const el = this.containerEl;
    el.empty();
    el.addClass('clarity-root', 'clarity-resources');
    const area = app.vault.getFileByPath(this.sourcePath);
    if (!area) return;

    const group = (f: TFile): number => {
      const st = propsOf(app, f).status;
      return st === 'active' ? 0 : st === 'completed' ? 2 : 1;
    };
    const deadline = (f: TFile): string => (typeof propsOf(app, f).deadline === 'string' && propsOf(app, f).deadline ? String(propsOf(app, f).deadline) : '9999');
    const idx = areaIndex(app, this.plugin.settings.templatesFolder);
    const via = new Map<TFile, string>();
    const projects = app.vault.getMarkdownFiles()
      .filter((f) => {
        if (typeOf(app, f) !== 'project') return false;
        const through = idx.reached(f, area);
        if (through) via.set(f, through);
        return !!through;
      })
      .sort((a, b) => group(a) - group(b) || priorityRank(propsOf(app, a).priority) - priorityRank(propsOf(app, b).priority) || deadline(a).localeCompare(deadline(b)) || a.basename.localeCompare(b.basename));

    const subs = idx.childrenOf(area);
    if (!projects.length && !subs.length) {
      const empty = el.createDiv({ cls: 'clarity-res-empty' });
      setIcon(empty.createSpan({ cls: 'clarity-res-empty-icon' }), 'folder-kanban');
      empty.createSpan({ text: 'No projects yet. Projects set to this area, or to an area inside it, show up here.' });
      return;
    }

    const list = el.createDiv({ cls: 'clarity-res-list' });
    const open = (f: TFile) => (e: MouseEvent): void => {
      e.preventDefault();
      void app.workspace.getLeaf(e.ctrlKey || e.metaKey ? 'tab' : false).openFile(f);
    };
    for (const s of subs) {
      const count = projects.filter((p) => { const t = via.get(p); return !!t && t !== area.basename && (t === s.basename || idx.below(s).some((b) => b.basename === t)); }).length;
      const row = list.createEl('a', { cls: 'clarity-res-row is-area', href: '#', attr: { 'data-href': s.path, title: 'An area inside this one' } });
      row.createSpan({ cls: 'clarity-res-kind', text: 'Area' });
      row.createSpan({ cls: 'clarity-res-title', text: s.basename });
      if (count) row.createSpan({ cls: 'clarity-res-via', text: `${count} project${count === 1 ? '' : 's'}` });
      row.addEventListener('click', open(s));
    }
    for (const f of projects) {
      const p = propsOf(app, f);
      const done = p.status === 'completed';
      const priority = priorityOf(p.priority);
      const row = list.createEl('a', {
        cls: `clarity-res-row ${done ? 'is-done' : `is-prio-${priority}`}`,
        href: '#',
        attr: { 'data-href': f.path, title: done ? 'Completed' : `${cap(priority)} priority` },
      });
      row.createSpan({ cls: 'clarity-res-kind', text: done ? 'Done' : cap(priority) });
      row.createSpan({ cls: 'clarity-res-title', text: f.basename });
      const through = via.get(f);
      if (through && through !== area.basename) row.createSpan({ cls: 'clarity-res-via', text: through });
      row.addEventListener('click', open(f));
    }
  }
}
