// Dialogs for Clarity commands. Each one validates its input, writes through vault-io, and confirms with a notice.

import { Modal, Notice, Setting, normalizePath, type App, type TFile } from 'obsidian';
import {
  IDEA_FORMATS, REFERENCE_CATEGORIES, makeId, newCardNote,
} from '../core/cards';
import type { ClaritySettings } from '../core/config';
import { toDateKey } from '../core/dates';
import { areaNames, hasArea, toggleArea } from '../core/areas';
import { yamlFrontmatter } from '../core/notes';
import { promoteNote } from '../core/promote';
import { PRIORITIES, newAreaNote, newProjectNote, priorityOf, projectProof, setProof, type Priority } from '../core/projects';
import type { CardType } from '../core/types';
import { addTaskToToday, reportError } from './daily-engine';
import { createNote, editBody, ensureFolder, filesOfType, propsOf, setProps } from './vault-io';

interface Ctx {
  app: App;
  settings: ClaritySettings;
}

const byName = (a: TFile, b: TFile): number => a.basename.localeCompare(b.basename);

abstract class FormModal extends Modal {
  protected errorEl!: HTMLElement;
  private busy = false;

  constructor(protected readonly ctx: Ctx, private readonly heading: string, private readonly submitText: string) {
    super(ctx.app);
  }

  protected abstract build(el: HTMLElement): void;
  /** Returns an error message to show, or nothing when done. */
  protected abstract submit(): Promise<string | void>;

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass('clarity-root', 'clarity-modal');
    this.setTitle(this.heading);
    this.build(contentEl);
    this.errorEl = contentEl.createEl('p', { cls: 'clarity-error' });
    this.errorEl.hide();
    new Setting(contentEl)
      .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
      .addButton((b) => b.setButtonText(this.submitText).setCta().onClick(() => void this.run()));
    contentEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !e.isComposing) {
        e.preventDefault();
        void this.run();
      }
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }

  protected showError(msg: string): void {
    this.errorEl.setText(msg);
    this.errorEl.show();
  }

  private async run(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const err = await this.submit();
      if (err) this.showError(err);
      else this.close();
    } catch (e) {
      reportError(this.heading.toLowerCase(), e);
    } finally {
      this.busy = false;
    }
  }
}

async function openFile(app: App, file: TFile): Promise<void> {
  await app.workspace.getLeaf(false).openFile(file);
}

// ---------- Add task ----------

export class AddTaskModal extends FormModal {
  private text = '';
  constructor(ctx: Ctx) { super(ctx, 'Add task to today', 'Add task'); }
  protected build(el: HTMLElement): void {
    new Setting(el).setName('Task').addText((t) => {
      t.setPlaceholder('What needs doing today?').onChange((v) => (this.text = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
  }
  protected async submit(): Promise<string | void> {
    const text = this.text.trim();
    if (!text) return 'Write the task first.';
    await addTaskToToday(this.ctx.app, this.ctx.settings, text);
    new Notice(`Added "${text}" to today.`);
  }
}

// ---------- New card ----------

const CARD_FOLDER = (s: ClaritySettings, type: CardType): string =>
  type === 'insight' ? s.insightsFolder : type === 'idea' ? s.ideasFolder : s.referenceFolder;

const FIRST_SECTION: Record<CardType, string> = { insight: 'Short explanation', idea: 'Short description', reference: 'Content' };

export class NewCardModal extends FormModal {
  private title = '';
  private body = '';
  private format = 'none';
  private category = 'other';

  constructor(ctx: Ctx, private readonly type: CardType) { super(ctx, `Create ${type} card`, 'Create card'); }

  protected build(el: HTMLElement): void {
    new Setting(el).setName('Title').addText((t) => {
      t.onChange((v) => (this.title = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    if (this.type === 'idea') {
      new Setting(el).setName('Format').addDropdown((d) => {
        IDEA_FORMATS.forEach((f) => d.addOption(f, f));
        d.setValue(this.format).onChange((v) => (this.format = v));
      });
    }
    if (this.type === 'reference') {
      new Setting(el).setName('Category').addDropdown((d) => {
        REFERENCE_CATEGORIES.forEach((c) => d.addOption(c, c));
        d.setValue(this.category).onChange((v) => (this.category = v));
      });
    }
    // A reference is just a title and a category; its content is written in the note itself.
    if (this.type !== 'reference') new Setting(el).setName(FIRST_SECTION[this.type]).addTextArea((t) => t.onChange((v) => (this.body = v)));
    if (this.type !== 'reference') el.createEl('p', { cls: 'setting-item-description', text: 'New insights and ideas start raw. Linking one marks it linked.' });
  }

  protected async submit(): Promise<string | void> {
    const title = this.title.trim();
    if (!title) return 'Give the card a title.';
    const n = newCardNote(this.type, { title, body: this.body, format: this.format, category: this.category }, makeId(new Date(), Math.random), toDateKey(new Date()));
    const file = await createNote(this.ctx.app, CARD_FOLDER(this.ctx.settings, this.type), title, yamlFrontmatter(n.props), n.body);
    await openFile(this.ctx.app, file);
    new Notice(`Created ${this.type} card "${file.basename}".`);
  }
}

// ---------- New area / project ----------

export class NewAreaModal extends FormModal {
  private name = '';
  constructor(ctx: Ctx) { super(ctx, 'Create area', 'Create area'); }
  protected build(el: HTMLElement): void {
    new Setting(el).setName('Name').setDesc('An ongoing responsibility, like Writing or Health.').addText((t) => {
      t.onChange((v) => (this.name = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
  }
  protected async submit(): Promise<string | void> {
    const name = this.name.trim();
    if (!name) return 'Give the area a name.';
    const n = newAreaNote(name, makeId(new Date(), Math.random));
    const file = await createNote(this.ctx.app, this.ctx.settings.areasFolder, name, yamlFrontmatter(n.props), n.body);
    await openFile(this.ctx.app, file);
    new Notice(`Created area "${file.basename}".`);
  }
}

export class NewProjectModal extends FormModal {
  private title = '';
  private area = '';
  private deadline = '';
  private priority: Priority = 'medium';
  constructor(ctx: Ctx) { super(ctx, 'Create project', 'Create project'); }
  protected build(el: HTMLElement): void {
    new Setting(el).setName('Title').addText((t) => {
      t.onChange((v) => (this.title = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(el).setName('Area').addDropdown((d) => {
      d.addOption('', 'None');
      filesOfType(this.ctx.app, 'area', this.ctx.settings.templatesFolder).sort(byName).forEach((f) => d.addOption(f.basename, f.basename));
      d.onChange((v) => (this.area = v));
    });
    new Setting(el).setName('Priority').addDropdown((d) => {
      PRIORITIES.forEach((v) => d.addOption(v, v[0].toUpperCase() + v.slice(1)));
      d.setValue(this.priority);
      d.onChange((v) => (this.priority = priorityOf(v)));
    });
    new Setting(el).setName('Deadline').addText((t) => {
      t.inputEl.type = 'date';
      t.onChange((v) => (this.deadline = v));
    });
  }
  protected async submit(): Promise<string | void> {
    const title = this.title.trim();
    if (!title) return 'Give the project a title.';
    const n = newProjectNote({ title, area: this.area || undefined, deadline: this.deadline || undefined, priority: this.priority }, makeId(new Date(), Math.random));
    const file = await createNote(this.ctx.app, this.ctx.settings.projectsFolder, title, yamlFrontmatter(n.props), n.body);
    await openFile(this.ctx.app, file);
    new Notice(`Created project "${file.basename}".`);
  }
}

// ---------- Bind note ----------

export class BindNoteModal extends FormModal {
  /** Areas whose switch was changed, with the new state. Untouched entries stay as written. */
  private readonly changes = new Map<string, boolean>();
  constructor(ctx: Ctx, private readonly note: TFile) { super(ctx, 'Bind note to areas', 'Save binding'); }

  protected build(el: HTMLElement): void {
    const { app } = this.ctx;
    const current = areaNames(propsOf(app, this.note).area);
    el.createEl('p', { text: `Note: ${this.note.basename}` });
    const areas = filesOfType(app, 'area', this.ctx.settings.templatesFolder).sort(byName);
    if (!areas.length) el.createEl('p', { cls: 'setting-item-description', text: 'There are no areas yet.' });
    for (const a of areas) {
      new Setting(el).setName(a.basename).addToggle((t) => t.setValue(hasArea(current, a.basename)).onChange((on) => { this.changes.set(a.basename, on); }));
    }
    el.createEl('p', { cls: 'setting-item-description', text: "Written to the note's own area property, so the binding moves with the note. To put a note in a project, use the Project pill in its header." });
  }

  protected async submit(): Promise<string | void> {
    if (!this.changes.size) return 'Switch an area on or off first.';
    let names: string[] = [];
    await setProps(this.ctx.app, this.note, (fm) => {
      let value: unknown = fm.area;
      for (const [name, on] of this.changes) value = toggleArea(value, name, on);
      if (value === '') delete fm.area;
      else fm.area = value;
      names = areaNames(value);
    }, false);
    new Notice(names.length ? `Bound "${this.note.basename}" to ${names.join(', ')}.` : `Removed the areas from "${this.note.basename}".`);
  }
}

// ---------- Promote project to area ----------

/**
 * Turns a project into an area: the note moves to the Areas folder (links follow it), becomes `clarity: area` inside
 * the chosen area, drops its project-only properties and gains Standards, Observations, Open questions and Bound
 * projects. Its Purpose, research log, outputs and links stay.
 */
export async function promoteProject(app: App, settings: ClaritySettings, file: TFile, parent: string | null): Promise<TFile> {
  const dest = normalizePath(`${settings.areasFolder}/${file.basename}.md`);
  if (app.vault.getAbstractFileByPath(dest)) throw new Error(`There is already a note at ${dest}.`);
  // The same text change the AI's promote_project makes, so both promote a note identically.
  await editBody(app, file, (md) => promoteNote(md, parent, toDateKey(new Date())));
  await ensureFolder(app, settings.areasFolder);
  await app.fileManager.renameFile(file, dest);
  return file;
}

export class PromoteProjectModal extends FormModal {
  private parent = '';
  constructor(ctx: Ctx, private readonly project: TFile) { super(ctx, 'Promote project to area', 'Promote to area'); }

  protected build(el: HTMLElement): void {
    const { app } = this.ctx;
    const own = areaNames(propsOf(app, this.project).area).map((n) => n.split('/').pop()!);
    const areas = filesOfType(app, 'area', this.ctx.settings.templatesFolder).sort(byName).map((f) => f.basename);
    this.parent = own.find((n) => areas.includes(n)) ?? '';
    el.createEl('p', { text: `"${this.project.basename}" becomes an area. It moves to the Areas folder and keeps its purpose, research log, outputs and links. It gains Standards and Bound projects, keeps its project tools, and notes can be bound to it. Its next action shows in Today's tasks.` });
    new Setting(el).setName('Inside').setDesc('The area it sits in. Defaults to the project\'s own area.').addDropdown((d) => {
      d.addOption('', 'Nothing (top level)');
      for (const n of [...own.filter((x) => areas.includes(x)), ...areas.filter((x) => !own.includes(x))]) d.addOption(n, n);
      d.setValue(this.parent).onChange((v) => (this.parent = v));
    });
  }

  protected async submit(): Promise<string | void> {
    try {
      const file = await promoteProject(this.ctx.app, this.ctx.settings, this.project, this.parent || null);
      await openFile(this.ctx.app, file);
      new Notice(`"${file.basename}" is now an area${this.parent ? ` inside ${this.parent}` : ''}.`);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }
}

// ---------- Complete project ----------

export class CompleteProjectModal extends FormModal {
  private project: TFile | null;
  private proof = '';
  private proofInput: HTMLTextAreaElement | null = null;

  constructor(ctx: Ctx, project?: TFile | null) {
    super(ctx, 'Complete project', 'Complete project');
    this.project = project ?? null;
  }

  protected build(el: HTMLElement): void {
    const { app } = this.ctx;
    const active = filesOfType(app, 'project', this.ctx.settings.templatesFolder).filter((f) => propsOf(app, f).status !== 'completed').sort(byName);
    if (!this.project || !active.includes(this.project)) this.project = active[0] ?? null;
    new Setting(el).setName('Project').addDropdown((d) => {
      active.forEach((f) => d.addOption(f.path, f.basename));
      if (this.project) d.setValue(this.project.path);
      d.onChange((v) => {
        this.project = active.find((f) => f.path === v) ?? null;
        this.touched = false;
        this.errorEl.hide();
        void this.loadProof();
      });
    });
    new Setting(el).setName('Proof').setDesc('What shows this is done? A link, a number, a result.').addTextArea((t) => {
      this.proofInput = t.inputEl;
      t.onChange((v) => { this.proof = v; this.touched = true; });
    });
    void this.loadProof();
  }

  private original = '';
  private touched = false;

  private async loadProof(): Promise<void> {
    if (!this.project || !this.proofInput) return;
    const project = this.project;
    const text = projectProof(await this.ctx.app.vault.cachedRead(project));
    if (this.project !== project) return;
    this.original = text;
    // Never overwrite what the user typed while the note was loading.
    if (this.touched) return;
    this.proof = text;
    this.proofInput.value = text;
  }

  protected async submit(): Promise<string | void> {
    if (!this.project) return 'There are no active projects.';
    const proof = this.proof.trim();
    if (!proof) return 'Add proof before completing. It is what the project review reads later.';
    const file = this.project;
    // Leave the Proof section exactly as written unless the user changed it here.
    if (proof !== this.original.trim()) await editBody(this.ctx.app, file, (md) => setProof(md, proof));
    await setProps(this.ctx.app, file, (fm) => { fm.status = 'completed'; });
    new Notice(`Completed "${file.basename}".`);
  }
}
