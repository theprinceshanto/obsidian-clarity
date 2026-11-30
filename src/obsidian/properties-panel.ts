// An interactive header for every note inside the Clarity folder, shown in place of Obsidian's plain
// Properties block. Pills open menus and write straight back to the note's properties; "All properties"
// brings the native block back for anything the header does not cover.

import { MarkdownView, Menu, Notice, normalizePath, setIcon, type TFile } from 'obsidian';
import { AI_HIDDEN_PROP, hiddenByList, isTruthyFlag } from '../core/access';
import { PARENT_PROP, areaNames, hasArea, toggleArea } from '../core/areas';
import { daysBetween, toDateKey } from '../core/dates';
import { parseWikiTarget, toWikiValue } from '../core/links';
import { isInFolder } from '../core/notes';
import { IDEA_FORMATS, REFERENCE_CATEGORIES } from '../core/cards';
import { PRIORITIES, priorityOf, type Priority } from '../core/projects';
import type ClarityPlugin from '../main';
import { CompleteProjectModal, PromoteProjectModal } from './modals';
import { addRecurringItem } from './planner-rows';
import { areaIndex } from './areas';
import { actionFiles, addAction, linkedActions, removeAction } from './note-actions';
import { SLOTS, linkedSlots, unlinkNote } from './note-projects';
import { SLOT_HEADING, addNoteLink } from '../core/project-links';
import { reportError } from './daily-engine';
import { addResearchEntry, toggleResearchFolds } from './research';
import { editBody, isWorkNote, propsOf, setProps, typeOf, workNotes } from './vault-io';

const PANEL = 'clarity-props';
const KICKER: Record<string, string> = { project: 'Project', area: 'Area', action: 'Action', insight: 'Insight', idea: 'Idea', reference: 'Reference', daily: 'Daily note', planner: 'Planner', note: 'Note' };
const ANCHORS = '.metadata-container';
const FALLBACK_ANCHORS = '.cm-contentContainer, .markdown-preview-section';
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function registerPropertiesPanel(plugin: ClarityPlugin): void {
  const { app } = plugin;
  const ctx = (): { app: typeof app; settings: typeof plugin.settings } => ({ app, settings: plugin.settings });

  let listCount = 0;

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
      m.addSeparator();
      m.addItem((i) => i.setTitle('Promote to area…').setIcon('compass').onClick(() => new PromoteProjectModal(ctx(), file).open()));
    }));
    pill(panel, 'Priority', cap(priority), `is-priority is-${priority}`, (e) => menuFor(e, (m) => {
      for (const v of PRIORITIES) choose(m, cap(v), priority, () => void setProps(app, file, (fm) => { fm.priority = v satisfies Priority; }), v);
    }));

    areaPill(panel, file, p, true);

    const deadline = typeof p.deadline === 'string' ? p.deadline : '';
    const dl = panel.createDiv({ cls: 'clarity-chip is-deadline is-action' });
    dl.createSpan({ cls: 'clarity-chip-label', text: 'Due' });
    const input = dl.createEl('input', { type: 'date', cls: 'clarity-date-input', attr: { 'aria-label': 'Deadline' } });
    input.value = /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : '';
    editDate(dl, input, (value) => void setProps(app, file, (fm) => { fm.deadline = value; }));
    if (input.value && status === 'active') {
      const left = daysBetween(toDateKey(new Date()), input.value);
      dl.createSpan({ cls: `clarity-chip-note${left <= 21 ? ' is-due' : ''}`, text: left < 0 ? `${-left}d late` : left === 0 ? 'today' : `${left}d` });
    }
  }

  /**
   * The Area pill: a project or note can sit in several areas. Each menu item switches one on or off; with
   * several, the pill names the first and counts the rest. Projects keep an empty `area` when they have none.
   */
  function areaPill(row: HTMLElement, file: TFile, p: Record<string, unknown>, isProject: boolean): void {
    const idx = areaIndex(app, plugin.settings.templatesFolder);
    const names = areaNames(p.area);
    const label = names.length ? `${names[0].split('/').pop()}${names.length > 1 ? ` +${names.length - 1}` : ''}` : 'None';
    const set = (value: string | string[]): void => void setProps(app, file, (fm) => {
      if (value === '' && !isProject) delete fm.area;
      else fm.area = value;
    });
    pill(row, names.length > 1 ? 'Areas' : 'Area', label, 'is-area', (e) => menuFor(e, (m) => {
      m.addItem((i) => i.setTitle('None').setChecked(!names.length).onClick(() => set('')));
      for (const a of idx.areas) {
        const on = hasArea(names, a.basename);
        const depth = (() => { let d = 0; for (let x = idx.parentOf(a.basename); x && d < 8; x = idx.parentOf(x)) d++; return d; })();
        m.addItem((i) => i.setTitle(`${'\u2003'.repeat(depth)}${a.basename}`).setChecked(on).onClick(() => set(toggleArea(p.area, a.basename, !on))));
      }
      const open = names.map((n) => idx.file(n)).filter((f): f is TFile => !!f);
      if (open.length) m.addSeparator();
      for (const f of open) m.addItem((i) => i.setTitle(`Open ${f.basename}`).setIcon('arrow-up-right').onClick(() => void app.workspace.getLeaf(false).openFile(f)));
    }), names.length > 1 ? names.join(', ') : undefined);
  }

  /** An area's header: the area it sits inside. An area cannot go inside itself or one of its own sub-areas. */
  function renderAreaParent(row: HTMLElement, file: TFile, p: Record<string, unknown>): void {
    const idx = areaIndex(app, plugin.settings.templatesFolder);
    const parent = idx.parentOf(file.basename);
    const raw = parseWikiTarget(p[PARENT_PROP]);
    pill(row, 'Inside', parent ?? (raw ? `${raw} (missing)` : 'Nothing'), 'is-area', (e) => menuFor(e, (m) => {
      m.addItem((i) => i.setTitle('Nothing (top level)').setChecked(!parent).onClick(() => void setProps(app, file, (fm) => { delete fm[PARENT_PROP]; }, false)));
      for (const a of idx.areas) {
        if (a === file) continue;
        const ok = idx.canNest(file, a);
        m.addItem((i) => i.setTitle(a.basename).setChecked(parent === a.basename).setDisabled(!ok)
          .onClick(() => { if (ok) void setProps(app, file, (fm) => { fm[PARENT_PROP] = toWikiValue(a.basename); }, false); }));
      }
      const up = parent ? idx.file(parent) : null;
      if (up) {
        m.addSeparator();
        m.addItem((i) => i.setTitle(`Open ${up.basename}`).setIcon('arrow-up-right').onClick(() => void app.workspace.getLeaf(false).openFile(up)));
      }
    }), 'The area this one sits inside. Its projects also show in that area.');
  }

  /**
   * A date field that is easy to change: a calendar button opens the picker (so does the "Due" label), a picked date
   * saves at once, and a typed date saves on Enter or when you leave the field. Saving on every keystroke would
   * redraw the header and drop focus part-way through typing.
   */
  function editDate(chip: HTMLElement, input: HTMLInputElement, save: (value: string) => void): void {
    const original = input.value;
    let typing = false;
    const commit = (): void => {
      typing = false;
      // A half-typed date reads as empty: put the old one back instead of clearing the deadline.
      if (input.validity.badInput) { input.value = original; return; }
      if (input.value !== original) save(input.value);
    };
    const open = (): void => {
      typing = false;
      try { input.showPicker(); } catch { input.focus(); }
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); typing = false; input.value = original; input.blur(); }
      else if (e.key !== 'Tab') typing = true;
    });
    input.addEventListener('change', () => { if (!typing) commit(); });
    input.addEventListener('blur', commit);
    chip.querySelector('.clarity-chip-label')?.addEventListener('click', open);
    const button = chip.createEl('button', { cls: 'clarity-date-open', attr: { 'aria-label': 'Choose a date' } });
    setIcon(button, 'calendar');
    button.addEventListener('click', open);
  }

  function renderCard(panel: HTMLElement, file: TFile, type: string, p: Record<string, unknown>): void {
    if (type === 'insight' || type === 'idea') {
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

  /** Which Clarity type a file gets a header for: its `clarity` property, or "note" for any other note (by default anywhere in the vault). */
  function kindOf(file: TFile | null): string | undefined {
    if (!file || file.extension !== 'md') return undefined;
    const s = plugin.settings;
    if (isInFolder(file.path, normalizePath(s.templatesFolder)) || isInFolder(file.path, normalizePath(s.viewsFolder))) return undefined;
    const t = typeOf(app, file);
    if (t) return t;
    return s.headerOnAllNotes || isInFolder(file.path, normalizePath(s.root)) ? 'note' : undefined;
  }

  /** Everything derived from other notes, so the header refreshes when it changes. */
  function statsOf(file: TFile, type: string): unknown {
    // Area pills list every area and its nesting, so any area or parent change redraws the header.
    const tree = areaIndex(app, plugin.settings.templatesFolder).areas.map((a) => `${a.basename}<${String(propsOf(app, a)[PARENT_PROP] ?? '')}`);
    if (type === 'project' || type === 'area') return tree;
    if (type === 'note') {
      const tpl = plugin.settings.templatesFolder;
      const projects = workNotes(app, tpl);
      const linked = projects.map((p) => `${p.path}:${linkedSlots(app, p, file).join()}`);
      const actions = linkedActions(app, plugin.settings, file).map((a) => a.path);
      return [tree, [...linked].sort(), actionFiles(app, plugin.settings).map((a) => a.path), actions];
    }
    return null;
  }

  function renderDaily(row: HTMLElement): void {
    const b = row.createEl('button', { cls: 'clarity-chip is-cta' });
    setIcon(b.createSpan({ cls: 'clarity-chip-icon' }), 'sun');
    b.createSpan({ text: 'Today view' });
    b.addEventListener('click', () => void plugin.openTodayEverywhere());
  }

  /** Menu items for a note's place in a project: ticked sections link to it, and clicking one adds or removes the link. */
  function slotItems(m: Menu, note: TFile, project: TFile): void {
    const have = linkedSlots(app, project, note);
    for (const slot of SLOTS) {
      const on = have.includes(slot);
      m.addItem((i) => i.setTitle(SLOT_HEADING[slot]).setIcon(slot === 'research' ? 'lightbulb' : 'package').setChecked(on)
        .onClick(() => {
          const change = on
            ? unlinkNote(app, project, note, [slot])
            : editBody(app, project, (md) => addNoteLink(md, slot, app.metadataCache.fileToLinktext(note, project.path, true), toDateKey(new Date())));
          change
            .then(() => new Notice(on
              ? `Removed "${note.basename}" from ${SLOT_HEADING[slot]} in ${project.basename}.`
              : `Linked "${note.basename}" in ${project.basename}, under ${SLOT_HEADING[slot]}.`))
            .catch((e) => reportError(`update the links in ${project.path}`, e));
        }));
    }
  }

  function renderBinding(row: HTMLElement, file: TFile, p: Record<string, unknown>): void {
    const tpl = plugin.settings.templatesFolder;
    const byName = (a: TFile, b: TFile): number => a.basename.localeCompare(b.basename);
    // Areas promoted from a project keep their Research & ideas and Outputs, so notes can still be linked there.
    const projects = workNotes(app, tpl).sort(byName);
    const linked = projects.filter((f) => linkedSlots(app, f, file).length);

    areaPill(row, file, p, false);

    // A note is in a project when one of its sections links to it, so adding a project means choosing a section,
    // and unticking a project takes its links out.
    const names = linked.length ? `${linked[0].basename}${linked.length > 1 ? ` +${linked.length - 1}` : ''}` : 'None';
    pill(row, linked.length > 1 ? 'Projects' : 'Project', names, 'is-area', (e) => menuFor(e, (m) => {
      const at = { x: e.clientX, y: e.clientY };
      if (!projects.length) m.addItem((i) => i.setTitle('No projects yet').setDisabled(true));
      projects.forEach((f) => m.addItem((i) => i.setTitle(f.basename).setChecked(linked.includes(f)).onClick(() => {
        if (linked.includes(f)) {
          unlinkNote(app, f, file, SLOTS)
            .then(() => new Notice(`Removed "${file.basename}" from ${f.basename}.`))
            .catch((err) => reportError(`update the links in ${f.path}`, err));
          return;
        }
        const next = new Menu();
        next.addItem((item) => item.setTitle(`Choose a section in ${f.basename}`).setDisabled(true));
        slotItems(next, file, f);
        next.showAtPosition(at);
      })));
    }), linked.length > 1 ? linked.map((f) => f.basename).join(', ') : undefined);

    // One "linked in" pill per project; with several, the pill is named after its project.
    for (const target of linked) {
      const have = linkedSlots(app, target, file);
      pill(row, linked.length > 1 ? target.basename : 'Linked in', have.map((s) => (s === 'research' ? 'Research' : 'Outputs')).join(' + '), 'is-area is-linked',
        (e) => menuFor(e, (m) => slotItems(m, file, target)), `Where ${target.basename} links to this note`);
    }

    renderActions(row, file);
  }

  /** The Action field: type a name and press Enter to link the note in that action, followed by its actions. */
  function renderActions(row: HTMLElement, file: TFile): void {
    const have = linkedActions(app, plugin.settings, file);
    const field = row.createEl('label', { cls: 'clarity-chip is-action is-action-field' });
    field.createSpan({ cls: 'clarity-chip-label', text: 'Action' });
    const listId = `clarity-actions-${++listCount}`;
    const input = field.createEl('input', { type: 'text', cls: 'clarity-action-input', attr: { placeholder: 'Add…', list: listId, enterkeyhint: 'done', 'aria-label': 'Add an action: type a name and press Enter' } });
    const list = field.createEl('datalist', { attr: { id: listId } });
    for (const a of actionFiles(app, plugin.settings)) if (!have.includes(a)) list.createEl('option', { attr: { value: a.basename } });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { input.value = ''; input.blur(); return; }
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      input.value = '';
      addAction(app, plugin.settings, name, file)
        .then((a) => new Notice(`Linked "${file.basename}" in the action ${a.basename}.`))
        .catch((err) => reportError(`add the action ${name}`, err));
    });

    for (const a of have) {
      pill(row, '', a.basename, 'is-area is-linked-action', (e) => menuFor(e, (m) => {
        m.addItem((i) => i.setTitle(`Open ${a.basename}`).setIcon('arrow-up-right').onClick(() => void app.workspace.getLeaf(false).openFile(a)));
        m.addItem((i) => i.setTitle('Remove from this note').setIcon('x').onClick(() => {
          removeAction(app, a, file).catch((err) => reportError(`update the links in ${a.path}`, err));
        }));
      }));
    }
  }

  /** Shows whether Claude and Codex can see the note; a click hides or shows it through its own property. */
  function renderAiSwitch(actions: HTMLElement, before: HTMLElement, file: TFile, p: Record<string, unknown>): void {
    const listed = hiddenByList(file.path, plugin.settings.aiHidden);
    const hidden = listed || isTruthyFlag(p[AI_HIDDEN_PROP]);
    const b = createEl('button', {
      cls: `clarity-props-toggle clarity-ai-switch${hidden ? ' is-hidden' : ''}`,
      attr: { title: listed ? 'Hidden by the "Hidden from AI" list in Clarity settings' : hidden ? 'Claude and Codex cannot see this note. Click to show it.' : 'Claude and Codex can see this note. Click to hide it.' },
    });
    setIcon(b.createSpan({ cls: 'clarity-ai-icon' }), hidden ? 'eye-off' : 'bot');
    b.createSpan({ text: hidden ? 'Hidden from AI' : 'Visible to AI' });
    if (listed) b.disabled = true;
    else b.addEventListener('click', () => void setProps(app, file, (fm) => {
      if (hidden) delete fm[AI_HIDDEN_PROP];
      else fm[AI_HIDDEN_PROP] = true;
    }, false));
    actions.insertBefore(b, before);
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
    renderAiSwitch(actions, all, file, p);
    const row = panel.createDiv({ cls: 'clarity-props-row' });
    if (type === 'project' || (type === 'area' && isWorkNote(app, file))) {
      // A promoted area keeps a project's working tools; only the project pills give way to its Inside pill.
      if (type === 'project') renderProject(row, file, p);
      else renderAreaParent(row, file, p);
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
      const add = row.createEl('button', { cls: 'clarity-chip is-cta', attr: { title: 'Add a reminder or recurring task to the Planner' } });
      setIcon(add.createSpan({ cls: 'clarity-chip-icon' }), 'plus');
      add.createSpan({ text: 'Add item' });
      add.addEventListener('click', () => addRecurringItem(view));
    } else if (type === 'area') {
      renderAreaParent(row, file, p);
      // Areas show their projects and resources in the note itself, so the header has no pills.
    } else if (type === 'note') renderBinding(row, file, p);
    else renderCard(row, file, type, p);
    // Action buttons (Today view, Research entry) sit beside "All properties"; the row keeps the note's state.
    row.querySelectorAll('.is-cta').forEach((el) => actions.prepend(el));
    if (!row.childElementCount) row.remove();
  }

  const sigOf = (file: TFile, type: string, root: HTMLElement): string =>
    `${file.path}|${type}|${root.hasClass('clarity-show-native')}|${plugin.settings.aiHidden.join(',')}|${JSON.stringify(propsOf(app, file))}|${JSON.stringify(statsOf(file, type))}`;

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
