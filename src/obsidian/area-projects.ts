// Renders the "Bound projects" section of an area. The note holds an empty ```clarity-projects block; this
// fills it with every project in the area or any area below it: active ones first by
// priority and deadline, completed last. A project reached through a sub-area names that sub-area.

import { MarkdownRenderChild, debounce, setIcon, type MarkdownPostProcessorContext, type TFile } from 'obsidian';
import { priorityOf, priorityRank } from '../core/projects';
import type ClarityPlugin from '../main';
import { ensureSubAreasSection } from '../core/areas';
import { HEADINGS } from '../core/types';
import { areaIndex } from './areas';
import { propsOf, typeOf } from './vault-io';

export const PROJECTS_BLOCK = 'clarity-projects';
export const SUBAREAS_BLOCK = 'clarity-subareas';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function registerAreaProjects(plugin: ClarityPlugin): void {
  plugin.registerMarkdownCodeBlockProcessor(PROJECTS_BLOCK, (_src: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    ctx.addChild(new ProjectsView(plugin, el, ctx.sourcePath));
  });
  plugin.registerMarkdownCodeBlockProcessor(SUBAREAS_BLOCK, (_src: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    ctx.addChild(new SubAreasView(plugin, el, ctx.sourcePath));
  });

  // An area that gets its first area inside it (from the Inside pill, by hand, or from Claude or Codex) gains a
  // Sub-areas section. Only areas edited on this device are checked, so a synced change is not written twice.
  const { app } = plugin;
  const ensureParent = (file: TFile): void => {
    if (typeOf(app, file) !== 'area') return;
    const parent = areaIndex(app, plugin.settings.templatesFolder).parentOf(file.basename);
    const parentFile = parent ? areaIndex(app, plugin.settings.templatesFolder).file(parent) : null;
    if (!parentFile) return;
    const has = (app.metadataCache.getFileCache(parentFile)?.headings ?? []).some((h) => h.level === 2 && h.heading.trim().toLowerCase() === HEADINGS.subAreas.toLowerCase());
    if (!has) app.vault.process(parentFile, ensureSubAreasSection).catch((e) => console.error('Clarity: could not add Sub-areas', e));
  };
  plugin.registerEvent(app.metadataCache.on('changed', (file) => ensureParent(file)));
  app.workspace.onLayoutReady(() => areaIndex(app, plugin.settings.templatesFolder).areas.forEach(ensureParent));
}

/** The "Sub-areas" section: the areas directly inside this one, each with how many active projects it holds. */
class SubAreasView extends MarkdownRenderChild {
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
    const idx = areaIndex(app, this.plugin.settings.templatesFolder);
    const subs = idx.childrenOf(area);
    if (!subs.length) {
      const empty = el.createDiv({ cls: 'clarity-res-empty' });
      setIcon(empty.createSpan({ cls: 'clarity-res-empty-icon' }), 'compass');
      empty.createSpan({ text: 'No areas inside this one. Set an area\'s Inside pill to this area to add one.' });
      return;
    }
    const projects = app.vault.getMarkdownFiles().filter((f) => typeOf(app, f) === 'project' && propsOf(app, f).status !== 'completed');
    const list = el.createDiv({ cls: 'clarity-res-list' });
    for (const s of subs) {
      const active = projects.filter((p) => !!idx.reached(p, s)).length;
      const deeper = idx.childrenOf(s).length;
      const row = list.createEl('a', { cls: 'clarity-res-row is-area', href: '#', attr: { 'data-href': s.path } });
      row.createSpan({ cls: 'clarity-res-kind', text: 'Area' });
      row.createSpan({ cls: 'clarity-res-title', text: s.basename });
      const bits = [`${active} active project${active === 1 ? '' : 's'}`, ...(deeper ? [`${deeper} inside`] : [])];
      row.createSpan({ cls: 'clarity-res-via', text: bits.join(' · ') });
      row.addEventListener('click', (e) => {
        e.preventDefault();
        void app.workspace.getLeaf(e.ctrlKey || e.metaKey ? 'tab' : false).openFile(s);
      });
    }
  }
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

    if (!projects.length) {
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
