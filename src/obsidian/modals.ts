// Dialogs for Clarity commands. Each one validates its input, writes through vault-io, and confirms with a notice.

import { FuzzySuggestModal, Modal, Notice, Setting, TFile, type App } from 'obsidian';
import {
  IDEA_FORMATS, REFERENCE_CATEGORIES, cardLinks, formatLinkLine, linkSectionFor, makeId, newCardNote, statusAfterLinks,
} from '../core/cards';
import type { ClaritySettings } from '../core/config';
import { toDateKey } from '../core/dates';
import { bindingUpdate } from '../core/links';
import { yamlFrontmatter } from '../core/notes';
import { newAreaNote, newProjectNote, projectProof, setProof } from '../core/projects';
import { appendToSection } from '../core/sections';
import { LINK_DIRECTIONS, type CardType, type LinkDirection } from '../core/types';
import { addTaskToToday, reportError } from './daily-engine';
import { createNote, editBody, filesOfType, propsOf, resolveLink, setProps, typeOf } from './vault-io';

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

const FIRST_SECTION: Record<CardType, string> = { insight: 'Preview', idea: 'Idea', reference: 'Content' };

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
    new Setting(el).setName(FIRST_SECTION[this.type]).addTextArea((t) => t.onChange((v) => (this.body = v)));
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
    new Setting(el).setName('Deadline').addText((t) => {
      t.inputEl.type = 'date';
      t.onChange((v) => (this.deadline = v));
    });
  }
  protected async submit(): Promise<string | void> {
    const title = this.title.trim();
    if (!title) return 'Give the project a title.';
    const n = newProjectNote({ title, area: this.area || undefined, deadline: this.deadline || undefined }, makeId(new Date(), Math.random));
    const file = await createNote(this.ctx.app, this.ctx.settings.projectsFolder, title, yamlFrontmatter(n.props), n.body);
    await openFile(this.ctx.app, file);
    new Notice(`Created project "${file.basename}".`);
  }
}

// ---------- Link card ----------

class FilePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly exclude: TFile | null, private readonly onPick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder('Choose the note this card links to');
  }
  getItems(): TFile[] { return this.app.vault.getMarkdownFiles().filter((f) => f !== this.exclude); }
  getItemText(f: TFile): string { return f.path.replace(/\.md$/, ''); }
  onChooseItem(f: TFile): void { this.onPick(f); }
}

export class LinkCardModal extends FormModal {
  private source: TFile | null;
  private target: TFile | null = null;
  private direction: LinkDirection = 'downstream';
  private reason = '';
  private targetLabel!: HTMLElement;
  private previewEl!: HTMLElement;
  private dirButtons = new Map<LinkDirection, HTMLButtonElement>();

  constructor(ctx: Ctx, source?: TFile | null) {
    super(ctx, 'Link card', 'Link card');
    this.source = source ?? null;
  }

  private cards(): TFile[] {
    const all = [...filesOfType(this.ctx.app, 'insight', this.ctx.settings.templatesFolder), ...filesOfType(this.ctx.app, 'idea', this.ctx.settings.templatesFolder)];
    const raw = (f: TFile): number => (propsOf(this.ctx.app, f).status === 'linked' ? 1 : 0);
    return all.sort((a, b) => raw(a) - raw(b) || byName(a, b));
  }

  protected build(el: HTMLElement): void {
    const cards = this.cards();
    if (!this.source || !cards.includes(this.source)) this.source = cards[0] ?? null;

    new Setting(el).setName('Card').addDropdown((d) => {
      cards.forEach((f) => d.addOption(f.path, `${f.basename} (${propsOf(this.ctx.app, f).status ?? 'raw'})`));
      if (this.source) d.setValue(this.source.path);
      d.onChange((v) => {
        this.source = cards.find((f) => f.path === v) ?? null;
        this.renderPreview();
      });
    });

    const t = new Setting(el).setName('Links to');
    this.targetLabel = t.controlEl.createSpan({ cls: 'clarity-target', text: 'Nothing chosen' });
    t.addButton((b) => b.setButtonText('Choose note').onClick(() => {
      new FilePicker(this.ctx.app, this.source, (f) => {
        this.target = f;
        this.targetLabel.setText(f.basename);
        this.renderPreview();
      }).open();
    }));

    const dir = new Setting(el).setName('Direction').setDesc('Downstream feeds the target. Upstream draws from it.');
    const group = dir.controlEl.createDiv({ cls: 'clarity-dir' });
    group.setAttr('role', 'radiogroup');
    for (const d of LINK_DIRECTIONS) {
      const b = group.createEl('button', { text: d[0].toUpperCase() + d.slice(1) });
      b.setAttr('type', 'button');
      b.addEventListener('click', () => {
        this.direction = d;
        this.renderDirection();
        this.renderPreview();
      });
      this.dirButtons.set(d, b);
    }
    this.renderDirection();

    new Setting(el).setName('Reason').addText((txt) => {
      txt.setPlaceholder('Why do these belong together?').onChange((v) => {
        this.reason = v;
        this.renderPreview();
      });
    });

    el.createDiv({ cls: 'setting-item-description', text: 'Line written to the card' });
    this.previewEl = el.createDiv({ cls: 'clarity-preview-line' });
    this.renderPreview();
  }

  private renderDirection(): void {
    for (const [d, b] of this.dirButtons) {
      b.toggleClass('is-active', d === this.direction);
      b.setAttr('aria-checked', String(d === this.direction));
      b.setAttr('role', 'radio');
    }
  }

  private linkText(): string {
    if (!this.target || !this.source) return 'Target';
    return this.ctx.app.metadataCache.fileToLinktext(this.target, this.source.path, true);
  }

  private renderPreview(): void {
    this.previewEl?.setText(formatLinkLine({ target: this.linkText(), direction: this.direction, reason: this.reason.trim() || 'reason' }));
  }

  protected async submit(): Promise<string | void> {
    const { app } = this.ctx;
    if (!this.source) return 'There are no insight or idea cards yet. Create one first.';
    if (!this.target) return 'Choose the note this card links to.';
    const reason = this.reason.trim();
    if (!reason) return 'Add a reason so the link still makes sense later.';
    const type = typeOf(app, this.source) as CardType;
    const heading = linkSectionFor(type);
    if (!heading) return 'Reference cards have no links section.';
    const line = formatLinkLine({ target: this.linkText(), direction: this.direction, reason });
    const before = propsOf(app, this.source).status as string | undefined;
    let count = 0;
    await editBody(app, this.source, (md) => {
      const out = appendToSection(md, heading, [line]);
      count = cardLinks(out, type).length;
      return out;
    });
    const next = statusAfterLinks(type, before, count);
    if (next && next !== before) await setProps(app, this.source, (fm) => { fm.status = next; });
    new Notice(before !== 'linked' && next === 'linked'
      ? `Linked "${this.source.basename}". Status changed from raw to linked.`
      : `Added a link to "${this.source.basename}".`);
  }
}

// ---------- Bind note ----------

export class BindNoteModal extends FormModal {
  private area = '';
  private project = '';
  constructor(ctx: Ctx, private readonly note: TFile) { super(ctx, 'Bind note to area or project', 'Save binding'); }

  private areaChanged = false;
  private projectChanged = false;

  /** Describes a current value the dropdown cannot show, so the user knows it is kept unless they change it. */
  private keptNote(setting: Setting, raw: unknown, resolved: string): void {
    if (raw === undefined || raw === null || raw === '' || resolved) return;
    setting.setDesc(`Currently ${Array.isArray(raw) ? raw.join(', ') : String(raw)}. Kept unless you choose another value.`);
  }

  protected build(el: HTMLElement): void {
    const { app } = this.ctx;
    const fm = propsOf(app, this.note);
    this.area = resolveLink(app, fm.area, this.note.path)?.basename ?? '';
    this.project = resolveLink(app, fm.project, this.note.path)?.basename ?? '';
    el.createEl('p', { text: `Note: ${this.note.basename}` });
    const areaSetting = new Setting(el).setName('Area').addDropdown((d) => {
      d.addOption('', 'None');
      filesOfType(app, 'area', this.ctx.settings.templatesFolder).sort(byName).forEach((f) => d.addOption(f.basename, f.basename));
      d.setValue(this.area).onChange((v) => { this.area = v; this.areaChanged = true; });
    });
    this.keptNote(areaSetting, fm.area, this.area);
    const projectSetting = new Setting(el).setName('Project').addDropdown((d) => {
      d.addOption('', 'None');
      filesOfType(app, 'project', this.ctx.settings.templatesFolder)
        .filter((f) => propsOf(app, f).status !== 'completed' || f.basename === this.project)
        .sort(byName)
        .forEach((f) => d.addOption(f.basename, f.basename));
      d.setValue(this.project).onChange((v) => { this.project = v; this.projectChanged = true; });
    });
    this.keptNote(projectSetting, fm.project, this.project);
    el.createEl('p', { cls: 'setting-item-description', text: "Written to the note's own area and project properties, so the binding moves with the note." });
  }

  protected async submit(): Promise<string | void> {
    if (!this.areaChanged && !this.projectChanged) return 'Choose an area or project first.';
    const apply = (fm: Record<string, unknown>, key: 'area' | 'project', chosen: string, changed: boolean): void => {
      const u = bindingUpdate(chosen, changed);
      if (u.action === 'set') fm[key] = u.value;
      else if (u.action === 'delete') delete fm[key];
    };
    await setProps(this.ctx.app, this.note, (fm) => {
      apply(fm, 'area', this.area, this.areaChanged);
      apply(fm, 'project', this.project, this.projectChanged);
    }, false);
    const to = [this.area, this.project].filter(Boolean).join(' and ');
    new Notice(to ? `Bound "${this.note.basename}" to ${to}.` : `Removed bindings from "${this.note.basename}".`);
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
