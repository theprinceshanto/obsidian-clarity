// The Planner's "Reminder & Recurring Tasks" list as editable rows. In Live Preview each line shows a cadence menu
// (daily, weekly, monthly or one time), a weekday, day-of-month or date picker, a time field and a remove button. Click the text, or move the cursor onto
// the line, to edit the raw `- [daily 08:30] text` line. The note stays plain Markdown the whole time.

import { Decoration, ViewPlugin, WidgetType, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';
import type { Range } from '@codemirror/state';
import { MarkdownView, Menu, editorInfoField } from 'obsidian';
import { isDateKey, toDateKey } from '../core/dates';
import { formatPlannerLine, parsePlannerLine, recurringHeading, validTime, withCadence, withTime } from '../core/recurrence';
import { findSection } from '../core/sections';
import type { Cadence, RecurringItem } from '../core/types';
import type ClarityPlugin from '../main';
import { typeOf } from './vault-io';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CADENCES: { value: Cadence; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'once', label: 'One time' },
];
const MARKER = /^\s*[-*+]\s+/;

/** Replaces the whole line with the changed item. */
function rewrite(view: EditorView, el: HTMLElement, change: (item: RecurringItem) => RecurringItem): void {
  const line = view.state.doc.lineAt(view.posAtDOM(el));
  const item = parsePlannerLine(line.text);
  if (!item) return;
  view.dispatch({ changes: { from: line.from, to: line.to, insert: formatPlannerLine(change(item)) } });
}

/**
 * Saves a field when you press Enter or leave it, never mid-edit: a time or number field changes value after each
 * segment, and rewriting the line then would rebuild the row and drop focus before you could finish typing.
 * `pending` returns the save to run, or null when there is nothing valid to save; Escape puts the old value back.
 */
function commitOnLeave(input: HTMLInputElement, pending: () => (() => void) | null, restore: () => void): void {
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    const save = pending();
    if (save) save();
    else restore();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // keep the editor's and Obsidian's hotkeys out of the field
    if (e.key === 'Enter') { e.preventDefault(); finish(); input.blur(); }
    else if (e.key === 'Escape') { e.preventDefault(); done = true; restore(); input.blur(); }
  });
  input.addEventListener('mousedown', (e) => e.stopPropagation());
  input.addEventListener('blur', finish);
}

class RecurringRow extends WidgetType {
  constructor(private readonly item: RecurringItem, private readonly raw: string) { super(); }

  eq(other: RecurringRow): boolean { return other.raw === this.raw; }

  toDOM(view: EditorView): HTMLElement {
    const { item } = this;
    const row = document.createElement('span');
    row.className = 'clarity-rec-row';

    const chip = (label: string, cls: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `clarity-rec-chip ${cls}`;
      b.textContent = label;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      return b;
    };

    // Cadence: daily, weekly or monthly
    const cadence = chip(CADENCES.find((c) => c.value === item.cadence)?.label ?? 'Daily', 'is-cadence');
    cadence.addEventListener('click', (e) => {
      const m = new Menu();
      for (const c of CADENCES) m.addItem((i) => i.setTitle(c.label).setChecked(c.value === item.cadence).onClick(() => rewrite(view, row, (it) => withCadence(it, c.value, toDateKey(new Date())))));
      m.showAtMouseEvent(e);
    });
    row.append(cadence);

    // Date for one-time items
    if (item.cadence === 'once') {
      const wrap = document.createElement('span');
      const past = !!item.date && item.date < toDateKey(new Date());
      wrap.className = `clarity-rec-chip is-day is-field${past ? ' is-past' : ''}`;
      wrap.title = past ? 'This date has passed' : '';
      const d = document.createElement('input');
      d.type = 'date';
      d.value = item.date ?? '';
      d.className = 'clarity-rec-date';
      d.setAttribute('aria-label', 'Date');
      commitOnLeave(d, () => (isDateKey(d.value) && d.value !== item.date ? () => rewrite(view, row, (it) => ({ ...it, date: d.value })) : null), () => { d.value = item.date ?? ''; });
      wrap.append(d);
      row.append(wrap);
    }

    // Weekday for weekly items
    if (item.cadence === 'weekly') {
      const day = chip(WEEKDAYS[item.weekday ?? 1], 'is-day');
      day.addEventListener('click', (e) => {
        const m = new Menu();
        WEEKDAYS.forEach((d, n) => m.addItem((i) => i.setTitle(d).setChecked(n === item.weekday).onClick(() => rewrite(view, row, (it) => ({ ...it, weekday: n })))));
        m.showAtMouseEvent(e);
      });
      row.append(day);
    }

    // Day of the month for monthly items
    if (item.cadence === 'monthly') {
      const wrap = document.createElement('span');
      wrap.className = 'clarity-rec-chip is-day is-field';
      wrap.append('Day ');
      const num = document.createElement('input');
      num.type = 'number';
      num.min = '1';
      num.max = '31';
      num.value = String(item.dayOfMonth ?? 1);
      num.className = 'clarity-rec-num';
      num.setAttribute('aria-label', 'Day of the month');
      commitOnLeave(num, () => {
        const n = Math.round(Number(num.value));
        return n >= 1 && n <= 31 && n !== (item.dayOfMonth ?? 1) ? () => rewrite(view, row, (it) => ({ ...it, dayOfMonth: n })) : null;
      }, () => { num.value = String(item.dayOfMonth ?? 1); });
      wrap.append(num);
      row.append(wrap);
    }

    // Time: a field when set, "Add time" when not
    if (item.time) {
      const wrap = document.createElement('span');
      wrap.className = 'clarity-rec-chip is-time is-field';
      const t = document.createElement('input');
      t.type = 'time';
      t.value = item.time;
      t.className = 'clarity-rec-time';
      t.setAttribute('aria-label', 'Reminder time');
      commitOnLeave(t, () => (validTime(t.value) && t.value !== item.time ? () => rewrite(view, row, (it) => withTime(it, t.value)) : null), () => { t.value = item.time ?? ''; });
      wrap.append(t);
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'clarity-rec-x';
      clear.textContent = '×';
      clear.setAttribute('aria-label', 'Remove time');
      clear.addEventListener('mousedown', (e) => e.preventDefault());
      clear.addEventListener('click', () => rewrite(view, row, (it) => withTime(it, '')));
      wrap.append(clear);
      row.append(wrap);
    } else {
      const add = chip('+ time', 'is-add');
      add.addEventListener('click', () => rewrite(view, row, (it) => withTime(it, '09:00')));
      row.append(add);
    }

    // The text: click to edit the raw line
    const text = document.createElement('span');
    text.className = 'clarity-rec-text';
    text.textContent = item.text;
    text.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(row));
      view.dispatch({ selection: { anchor: line.to }, scrollIntoView: true });
      view.focus();
    });
    row.append(text);

    // Remove the item
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'clarity-rec-del';
    del.textContent = '×';
    del.setAttribute('aria-label', 'Remove this item');
    del.addEventListener('mousedown', (e) => e.preventDefault());
    del.addEventListener('click', () => {
      const line = view.state.doc.lineAt(view.posAtDOM(row));
      const to = Math.min(view.state.doc.length, line.to + 1);
      view.dispatch({ changes: { from: line.from, to } });
    });
    row.append(del);
    return row;
  }

  ignoreEvent(): boolean { return true; }
}

/** Line numbers (1-based) of the list lines inside the planner's reminders and recurring tasks section. */
function recurringLines(view: EditorView): number[] {
  const { doc } = view.state;
  const out: number[] = [];
  let inside = false;
  for (let n = 1; n <= doc.lines; n++) {
    const t = doc.line(n).text;
    if (/^##\s+(Reminder\s*&\s*Recurring\s*Tasks|Recurring)\s*$/i.test(t)) { inside = true; continue; }
    if (/^#{1,2}\s/.test(t)) inside = false;
    if (inside) out.push(n);
  }
  return out;
}

export function registerPlannerRows(plugin: ClarityPlugin): void {
  const { app } = plugin;
  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = this.build(view); }
    update(u: ViewUpdate): void {
      if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = this.build(u.view);
    }
    build(view: EditorView): DecorationSet {
      const path = view.state.field(editorInfoField, false)?.file?.path;
      const file = path ? app.vault.getFileByPath(path) : null;
      if (!file || typeOf(app, file) !== 'planner') return Decoration.none;
      const out: Range<Decoration>[] = [];
      const sel = view.state.selection.ranges;
      for (const n of recurringLines(view)) {
        const line = view.state.doc.line(n);
        const marker = MARKER.exec(line.text);
        const item = marker ? parsePlannerLine(line.text) : null;
        if (!marker || !item) continue;
        if (sel.some((r) => r.from <= line.to && r.to >= line.from)) continue; // cursor on the line: show the raw text
        out.push(Decoration.replace({ widget: new RecurringRow(item, line.text) }).range(line.from + marker[0].length, line.to));
      }
      return Decoration.set(out, true);
    }
  }, { decorations: (v) => v.decorations }));
}

/** Adds "- [daily] New item" at the end of the reminders and recurring tasks section and selects its text, ready to type over. */
export function addRecurringItem(view: MarkdownView): void {
  const editor = view.editor;
  const md = editor.getValue();
  const heading = recurringHeading(md);
  const s = findSection(md, heading);
  const text = 'New item';
  const line = '- [daily] ' + text;
  let row: number;
  if (!s) {
    const last = editor.lineCount() - 1;
    editor.replaceRange(`\n\n## ${heading}\n${line}\n`, { line: last, ch: editor.getLine(last).length });
    row = editor.lineCount() - 2;
  } else {
    const lines = md.split('\n');
    let at = s.start;
    for (let i = s.end - 1; i >= s.start; i--) {
      if (lines[i].trim() !== '') { at = i + 1; break; }
    }
    editor.replaceRange(`${line}\n`, { line: at, ch: 0 });
    row = at;
  }
  const from = { line: row, ch: line.length - text.length };
  const to = { line: row, ch: line.length };
  editor.setSelection(from, to);
  editor.scrollIntoView({ from, to }, true);
  editor.focus();
}
