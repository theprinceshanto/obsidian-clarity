// Gives dated research headings (### 2026-11-14) a compact, Roam-like look: a small date label with a
// relative badge ("Today", "3 days ago"). Live Preview uses a CodeMirror decoration, Reading view a post-processor.

import { foldEffect, foldable, foldedRanges, unfoldEffect } from '@codemirror/language';
import type { EditorState, Range } from '@codemirror/state';
import { Decoration, ViewPlugin, WidgetType, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';
import { editorInfoField, type App } from 'obsidian';
import { toDateKey } from '../core/dates';
import { relativeDay } from '../core/research';
import type ClarityPlugin from '../main';
import { typeOf } from './vault-io';

const DATED_LINE = /^###\s+(\d{4}-\d{2}-\d{2})\b/;
const DATED_TEXT = /^(\d{4}-\d{2}-\d{2})\b/;

/** A round toggle at the start of an entry heading; folds or unfolds that entry. */
class Toggle extends WidgetType {
  constructor(private readonly folded: boolean) { super(); }
  eq(other: Toggle): boolean { return other.folded === this.folded; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span');
    el.className = `clarity-entry-toggle${this.folded ? ' is-folded' : ''}`;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', this.folded ? 'Expand entry' : 'Collapse entry');
    el.setAttribute('aria-expanded', String(!this.folded));
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleEntry(view, view.posAtDOM(el));
    });
    return el;
  }
  ignoreEvent(): boolean { return false; }
}

/** Folds or unfolds the entry whose heading line contains `pos`. */
function toggleEntry(view: EditorView, pos: number): void {
  const line = view.state.doc.lineAt(pos);
  const open = foldedAt(view.state, line.to);
  if (open) view.dispatch({ effects: unfoldEffect.of(open) });
  else {
    const range = foldable(view.state, line.from, line.to);
    if (range) view.dispatch({ effects: foldEffect.of(range) });
  }
}

function foldedAt(state: EditorState, pos: number): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  foldedRanges(state).between(pos, pos, (from, to) => { found = { from, to }; });
  return found;
}

class Badge extends WidgetType {
  constructor(private readonly label: string) { super(); }
  eq(other: Badge): boolean { return other.label === this.label; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span');
    el.className = 'clarity-entry-badge';
    el.textContent = this.label;
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleEntry(view, view.posAtDOM(el));
    });
    return el;
  }
  ignoreEvent(): boolean { return false; }
}

const isProject = (app: App, path: string | undefined): boolean => {
  const f = path ? app.vault.getFileByPath(path) : null;
  return !!f && typeOf(app, f) === 'project';
};

export function registerResearchStyle(plugin: ClarityPlugin): void {
  const { app } = plugin;

  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = this.build(view); }
    update(u: ViewUpdate): void {
      if (u.docChanged || u.viewportChanged || foldedRanges(u.state) !== foldedRanges(u.startState)) this.decorations = this.build(u.view);
    }
    build(view: EditorView): DecorationSet {
      const out: Range<Decoration>[] = [];
      if (!isProject(app, view.state.field(editorInfoField, false)?.file?.path)) return Decoration.none;
      const today = toDateKey(new Date());
      let last = -1;
      for (const { from, to } of view.visibleRanges) {
        let pos = from;
        while (pos <= to) {
          const line = view.state.doc.lineAt(pos);
          pos = line.to + 1;
          if (line.from <= last) continue;
          last = line.from;
          const m = DATED_LINE.exec(line.text);
          if (!m) continue;
          out.push(Decoration.line({ class: `clarity-entry-head${m[1] === today ? ' is-today' : ''}` }).range(line.from));
          out.push(Decoration.widget({ widget: new Toggle(!!foldedAt(view.state, line.to)), side: -1 }).range(line.from));
          out.push(Decoration.widget({ widget: new Badge(relativeDay(m[1], today)), side: 1 }).range(line.to));
        }
      }
      return Decoration.set(out, true);
    }
  }, {
    decorations: (v) => v.decorations,
    eventHandlers: {
      // Clicking an entry's date or badge folds it too; blank space on the line still places the cursor.
      mousedown(e: MouseEvent, view: EditorView): boolean {
        const t = e.target;
        if (!(t instanceof HTMLElement) || e.button !== 0 || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
        if (!t.closest('.cm-header') || t.closest('.cm-foldPlaceholder')) return false;
        const lineEl = t.closest('.cm-line.clarity-entry-head');
        if (!lineEl) return false;
        e.preventDefault();
        toggleEntry(view, view.posAtDOM(lineEl));
        return true;
      },
    },
  }));

  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (!isProject(app, ctx.sourcePath)) return;
    const today = toDateKey(new Date());
    el.querySelectorAll<HTMLElement>('h3').forEach((h) => {
      const m = DATED_TEXT.exec((h.textContent ?? '').trim());
      if (!m || h.querySelector('.clarity-entry-badge')) return;
      h.addClass('clarity-entry-head');
      h.toggleClass('is-today', m[1] === today);
      h.createSpan({ cls: 'clarity-entry-badge', text: relativeDay(m[1], today) });
    });
  });
}
