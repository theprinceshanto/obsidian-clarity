import { Notice, Platform, Plugin } from 'obsidian';
import { DEFAULT_SETTINGS, type ClaritySettings } from './core/config';
import { scaffoldFiles } from './core/scaffold';
import { registerCardPromotion } from './obsidian/card-promotion';
import { registerCommands } from './obsidian/commands';
import { openToday, registerDailySeeding } from './obsidian/daily-engine';
import { AddTaskModal, LinkCardModal } from './obsidian/modals';
import { ReminderScheduler } from './obsidian/reminders';
import { TodayView, VIEW_TYPE_TODAY, activateTodayView } from './obsidian/today-view';
import { createIfMissing } from './obsidian/vault-io';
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

    this.reminders = new ReminderScheduler(this.app, () => this.settings);
    this.app.workspace.onLayoutReady(() => {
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

  openLinkCard(): void {
    new LinkCardModal({ app: this.app, settings: this.settings }).open();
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
  async scaffold(): Promise<number> {
    let created = 0;
    for (const f of scaffoldFiles(this.settings)) {
      if ((await createIfMissing(this.app, f.path, f.content)).created) created++;
    }
    new Notice(created ? `Created ${created} Clarity file${created === 1 ? '' : 's'}.` : 'Clarity folders are already set up.');
    return created;
  }
}
