// Renders the "Backlinks" section of a card. The note holds an empty ```clarity-backlinks block; this fills it
// with every note that links to the card, so the section stays current without anyone maintaining it.

import { MarkdownRenderChild, debounce, setIcon, type MarkdownPostProcessorContext, type TFile } from 'obsidian';
import type ClarityPlugin from '../main';
import { resourceRow } from './project-resources';

export const BACKLINKS_BLOCK = 'clarity-backlinks';

export function registerBacklinks(plugin: ClarityPlugin): void {
  plugin.registerMarkdownCodeBlockProcessor(BACKLINKS_BLOCK, (_src: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    ctx.addChild(new BacklinksView(plugin, el, ctx.sourcePath));
  });
}

/** Paths of notes that link to `path`, by name. */
export function backlinkFiles(plugin: ClarityPlugin, path: string): TFile[] {
  const { app } = plugin;
  return Object.entries(app.metadataCache.resolvedLinks)
    .filter(([src, targets]) => src !== path && targets[path])
    .map(([src]) => app.vault.getFileByPath(src))
    .filter((f): f is TFile => !!f)
    .sort((a, b) => a.basename.localeCompare(b.basename));
}

class BacklinksView extends MarkdownRenderChild {
  private readonly refresh = debounce(() => this.render(), 250, true);

  constructor(private readonly plugin: ClarityPlugin, el: HTMLElement, private readonly sourcePath: string) {
    super(el);
  }

  onload(): void {
    this.registerDomEvent(this.containerEl, 'mousedown', (e) => e.stopPropagation());
    this.render();
    const { metadataCache, vault } = this.plugin.app;
    this.registerEvent(metadataCache.on('resolved', this.refresh));
    this.registerEvent(vault.on('rename', this.refresh));
    this.registerEvent(vault.on('delete', this.refresh));
  }

  private render(): void {
    const el = this.containerEl;
    el.empty();
    el.addClass('clarity-root', 'clarity-resources');
    const files = backlinkFiles(this.plugin, this.sourcePath);
    if (!files.length) {
      const empty = el.createDiv({ cls: 'clarity-res-empty' });
      setIcon(empty.createSpan({ cls: 'clarity-res-empty-icon' }), 'link-2');
      empty.createSpan({ text: 'No backlinks yet. Notes that link to this card will show up here.' });
      return;
    }
    const list = el.createDiv({ cls: 'clarity-res-list' });
    for (const f of files) resourceRow(this.plugin.app, list, f, 'Links to this card');
  }
}
