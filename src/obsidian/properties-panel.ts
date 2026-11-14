// An interactive header for every note inside the Clarity folder, shown in place of Obsidian's plain
// Properties block. Pills open menus and write straight back to the note's properties; "All properties"
// brings the native block back for anything the header does not cover.

import { MarkdownView, Menu, normalizePath, setIcon, type TFile } from 'obsidian';
import { daysBetween, toDateKey } from '../core/dates';
import { parseWikiTarget, toWikiValue } from '../core/links';
import { isInFolder } from '../core/notes';
import { IDEA_FORMATS, REFERENCE_CATEGORIES } from '../core/cards';
import { PRIORITIES, priorityOf, type Priority } from '../core/projects';
import type ClarityPlugin from '../main';
import { CompleteProjectModal } from './modals';
import { addResearchEntry, toggleResearchFolds } from './research';
import { filesOfType, propsOf, setProps, typeOf } from './vault-io';

const PANEL = 'clarity-props';
const KICKER: Record<string, string> = { project: 'Project', area: 'Area', insight: 'Insight', idea: 'Idea', reference: 'Reference', daily: 'Daily note', planner: 'Planner', note: 'Note' };
const ANCHORS = '.metadata-container';
const FALLBACK_ANCHORS = '.cm-contentContainer, .markdown-preview-section';
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function registerPropertiesPanel(plugin: ClarityPlugin): void {
  const { app } = plugin;
  const ctx = (): { app: typeof app; settings: typeof plugin.settings } => ({ app, settings: plugin.settings });

  const pill = (parent: HTMLElement, label: string, value: string, cls: string, onClick?: (e: MouseEvent) => void, tip?: string): HTMLElement => {
    const el = parent.createEl(onClick ? 'button' : 'span', { cls: `clarity-chip ${cls}${onClick ? ' is-action' : ''}` });
    el.createSpan({ cls: 'clarity-chip-label', text: label });
    el.createSpan({ cls: 'clarity-chip-value', text: value });
    if (onClick) {
      el.createSpan({ cls: 'clarity-chip-caret' });
      el.addEventListener('click', (e) => onClick(e as MouseEvent));
    }
    if (tip) el.setAttr('title', tip);
    return el;
  };

  const menuFor = (e: MouseEvent, fill: (m: Menu) => void): void => {
    const m = new Menu();
    fill(m);
    m.showAtMouseEvent(e);
  };

  const choose = (m: Menu, title: string, current: string, set: () => void, dot?: string): void => {
    m.addItem((i) => {
      i.setTitle(title).setChecked(current === title.toLowerCase()).onClick(set);
      if (dot) (i as unknown as { dom?: HTMLElement }).dom?.addClass('clarity-menu-dot', `is-${dot}`);
    });
  };

  function renderProject(panel: HTMLElement, file: TFile, p: Record<string, unknown>): void {
    const status = p.status === 'completed' ? 'completed' : 'active';
    const priority = priorityOf(p.priority);
    pill(panel, 'Status', cap(status), `is-status is-${status}`, (e) => menuFor(e, (m) => {
      m.addItem((i) => i.setTitle('Active').setChecked(status === 'active').onClick(() => {
        if (status !== 'active') void setProps(app, file, (fm) => { fm.status = 'active'; });
      }));
      m.addItem((i) => i.setTitle('Completed…').setChecked(status === 'completed').onClick(() => {
        if (status !== 'completed') new CompleteProjectModal(ctx(), file).open();
      }));
    }));
    pill(panel, 'Priority', cap(priority), `is-priority is-${priority}`, (e) => menuFor(e, (m) => {
      for (const v of PRIORITIES) choose(m, cap(v), priority, () => void setProps(app, file, (fm) => { fm.priority = v satisfies Priority; }), v);
    }));

    const area = parseWikiTarget(p.area);
    pill(panel, 'Area', area ?? 'None', 'is-area', (e) => menuFor(e, (m) => {
      m.addItem((i) => i.setTitle('None').setChecked(!area).onClick(() => void setProps(app, file, (fm) => { fm.area = ''; })));
      filesOfType(app, 'area', plugin.settings.templatesFolder)
        .sort((a, b) => a.basename.localeCompare(b.basename))
        .forEach((f) => m.addItem((i) => i.setTitle(f.basename).setChecked(area === f.basename).onClick(() => void setProps(app, file, (fm) => { fm.area = toWikiValue(f.basename); }))));
      if (area) {
        m.addSeparator();
        m.addItem((i) => i.setTitle(`Open ${area}`).setIcon('arrow-up-right').onClick(() => {
          const t = app.metadataCache.getFirstLinkpathDest(area, file.path);
          if (t) void app.workspace.getLeaf(false).openFile(t);
        }));
      }
    }));

    const deadline = typeof p.deadline === 'string' ? p.deadline : '';
    const dl = panel.createDiv({ cls: 'clarity-chip is-deadline is-action' });
    dl.createSpan({ cls: 'clarity-chip-label', text: 'Due' });
    const input = dl.createEl('input', { type: 'date', cls: 'clarity-date-input', attr: { 'aria-label': 'Deadline' } });
    input.value = /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : '';
    input.addEventListener('change', () => void setProps(app, file, (fm) => { fm.deadline = input.value; }));
    if (input.value && status === 'active') {
      const left = daysBetween(toDateKey(new Date()), input.value);
      dl.createSpan({ cls: `clarity-chip-note${left <= 21 ? ' is-due' : ''}`, text: left < 0 ? `${-left}d late` : left === 0 ? 'today' : `${left}d` });
    }
  }

  function renderCard(panel: HTMLElement, file: TFile, type: string, p: Record<string, unknown>): void {
    if (type !== 'reference') {
      const status = p.status === 'linked' ? 'linked' : 'raw';
      pill(panel, 'Status', cap(status), `is-status is-${status}`, undefined, status === 'raw' ? 'Raw until it has a link' : 'Has at least one link');
    }
    if (type === 'idea') {
      const format = typeof p.format === 'string' ? p.format : 'none';
      pill(panel, 'Format', cap(format), 'is-format', (e) => menuFor(e, (m) => {
        for (const f of IDEA_FORMATS) choose(m, cap(f), format, () => void setProps(app, file, (fm) => { fm.format = f; }));
      }));
    }
    if (type === 'reference') {
      const category = typeof p.category === 'string' ? p.category : 'other';
      pill(panel, 'Category', cap(category), 'is-format', (e) => menuFor(e, (m) => {
        for (const c of REFERENCE_CATEGORIES) choose(m, cap(c), category, () => void setProps(app, file, (fm) => { fm.category = c; }));
      }));
    }
    if (typeof p.created === 'string') pill(panel, 'Created', p.created, 'is-meta');
  }

  /** Which Clarity type a file gets a header for: its `clarity` property, or "note" for other notes inside the Clarity folder. */
  function kindOf(file: TFile | null): string | undefined {
    if (!file || file.extension !== 'md') return undefined;
    const s = plugin.settings;
    if (isInFolder(file.path, normalizePath(s.templatesFolder)) || isInFolder(file.path, normalizePath(s.viewsFolder))) return undefined;
    const t = typeOf(app, file);
    if (t) return t;
    return isInFolder(file.path, normalizePath(s.root)) ? 'note' : undefined;
  }

  /** List items between a level-2 heading and the next heading, from the metadata cache. */
  function itemsUnder(file: TFile, heading: string): { task: string | undefined }[] {
    const cache = app.metadataCache.getFileCache(file);
    const heads = cache?.headings ?? [];
    const idx = heads.findIndex((h) => h.level === 2 && h.heading.trim().toLowerCase() === heading.toLowerCase());
    if (idx < 0) return [];
    const start = heads[idx].position.start.line;
    const end = heads[idx + 1]?.position.start.line ?? Infinity;
    return (cache?.listItems ?? []).filter((li) => li.position.start.line > start && li.position.start.line < end).map((li) => ({ task: li.task }));
  }

  /** Everything derived from other notes, so the header refreshes when it changes. */
  function statsOf(file: TFile, type: string): unknown {
    if (type === 'planner') return { r: itemsUnder(file, 'Recurring').length, h: itemsUnder(file, 'Habits').length };
    if (type === 'note') {
      const tpl = plugin.settings.templatesFolder;
      return [...filesOfType(app, 'project', tpl), ...filesOfType(app, 'area', tpl)].map((f) => f.path).sort();
    }
    return null;
  }

  function renderDaily(row: HTMLElement): void {
    const b = row.createEl('button', { cls: 'clarity-chip is-cta' });
    setIcon(b.createSpan({ cls: 'clarity-chip-icon' }), 'sun');
    b.createSpan({ text: 'Today view' });
    b.addEventListener('click', () => void plugin.openTodayEverywhere());
  }

  function renderBinding(row: HTMLElement, file: TFile, p: Record<string, unknown>): void {
    const area = parseWikiTarget(p.area);
    const project = parseWikiTarget(p.project);
    const pick = (key: 'area' | 'project', current: string | null, files: TFile[]) => (e: MouseEvent): void => menuFor(e, (m) => {
      m.addItem((i) => i.setTitle('None').setChecked(!current).onClick(() => void setProps(app, file, (fm) => { delete fm[key]; })));
      files.sort((a, b) => a.basename.localeCompare(b.basename)).forEach((f) => m.addItem((i) => i.setTitle(f.basename).setChecked(current === f.basename).onClick(() => void setProps(app, file, (fm) => { fm[key] = toWikiValue(f.basename); }))));
    });
    const tpl = plugin.settings.templatesFolder;
    pill(row, 'Area', area ?? 'None', 'is-area', pick('area', area, filesOfType(app, 'area', tpl)));
    pill(row, 'Project', project ?? 'None', 'is-area', pick('project', project, filesOfType(app, 'project', tpl)));
  }

  function render(panel: HTMLElement, file: TFile, type: string, root: HTMLElement, view: MarkdownView): void {
    const p = propsOf(app, file);
    panel.empty();
    const head = panel.createDiv({ cls: 'clarity-props-head' });
    head.createSpan({ cls: 'clarity-kicker', text: KICKER[type] ?? cap(type) });
    const actions = head.createDiv({ cls: 'clarity-props-actions' });
    const all = actions.createEl('button', { cls: 'clarity-props-toggle', text: root.hasClass('clarity-show-native') ? 'Hide properties' : 'All properties' });
    all.addEventListener('click', () => {
      root.toggleClass('clarity-show-native', !root.hasClass('clarity-show-native'));
      all.setText(root.hasClass('clarity-show-native') ? 'Hide properties' : 'All properties');
    });
    const row = panel.createDiv({ cls: 'clarity-props-row' });
    if (type === 'project') {
      renderProject(row, file, p);
      const add = row.createEl('button', { cls: 'clarity-chip is-cta', attr: { title: "Add today's entry to Research & ideas" } });
      setIcon(add.createSpan({ cls: 'clarity-chip-icon' }), 'plus');
      add.createSpan({ text: 'Research entry' });
      add.addEventListener('click', () => addResearchEntry(view));
      const fold = actions.createEl('button', { cls: 'clarity-props-toggle', text: 'Fold past', attr: { title: 'Fold or unfold past research entries' } });
      actions.insertBefore(fold, all);
      fold.addEventListener('click', () => toggleResearchFolds(view));
    }
    else if (type === 'daily') renderDaily(row);
    else if (type === 'planner') {
      const st = statsOf(file, 'planner') as { r: number; h: number };
      pill(row, 'Recurring', String(st.r), 'is-meta');
      pill(row, 'Habits', String(st.h), 'is-meta');
    } else if (type === 'area') {
      // Areas show their projects and resources in the note itself, so the header has no pills.
    } else if (type === 'note') renderBinding(row, file, p);
    else renderCard(row, file, type, p);
    // Action buttons (Today view, Research entry) sit beside "All properties"; the row keeps the note's state.
    row.querySelectorAll('.is-cta').forEach((el) => actions.prepend(el));
    if (!row.childElementCount) row.remove();
  }

  const sigOf = (file: TFile, type: string, root: HTMLElement): string =>
    `${file.path}|${type}|${root.hasClass('clarity-show-native')}|${JSON.stringify(propsOf(app, file))}|${JSON.stringify(statsOf(file, type))}`;

  const apply = (): void => {
    app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) return;
      const root = view.containerEl;
      const file = view.file;
      const type = kindOf(file);
      root.toggleClass('clarity-has-panel', !!type);

      // Anchor on Obsidian's Properties block; notes without properties get it above the document body.
      const mcs = Array.from(root.querySelectorAll<HTMLElement>(ANCHORS));
      const anchors = mcs.length ? mcs : Array.from(root.querySelectorAll<HTMLElement>(FALLBACK_ANCHORS));
      root.querySelectorAll<HTMLElement>(`.${PANEL}`).forEach((el) => {
        const next = el.nextElementSibling;
        if (!type || !(next instanceof HTMLElement) || !anchors.includes(next)) el.remove();
      });
      if (!type || !file) return;
      anchors.forEach((anchor) => {
        let panel = anchor.previousElementSibling instanceof HTMLElement && anchor.previousElementSibling.hasClass(PANEL) ? anchor.previousElementSibling : null;
        if (!panel) {
          panel = createDiv({ cls: PANEL });
          anchor.parentElement?.insertBefore(panel, anchor);
        }
        const sig = sigOf(file, type, root);
        if (panel.dataset.sig !== sig) {
          panel.dataset.sig = sig;
          render(panel, file, type, root, view);
        }
      });
    });
  };

  let timer = 0;
  const request = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(apply, 80);
  };

  plugin.registerEvent(app.workspace.on('file-open', request));
  plugin.registerEvent(app.workspace.on('active-leaf-change', request));
  plugin.registerEvent(app.workspace.on('layout-change', request));
  plugin.registerEvent(app.metadataCache.on('changed', request));
  plugin.registerEvent(app.metadataCache.on('resolved', request));

  // Obsidian re-renders the Properties block when switching between editing and reading; follow it.
  const observer = new MutationObserver(request);
  const watch = (): void => {
    observer.disconnect();
    app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) observer.observe(leaf.view.containerEl, { childList: true, subtree: true });
    });
    request();
  };
  app.workspace.onLayoutReady(watch);
  plugin.registerEvent(app.workspace.on('layout-change', watch));

  plugin.register(() => {
    observer.disconnect();
    window.clearTimeout(timer);
    app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      leaf.view.containerEl.removeClasses(['clarity-has-panel', 'clarity-show-native']);
      leaf.view.containerEl.querySelectorAll(`.${PANEL}`).forEach((el) => el.remove());
    });
  });
}
