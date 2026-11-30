import { PluginSettingTab, Setting, type App } from 'obsidian';
import { withRoot, type ClaritySettings } from './core/config';
import type ClarityPlugin from './main';

type PathKey = Exclude<keyof ClaritySettings, 'reminders' | 'openTodayOnStartup' | 'headerOnAllNotes' | 'root'>;

const PATH_FIELDS: [PathKey, string, string][] = [
  ['dailyFolder', 'Daily notes folder', 'Point the core Daily notes plugin at the same folder so both agree.'],
  ['plannerPath', 'Planner note', 'Reminders, recurring tasks and habits for new daily notes.'],
  ['insightsFolder', 'Insights folder', ''],
  ['ideasFolder', 'Ideas folder', ''],
  ['referenceFolder', 'Reference folder', ''],
  ['actionsFolder', 'Actions folder', 'Actions typed in a note header are created here.'],
  ['areasFolder', 'Areas folder', ''],
  ['projectsFolder', 'Projects folder', ''],
  ['templatesFolder', 'Templates folder', 'Point the core Templates plugin here to use the Clarity templates.'],
  ['viewsFolder', 'Views folder', 'Where the Projects, Knowledge and Areas bases live.'],
];

export class ClaritySettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: ClarityPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;

    new Setting(containerEl)
      .setName('Create Clarity folders')
      .setDesc('Adds the planner, templates and views that are missing. Existing files are left as they are.')
      .addButton((b) => b.setButtonText('Create folders').setCta().onClick(() => void this.plugin.scaffold()));

    new Setting(containerEl)
      .setName('Add example content')
      .setDesc('Adds a small connected set of areas, projects, cards and daily notes to explore. Nothing is overwritten, and you can delete them any time.')
      .addButton((b) => b.setButtonText('Add examples').onClick(() => void this.plugin.addExamples()));

    new Setting(containerEl)
      .setName('Clarity folder')
      .setDesc('Changing this also moves the folders below that sit inside it. Files already created are not moved.')
      .addText((t) =>
        t.setValue(s.root).onChange(async (v) => {
          const root = v.trim().replace(/\/+$/, '');
          if (!root) return;
          this.plugin.settings = withRoot(this.plugin.settings, root);
          await this.plugin.saveSettings();
        }),
      )
      .addExtraButton((b) => b.setIcon('refresh-cw').setTooltip('Show updated paths').onClick(() => this.display()));

    for (const [key, name, desc] of PATH_FIELDS) {
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText((t) =>
          t.setValue(s[key]).onChange(async (v) => {
            const value = v.trim().replace(/\/+$/, '');
            if (!value) return;
            this.plugin.settings[key] = value;
            await this.plugin.saveSettings();
          }),
        );
    }

    new Setting(containerEl)
      .setName('Note header on all notes')
      .setDesc('Shows the Area and Project header on notes outside the Clarity folder too. Turn off to leave them with the standard properties. Reopen a note to see the change.')
      .addToggle((t) =>
        t.setValue(s.headerOnAllNotes).onChange(async (v) => {
          this.plugin.settings.headerOnAllNotes = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName('Reminders')
      .setDesc('Shows a notice at each reminder time in today\'s note. Reminders only fire while Obsidian is open.')
      .addToggle((t) =>
        t.setValue(s.reminders).onChange(async (v) => {
          this.plugin.settings.reminders = v;
          await this.plugin.saveSettings();
          this.plugin.applyReminderSetting();
        }),
      );

    new Setting(containerEl)
      .setName('Open today on startup')
      .setDesc('Opens the Today view when Obsidian starts.')
      .addToggle((t) =>
        t.setValue(s.openTodayOnStartup).onChange(async (v) => {
          this.plugin.settings.openTodayOnStartup = v;
          await this.plugin.saveSettings();
        }),
      );
  }
}
