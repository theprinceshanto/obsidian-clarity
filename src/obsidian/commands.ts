// Command palette entries and the ribbon icon.

import { Notice, TFile, normalizePath } from 'obsidian';
import type ClarityPlugin from '../main';
import { readPlannerFull, reportError } from './daily-engine';
import {
  AddTaskModal, BindNoteModal, CompleteProjectModal, PromoteProjectModal, NewAreaModal, NewCardModal, NewProjectModal,
} from './modals';
import { typeOf } from './vault-io';

export function registerCommands(plugin: ClarityPlugin): void {
  const { app } = plugin;
  const ctx = (): { app: typeof app; settings: typeof plugin.settings } => ({ app, settings: plugin.settings });
  const active = (): TFile | null => app.workspace.getActiveFile();

  const today = (): void => {
    plugin.openTodayEverywhere().catch((e) => reportError('open today', e));
  };

  plugin.addRibbonIcon('sun', 'Open today', today);

  plugin.addCommand({ id: 'open-today', name: 'Open today', callback: today });
  plugin.addCommand({ id: 'add-task', name: 'Add task to today', callback: () => new AddTaskModal(ctx()).open() });
  plugin.addCommand({ id: 'new-insight', name: 'Create insight card', callback: () => new NewCardModal(ctx(), 'insight').open() });
  plugin.addCommand({ id: 'new-idea', name: 'Create idea card', callback: () => new NewCardModal(ctx(), 'idea').open() });
  plugin.addCommand({ id: 'new-reference', name: 'Create reference card', callback: () => new NewCardModal(ctx(), 'reference').open() });
  plugin.addCommand({ id: 'new-area', name: 'Create area', callback: () => new NewAreaModal(ctx()).open() });
  plugin.addCommand({ id: 'new-project', name: 'Create project', callback: () => new NewProjectModal(ctx()).open() });

  plugin.addCommand({
    id: 'bind-note',
    name: 'Bind note to areas',
    callback: () => {
      const f = active();
      if (!f || f.extension !== 'md') {
        new Notice('Open the note you want to bind, then run this command again.');
        return;
      }
      new BindNoteModal(ctx(), f).open();
    },
  });

  plugin.addCommand({
    id: 'complete-project',
    name: 'Complete project',
    callback: () => {
      const f = active();
      new CompleteProjectModal(ctx(), f && typeOf(app, f) === 'project' ? f : null).open();
    },
  });

  plugin.addCommand({
    id: 'promote-project',
    name: 'Promote project to area',
    checkCallback: (checking) => {
      const f = active();
      if (!f || typeOf(app, f) !== 'project') return false;
      if (!checking) new PromoteProjectModal(ctx(), f).open();
      return true;
    },
  });

  plugin.addCommand({
    id: 'open-planner',
    name: 'Open planner',
    callback: async () => {
      const file = app.vault.getAbstractFileByPath(normalizePath(plugin.settings.plannerPath));
      if (!(file instanceof TFile)) {
        new Notice('No planner yet. Run "Create Clarity folders" first.');
        return;
      }
      await app.workspace.getLeaf(false).openFile(file);
      const { problems } = await readPlannerFull(app, plugin.settings);
      if (problems.length) {
        const first = problems[0];
        new Notice(
          `${problems.length} planner line${problems.length === 1 ? '' : 's'} skipped. Line ${first.line + 1}: ${first.reason}`,
          10000,
        );
      }
    },
  });

  plugin.addCommand({ id: 'scaffold', name: 'Create Clarity folders', callback: () => void plugin.scaffold() });
  plugin.addCommand({
    id: 'add-examples',
    name: 'Add example content',
    callback: () => { plugin.addExamples().catch((e) => reportError('add example content', e)); },
  });
}
