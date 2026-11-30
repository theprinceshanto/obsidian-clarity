// File explorer ordering. Projects folder: active projects first (highest priority, then soonest deadline), then
// anything else, completed projects last. Areas folder: top-level areas first, then the areas inside them, level by
// level. Obsidian has no API for sorting the explorer, so this tags each file row with a class and an inline
// `order`, and the folder's child list is a flex column (see styles.css).

import { debounce, normalizePath, type Plugin, type TFile } from 'obsidian';
import type { ClaritySettings } from '../core/config';
import { PRIORITIES, priorityOf, priorityRank } from '../core/projects';
import { areaIndex } from './areas';
import { propsOf, typeOf } from './vault-io';

const ROW_CLASSES = ['clarity-project-active', 'clarity-project-completed', 'clarity-area-nested', 'clarity-area-first-nested', ...PRIORITIES.map((p) => `clarity-priority-${p}`)];
const LIST_CLASS = 'clarity-project-list';

type Group = 'active' | 'other' | 'completed';
const GROUP_RANK: Record<Group, number> = { active: 0, other: 1, completed: 2 };

function groupOf(status: unknown): Group {
  if (status === 'active') return 'active';
  if (status === 'completed') return 'completed';
  return 'other';
}

export function registerProjectExplorer(plugin: Plugin, getSettings: () => ClaritySettings): void {
  const { app } = plugin;

  /** The file rows directly inside `folder` in each open explorer, with the list made sortable. */
  const listsOf = (folder: string): HTMLElement[] => {
    const out: HTMLElement[] = [];
    for (const leaf of app.workspace.getLeavesOfType('file-explorer')) {
      const title = leaf.view.containerEl.querySelector(`.nav-folder-title[data-path="${CSS.escape(normalizePath(folder))}"]`);
      const list = title?.parentElement?.querySelector(':scope > .nav-folder-children');
      if (!(list instanceof HTMLElement)) continue;
      list.addClass(LIST_CLASS);
      out.push(list);
    }
    return out;
  };

  const pathOf = (row: HTMLElement): string => row.querySelector('.nav-file-title')?.getAttribute('data-path') ?? '';

  /** Areas folder: top-level areas first, then each level below; by name within a level. */
  const applyAreas = (): void => {
    const s = getSettings();
    const idx = areaIndex(app, s.templatesFolder);
    const depthOf = (name: string): number => {
      let d = 0;
      for (let p = idx.parentOf(name); p && d < 16; p = idx.parentOf(p)) d++;
      return d;
    };
    for (const list of listsOf(s.areasFolder)) {
      const meta = Array.from(list.querySelectorAll<HTMLElement>(':scope > .nav-file')).map((row) => {
        const file = app.vault.getFileByPath(pathOf(row));
        const isArea = !!file && typeOf(app, file) === 'area';
        return { row, depth: isArea ? depthOf(file.basename) : 99, name: pathOf(row) };
      });
      meta.sort((a, b) => a.depth - b.depth || a.name.localeCompare(b.name));
      const firstNested = meta.findIndex((m) => m.depth > 0);
      meta.forEach(({ row, depth }, i) => {
        row.removeClasses(ROW_CLASSES);
        if (depth > 0 && depth < 99) row.addClass('clarity-area-nested');
        // A line between the top-level areas and the ones inside them (only when both are there).
        if (i === firstNested && i > 0) row.addClass('clarity-area-first-nested');
        row.style.order = String(i);
      });
    }
  };

  const apply = (): void => {
    applyAreas();
    for (const list of listsOf(getSettings().projectsFolder)) {
      const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > .nav-file'));
      const meta = rows.map((row) => {
        const path = row.querySelector('.nav-file-title')?.getAttribute('data-path') ?? '';
        const file = app.vault.getFileByPath(path);
        const isProject = file && typeOf(app, file) === 'project';
        const p = isProject ? propsOf(app, file as TFile) : {};
        return { row, group: groupOf(p.status), priority: p.priority, deadline: typeof p.deadline === 'string' && p.deadline ? p.deadline : '9999', name: path };
      });
      meta.sort((a, b) => GROUP_RANK[a.group] - GROUP_RANK[b.group] || priorityRank(a.priority) - priorityRank(b.priority) || a.deadline.localeCompare(b.deadline) || a.name.localeCompare(b.name));
      meta.forEach(({ row, group, priority }, i) => {
        row.removeClasses(ROW_CLASSES);
        if (group !== 'other') row.addClass(`clarity-project-${group}`);
        if (group === 'active') row.addClass(`clarity-priority-${priorityOf(priority)}`);
        row.style.order = String(i);
      });
    }
  };

  const requestApply = debounce(apply, 150, true);

  plugin.registerEvent(app.metadataCache.on('changed', requestApply));
  plugin.registerEvent(app.metadataCache.on('resolved', requestApply));
  plugin.registerEvent(app.vault.on('create', requestApply));
  plugin.registerEvent(app.vault.on('delete', requestApply));
  plugin.registerEvent(app.vault.on('rename', requestApply));
  plugin.registerEvent(app.workspace.on('layout-change', requestApply));

  // The explorer renders folder contents lazily (on expand), so watch for rows being added.
  let observer: MutationObserver | null = null;
  const observe = (): void => {
    observer?.disconnect();
    observer = new MutationObserver(requestApply);
    for (const leaf of app.workspace.getLeavesOfType('file-explorer')) {
      observer.observe(leaf.view.containerEl, { childList: true, subtree: true });
    }
    requestApply();
  };
  app.workspace.onLayoutReady(observe);
  plugin.registerEvent(app.workspace.on('layout-change', observe));

  plugin.register(() => {
    observer?.disconnect();
    for (const leaf of app.workspace.getLeavesOfType('file-explorer')) {
      leaf.view.containerEl.querySelectorAll<HTMLElement>(`.${LIST_CLASS}, .nav-file`).forEach((el) => {
        el.removeClass(LIST_CLASS);
        el.removeClasses(ROW_CLASSES);
        el.style.order = '';
      });
    }
  });
}
