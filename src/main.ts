import { Notice, Platform, Plugin } from 'obsidian';
import { DEFAULT_SETTINGS, type ClaritySettings } from './core/config';
import { toDateKey } from './core/dates';
import { exampleFiles } from './core/examples';
import { scaffoldFiles } from './core/scaffold';
import { registerCardPromotion } from './obsidian/card-promotion';
import { registerCommands } from './obsidian/commands';
import { registerProjectExplorer } from './obsidian/explorer';
import { openToday, registerDailySeeding } from './obsidian/daily-engine';
import { AddTaskModal, NewAreaModal, NewCardModal, NewProjectModal } from './obsidian/modals';
import { installServer, registerHiddenTracking } from './obsidian/ai-access';
import { registerAreaProjects } from './obsidian/area-projects';
import { registerBacklinks } from './obsidian/backlinks';
import { registerProjectResources } from './obsidian/project-resources';
import { registerResearchCommands } from './obsidian/research';
import { registerPlannerRows } from './obsidian/planner-rows';
import { registerResearchStyle } from './obsidian/research-style';
import { registerPropertiesPanel } from './obsidian/properties-panel';
import { ReminderScheduler } from './obsidian/reminders';
import { TodayView, VIEW_TYPE_TODAY, activateTodayView, type NewKind } from './obsidian/today-view';
import { createIfMissing, ensureFolder } from './obsidian/vault-io';
import { ClaritySettingTab } from './settings';

export default class ClarityPlugin extends Plugin {
  settings: ClaritySettings = { ...DEFAULT_SETTINGS };
  private reminders: ReminderScheduler | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new ClaritySettingTab(this.app, this));
    this.registerView(VIEW_TYPE_TODAY, (leaf) => new TodayView(leaf, this));
    registerCommands(this);
    registerDailySeeding(this);
    registerCardPromotion(this);
    registerProjectExplorer(this, () => this.settings);
    registerPropertiesPanel(this);
    registerProjectResources(this);
    registerBacklinks(this);
    registerAreaProjects(this);
    registerResearchCommands(this);
    registerResearchStyle(this);
    registerPlannerRows(this);
    registerHiddenTracking(this);

    this.reminders = new ReminderScheduler(this.app, () => this.settings);
    this.app.workspace.onLayoutReady(() => {
      installServer(this).catch((e) => console.error('Clarity: could not write the MCP server', e));
      this.applyReminderSetting();
      if (this.settings.openTodayOnStartup) void activateTodayView(this);
    });
  }

  onunload(): void {
    this.reminders?.stop();
  }

  async loadSettings(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ClaritySettings> | null) };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  applyReminderSetting(): void {
    if (this.settings.reminders) this.reminders?.start();
    else this.reminders?.stop();
  }

  openNew(kind: NewKind): void {
    const ctx = { app: this.app, settings: this.settings };
    if (kind === 'project') new NewProjectModal(ctx).open();
    else if (kind === 'area') new NewAreaModal(ctx).open();
    else new NewCardModal(ctx, kind).open();
  }

  openAddTask(): void {
    new AddTaskModal({ app: this.app, settings: this.settings }).open();
  }

  /** Desktop: today's note in the editor and the Today view in the sidebar. Phone: the Today view. */
  async openTodayEverywhere(): Promise<void> {
    if (!Platform.isPhone) await openToday(this.app, this.settings);
    await activateTodayView(this);
  }

  /** Creates the planner, templates and bases that are missing. Returns how many files were created. */
  async scaffold(notify = true): Promise<number> {
    let created = 0;
    for (const f of scaffoldFiles(this.settings)) {
      if ((await createIfMissing(this.app, f.path, f.content)).created) created++;
    }
    await ensureFolder(this.app, this.settings.actionsFolder);
    if (notify) new Notice(created ? `Created ${created} Clarity file${created === 1 ? '' : 's'}.` : 'Clarity folders are already set up.');
    return created;
  }

  /** Writes a small connected example set (areas, projects, cards, notes, daily notes). Never overwrites a file. */
  async addExamples(): Promise<number> {
    await this.scaffold(false);
    let created = 0;
    for (const f of exampleFiles(this.settings, toDateKey(new Date()))) {
      if ((await createIfMissing(this.app, f.path, f.content)).created) created++;
    }
    new Notice(created ? `Added ${created} example note${created === 1 ? '' : 's'}. Delete them any time.` : 'The example notes are already there.');
    return created;
  }
}
