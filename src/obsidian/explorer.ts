// File explorer ordering for the Projects folder: active projects first (highest priority, then soonest deadline), then
// anything else, completed projects last. Obsidian has no API for sorting the explorer, so this tags each
// file row with a class and an inline `order`, and the folder's child list is a flex column (see styles.css).

import { debounce, normalizePath, type Plugin, type TFile } from 'obsidian';
import type { ClaritySettings } from '../core/config';
import { PRIORITIES, priorityOf, priorityRank } from '../core/projects';
import { propsOf, typeOf } from './vault-io';

const ROW_CLASSES = ['clarity-project-active', 'clarity-project-completed', ...PRIORITIES.map((p) => `clarity-priority-${p}`)];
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

  const apply = (): void => {
    const folder = normalizePath(getSettings().projectsFolder);
    const explorers = app.workspace.getLeavesOfType('file-explorer');
    for (const leaf of explorers) {
      const root = leaf.view.containerEl;
      const title = root.querySelector(`.nav-folder-title[data-path="${CSS.escape(folder)}"]`);
      const list = title?.parentElement?.querySelector(':scope > .nav-folder-children');
      if (!(list instanceof HTMLElement)) continue;
      list.addClass(LIST_CLASS);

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
