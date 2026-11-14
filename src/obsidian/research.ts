// Dated research entries in project notes: add today's entry, and fold or unfold the past ones.

import { MarkdownView, Notice, type App } from 'obsidian';
import { toDateKey } from '../core/dates';
import { pastEntries, planResearchEntry } from '../core/research';
import type ClarityPlugin from '../main';
import { typeOf } from './vault-io';

interface FoldInfo { folds: { from: number; to: number }[]; lines: number }
interface FoldableMode { getFoldInfo?: () => FoldInfo | null; applyFoldInfo?: (info: FoldInfo) => void }
interface FoldableView { onMarkdownFold?: () => void }

/** Adds a "### YYYY-MM-DD" entry to Research & ideas (or jumps to today's) and puts the cursor on its first bullet. */
export function addResearchEntry(view: MarkdownView): void {
  const editor = view.editor;
  const plan = planResearchEntry(editor.getValue(), toDateKey(new Date()));
  if (!plan.existing) {
    const last = editor.lineCount();
    if (plan.at >= last) editor.replaceRange(`\n${plan.lines.join('\n')}`, { line: last - 1, ch: editor.getLine(last - 1).length });
    else editor.replaceRange(`${plan.lines.join('\n')}\n`, { line: plan.at, ch: 0 });
  }
  const line = Math.min(plan.cursorLine, editor.lineCount() - 1);
  editor.setCursor({ line, ch: editor.getLine(line).length });
  editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
  editor.focus();
}

/** Folds every dated entry older than today, or unfolds them when they are all folded already. */
export function toggleResearchFolds(view: MarkdownView): void {
  const mode = view.currentMode as unknown as FoldableMode;
  if (!mode.getFoldInfo || !mode.applyFoldInfo) {
    new Notice('Switch to editing view to fold entries.');
    return;
  }
  const past = pastEntries(view.editor.getValue(), toDateKey(new Date()));
  if (!past.length) {
    new Notice('No past research entries yet.');
    return;
  }
  const info = mode.getFoldInfo() ?? { folds: [], lines: view.editor.lineCount() };
  const folded = new Set(info.folds.map((f) => f.from));
  const allFolded = past.every((e) => folded.has(e.headingLine));
  const pastLines = new Set(past.map((e) => e.headingLine));
  const folds = allFolded
    ? info.folds.filter((f) => !pastLines.has(f.from))
    : [...info.folds, ...past.filter((e) => !folded.has(e.headingLine)).map((e) => ({ from: e.headingLine, to: e.endLine }))];
  mode.applyFoldInfo({ folds, lines: info.lines });
  (view as unknown as FoldableView).onMarkdownFold?.();
}

export function registerResearchCommands(plugin: ClarityPlugin): void {
  const projectView = (app: App): MarkdownView | null => {
    const v = app.workspace.getActiveViewOfType(MarkdownView);
    return v?.file && typeOf(app, v.file) === 'project' ? v : null;
  };
  plugin.addCommand({
    id: 'add-research-entry',
    name: 'Add research entry for today',
    checkCallback: (checking) => {
      const v = projectView(plugin.app);
      if (!v) return false;
      if (!checking) addResearchEntry(v);
      return true;
    },
  });
  plugin.addCommand({
    id: 'toggle-research-folds',
    name: 'Fold or unfold past research entries',
    checkCallback: (checking) => {
      const v = projectView(plugin.app);
      if (!v) return false;
      if (!checking) toggleResearchFolds(v);
      return true;
    },
  });
}
