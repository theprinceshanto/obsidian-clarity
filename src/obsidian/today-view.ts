// The Clarity Today view: today's reminders, tasks and habits, the week ahead, active projects and raw cards.

import { ItemView, Menu, Platform, TFile, debounce, setIcon, type WorkspaceLeaf } from 'obsidian';
import type { ClaritySettings } from '../core/config';
import { parseDaily } from '../core/daily';
import { daysBetween, fromDateKey, shiftDateKey, toDateKey } from '../core/dates';
import { nextAction, nextActionItem, priorityOf, priorityRank } from '../core/projects';
import { minutesOf, nextReminderIndex } from '../core/reminders';
import { upcomingAgenda } from '../core/recurrence';
import { toggleCheckByText } from '../core/sections';
import { habitStreak, weekRings } from '../core/streaks';
import type { CheckItem, DailyState } from '../core/types';
import { dailyPath, ensureDaily, readPlanner, reportError } from './daily-engine';
import { editBody, filesOfType, propsOf, typeOf, workNotes } from './vault-io';

export const VIEW_TYPE_TODAY = 'clarity-today';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DUE_SOON_DAYS = 21;
/** Raw cards listed in the Knowledge section before "and N more". */
const RAW_SHOWN = 5;
/** Days of daily notes read for streaks; longer streaks show as "60+". */
const STREAK_WINDOW = 60;

export interface TodayHost {
  settings: ClaritySettings;
  openAddTask(): void;
  openNew(kind: NewKind): void;
}

export type NewKind = 'project' | 'area' | 'insight' | 'idea' | 'reference';

export class TodayView extends ItemView {
  private dateKey = toDateKey(new Date());
  private generation = 0;
  private readonly requestRefresh = debounce(() => void this.refresh(), 300, true);

  constructor(leaf: WorkspaceLeaf, private readonly host: TodayHost) {
    super(leaf);
  }

  getViewType(): string { return VIEW_TYPE_TODAY; }
  getDisplayText(): string { return 'Clarity today'; }
  getIcon(): string { return 'sun'; }

  async onOpen(): Promise<void> {
    this.contentEl.addClass('clarity-root', 'clarity-today');
    const vault = this.app.vault;
    this.registerEvent(vault.on('modify', () => this.requestRefresh()));
    this.registerEvent(vault.on('create', () => this.requestRefresh()));
    this.registerEvent(vault.on('delete', () => this.requestRefresh()));
    this.registerEvent(vault.on('rename', () => this.requestRefresh()));
    this.registerEvent(this.app.metadataCache.on('resolved', () => this.requestRefresh()));
    this.registerInterval(window.setInterval(() => {
      if (toDateKey(new Date()) !== this.dateKey) void this.refresh();
    }, 60_000));
    await this.refresh();
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
  }

  private async readDay(dateKey: string): Promise<{ file: TFile | null; state: DailyState }> {
    const f = this.app.vault.getAbstractFileByPath(dailyPath(this.host.settings, dateKey));
    if (!(f instanceof TFile)) return { file: null, state: { date: dateKey, reminders: [], tasks: [], habits: [] } };
    return { file: f, state: parseDaily(await this.app.vault.cachedRead(f), dateKey) };
  }

  async refresh(): Promise<void> {
    try {
      await this.render();
    } catch (e) {
      reportError('draw the Today view', e);
    }
  }

  private async render(): Promise<void> {
    const s = this.host.settings;
    this.dateKey = toDateKey(new Date());
    const today = this.dateKey;
    const planner = await readPlanner(this.app, s);
    const { file, state } = await this.readDay(today);

    const gen = ++this.generation;
    const history = new Map<string, Set<string>>();
    for (let i = 1; i < STREAK_WINDOW; i++) {
      const k = shiftDateKey(today, -i);
      const day = await this.readDay(k);
      history.set(k, new Set(day.state.habits.filter((h) => h.done).map((h) => h.text)));
    }
    history.set(today, new Set(state.habits.filter((h) => h.done).map((h) => h.text)));
    const doneOn = (k: string, name: string): boolean => history.get(k)?.has(name) ?? false;
    const habitNames = state.habits.length ? state.habits.map((h) => h.text) : planner.habits;

    // Draw off-screen and swap in at the end, so overlapping refreshes never interleave on screen.
    const root = createDiv();
    const d = fromDateKey(today);

    // Date and week of habit rings
    const head = root.createDiv({ cls: 'clarity-date' });
    head.createEl('small', { text: 'Today' });
    const add = head.createEl('button', { cls: 'clarity-new', attr: { 'aria-label': 'Create new' } });
    setIcon(add.createSpan({ cls: 'clarity-new-icon' }), 'plus');
    add.createSpan({ text: 'New' });
    add.addEventListener('click', (e) => {
      const m = new Menu();
      const item = (title: string, icon: string, kind: NewKind): void => {
        m.addItem((i) => i.setTitle(title).setIcon(icon).onClick(() => this.host.openNew(kind)));
      };
      item('Project', 'folder-kanban', 'project');
      item('Area', 'compass', 'area');
      m.addSeparator();
      item('Insight', 'lightbulb', 'insight');
      item('Idea', 'sparkles', 'idea');
      item('Reference', 'bookmark', 'reference');
      m.showAtMouseEvent(e);
    });
    const h = head.createEl('h2');
    h.createSpan({ text: WEEKDAYS[d.getDay()] });
    h.createEl('em', { text: `${d.getDate()} ${MONTHS[d.getMonth()]}` });
    const week = head.createDiv({ cls: 'clarity-week', attr: { 'aria-label': 'Habits this week' } });
    for (const ring of weekRings(today, habitNames, doneOn)) {
      const rd = fromDateKey(ring.date);
      const cell = week.createDiv({ cls: `clarity-wd${ring.date === today ? ' is-today' : ''}` });
      cell.setAttr('title', `${WEEKDAYS[rd.getDay()]}: ${Math.round(ring.ratio * habitNames.length)} of ${habitNames.length} habits`);
      cell.createSpan({ text: WEEKDAYS[rd.getDay()][0] });
      this.renderRing(cell.createSpan({ cls: 'clarity-ring' }), ring.future ? 0 : ring.ratio, rd.getDate());
    }

    if (!file) {
      const empty = root.createDiv({ cls: 'clarity-start' });
      empty.createEl('p', { text: 'No note for today yet. Creating it adds your planner items.' });
      this.button(empty, 'Create today\'s note', true, async () => {
        const f = await ensureDaily(this.app, s, today);
        await this.app.workspace.getLeaf(false).openFile(f);
      });
    } else {
      this.renderReminders(root, state);
      // Areas promoted from a project are no longer in Active projects; their next action joins the day's tasks.
      const areaTasks: { area: TFile; item: CheckItem }[] = [];
      for (const area of workNotes(this.app, s.templatesFolder).filter((f) => typeOf(this.app, f) === 'area').sort((a, b) => a.basename.localeCompare(b.basename))) {
        const item = nextActionItem(await this.app.vault.cachedRead(area));
        if (item) areaTasks.push({ area, item });
      }
      const left = state.tasks.filter((t) => !t.done).length + areaTasks.length;
      this.renderChecks(root, 'Tasks', state.tasks, file, `${left} left`, areaTasks);
      const actions = root.lastElementChild as HTMLElement;
      const row = actions.createDiv({ cls: 'clarity-actions' });
      this.button(row, 'Add task', false, () => this.host.openAddTask());
      this.button(row, 'Open daily note', false, () => this.app.workspace.getLeaf(false).openFile(file));
      this.renderHabits(root, state.habits, file, today, doneOn);
    }

    // Next 7 days
    const agenda = upcomingAgenda(planner.recurring, today, 7);
    const ag = agenda.length ? this.section(root, 'Next 7 days') : createDiv();
    for (const day of agenda) {
      const dd = fromDateKey(day.date);
      const rowEl = ag.createDiv({ cls: 'clarity-agenda-day' });
      rowEl.createEl('b', { text: `${WEEKDAYS[dd.getDay()].slice(0, 3)} ${dd.getDate()}` });
      const ul = rowEl.createEl('ul');
      for (const it of day.items) {
        const li = ul.createEl('li');
        if (it.time) li.createSpan({ cls: 'clarity-time', text: it.time });
        li.appendText(it.text);
      }
    }

    // Active projects
    const pj = this.section(root, 'Active projects');
    pj.addClass('is-secondary');
    const projects = filesOfType(this.app, 'project', this.host.settings.templatesFolder).filter((f) => propsOf(this.app, f).status !== 'completed');
    const withDeadline = projects.map((f) => ({ f, deadline: String(propsOf(this.app, f).deadline ?? ''), priority: priorityOf(propsOf(this.app, f).priority) }));
    withDeadline.sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || (a.deadline || '9999').localeCompare(b.deadline || '9999'));
    if (!withDeadline.length) pj.createEl('p', { cls: 'clarity-hint', text: 'No active projects.' });
    for (const { f, deadline, priority } of withDeadline) {
      const next = nextAction(await this.app.vault.cachedRead(f));
      const rowEl = pj.createDiv({ cls: 'clarity-row clarity-project' });
      rowEl.createSpan({ cls: `clarity-prio is-${priority}`, attr: { title: `${priority} priority`, 'aria-label': `${priority} priority` } });
      const main = rowEl.createDiv({ cls: 'clarity-main' });
      const link = main.createEl('a', { cls: 'clarity-link', text: f.basename, href: '#', attr: { title: next ? f.basename : `${f.basename}: no next action yet` } });
      link.addEventListener('click', (e) => { e.preventDefault(); void this.app.workspace.getLeaf(false).openFile(f); });
      if (next) main.createSpan({ cls: 'clarity-sub', text: next, attr: { title: `Next: ${next}` } });
      if (/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
        const left = daysBetween(today, deadline);
        rowEl.createSpan({
          cls: `clarity-pill${left <= DUE_SOON_DAYS ? ' is-due' : ''}`,
          text: left < 0 ? `${-left}d late` : `${left}d`,
        });
      }
    }

    // Knowledge: the raw insights and ideas, oldest first, so the unconnected ones stay in view.
    const raw = [...filesOfType(this.app, 'insight', this.host.settings.templatesFolder), ...filesOfType(this.app, 'idea', this.host.settings.templatesFolder)]
      .filter((f) => propsOf(this.app, f).status !== 'linked')
      .sort((a, b) => String(propsOf(this.app, a).created ?? '').localeCompare(String(propsOf(this.app, b).created ?? '')) || a.basename.localeCompare(b.basename));
    if (raw.length) {
      const kn = this.section(root, 'Knowledge', `${raw.length} to connect`);
      kn.addClass('is-secondary');
      for (const f of raw.slice(0, RAW_SHOWN)) {
        const type = typeOf(this.app, f) ?? 'insight';
        const row = kn.createDiv({ cls: `clarity-raw-row is-${type}` });
        row.createSpan({ cls: 'clarity-raw-kind', text: type === 'idea' ? 'Idea' : 'Insight' });
        const link = row.createEl('a', { cls: 'clarity-raw-title', text: f.basename, href: '#' });
        link.addEventListener('click', (e) => { e.preventDefault(); void this.app.workspace.getLeaf(e.ctrlKey || e.metaKey ? 'tab' : false).openFile(f); });
      }
      if (raw.length > RAW_SHOWN) kn.createEl('p', { cls: 'clarity-hint', text: `and ${raw.length - RAW_SHOWN} more` });
    }

    if (gen !== this.generation) return;
    this.contentEl.empty();
    while (root.firstChild) this.contentEl.appendChild(root.firstChild);
  }

  /** A day's habit ring, drawn as vector circles so it has the same thickness all round at any screen scaling. */
  private renderRing(el: HTMLElement, ratio: number, day: number): void {
    const svg = el.createSvg('svg', { attr: { viewBox: '0 0 30 30', 'aria-hidden': 'true' } });
    const circle = { cx: 15, cy: 15, r: 14 };
    svg.createSvg('circle', { cls: 'clarity-ring-track', attr: circle });
    if (ratio > 0) {
      // pathLength 100 makes the dash a percentage; a full ring takes no dash so it has no seam.
      const dash: Record<string, string | number> = ratio < 1 ? { pathLength: 100, 'stroke-dasharray': `${ratio * 100} 100`, transform: 'rotate(-90 15 15)' } : {};
      svg.createSvg('circle', { cls: 'clarity-ring-fill', attr: { ...circle, ...dash } });
    }
    el.createSpan({ cls: 'clarity-ring-day', text: String(day) });
  }

  private section(root: HTMLElement, title: string, count?: string): HTMLElement {
    const sec = root.createDiv({ cls: 'clarity-sec' });
    const h = sec.createEl('h3', { text: title });
    if (count) h.createSpan({ cls: 'clarity-count', text: count });
    return sec;
  }

  private button(parent: HTMLElement, text: string, cta: boolean, onClick: () => unknown): void {
    const b = parent.createEl('button', { text, cls: cta ? 'mod-cta' : '' });
    b.addEventListener('click', () => {
      Promise.resolve(onClick()).catch((e) => reportError(text.toLowerCase(), e));
    });
  }

  private renderReminders(root: HTMLElement, state: DailyState): void {
    const rem = [...state.reminders].sort((a, b) => a.time.localeCompare(b.time));
    if (!rem.length) return;
    const sec = this.section(root, 'Reminders');
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const next = nextReminderIndex(rem, nowMin);
    rem.forEach((r, i) => {
      const past = minutesOf(r.time) < nowMin;
      const row = sec.createDiv({ cls: `clarity-row${i === next ? ' is-next' : ''}${past ? ' is-past' : ''}` });
      row.createSpan({ cls: 'clarity-time', text: r.time });
      const main = row.createDiv({ cls: 'clarity-main', text: r.text });
      if (i === next) main.createSpan({ cls: 'clarity-sub', text: 'Next reminder' });
    });
  }

  private checkbox(row: HTMLElement, item: CheckItem, file: TFile): void {
    const box = row.createEl('input', { type: 'checkbox', cls: 'task-list-item-checkbox clarity-check' });
    box.checked = item.done;
    box.setAttr('aria-label', item.text);
    box.addEventListener('change', () => {
      editBody(this.app, file, (md) => toggleCheckByText(md, item.line, item.text)).catch((e) => reportError(`update ${file.path}`, e));
    });
  }

  private renderChecks(root: HTMLElement, title: string, items: CheckItem[], file: TFile, count: string, areaTasks: { area: TFile; item: CheckItem }[] = []): void {
    const sec = this.section(root, title, count);
    if (!items.length && !areaTasks.length) sec.createEl('p', { cls: 'clarity-hint', text: 'No tasks today.' });
    for (const t of items) {
      const row = sec.createDiv({ cls: 'clarity-row' });
      this.checkbox(row, t, file);
      row.createSpan({ cls: `clarity-main${t.done ? ' is-done' : ''}`, text: t.text });
    }
    // Ticking one ticks it in the area's Next actions; the following action then takes its place.
    for (const { area, item } of areaTasks) {
      const row = sec.createDiv({ cls: 'clarity-row clarity-area-task' });
      this.checkbox(row, item, area);
      const main = row.createDiv({ cls: 'clarity-main', text: item.text });
      const link = main.createEl('a', { cls: 'clarity-sub clarity-link', text: area.basename, href: '#', attr: { title: `Next action in ${area.basename}` } });
      link.addEventListener('click', (e) => { e.preventDefault(); void this.app.workspace.getLeaf(false).openFile(area); });
    }
  }

  private renderHabits(root: HTMLElement, habits: CheckItem[], file: TFile, today: string, doneOn: (k: string, n: string) => boolean): void {
    const sec = this.section(root, 'Habits');
    if (!habits.length) sec.createEl('p', { cls: 'clarity-hint', text: 'No habits in today\'s note. Add them to the planner.' });
    for (const h of habits) {
      const row = sec.createDiv({ cls: 'clarity-row' });
      this.checkbox(row, h, file);
      const main = row.createDiv({ cls: 'clarity-main', text: h.text });
      const dots = main.createDiv({ cls: 'clarity-dots', attr: { 'aria-hidden': 'true' } });
      for (let j = 6; j >= 0; j--) dots.createEl('i', { cls: doneOn(shiftDateKey(today, -j), h.text) ? 'is-on' : '' });
      const n = habitStreak(h.text, today, doneOn, STREAK_WINDOW);
      if (n) row.createSpan({ cls: 'clarity-streak', text: n >= STREAK_WINDOW ? `${STREAK_WINDOW}+d` : `${n}d`, attr: { title: `${n}-day streak` } });
    }
  }
}

/** Shows the Today view: right sidebar on desktop and tablet, a full tab on phones. */
export async function activateTodayView(view: { app: import('obsidian').App }): Promise<void> {
  const { workspace } = view.app;
  const existing = workspace.getLeavesOfType(VIEW_TYPE_TODAY)[0];
  if (existing) {
    await workspace.revealLeaf(existing);
    return;
  }
  const leaf = Platform.isPhone ? workspace.getLeaf(true) : workspace.getRightLeaf(false);
  if (!leaf) return;
  await leaf.setViewState({ type: VIEW_TYPE_TODAY, active: true });
  await workspace.revealLeaf(leaf);
}
