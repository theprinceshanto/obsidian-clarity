// Creates, seeds and opens daily notes.

import { normalizePath, Notice, TFile, type App, type Plugin } from 'obsidian';
import type { ClaritySettings } from '../core/config';
import { addTask, buildDailyBody, hasSeededFlag, seedDailyMarkdown, shouldAutoSeed } from '../core/daily';
import { isDateKey, toDateKey } from '../core/dates';
import { yamlFrontmatter } from '../core/notes';
import { parsePlanner } from '../core/recurrence';
import type { Planner } from '../core/types';
import { createIfMissing, editBody, setProps } from './vault-io';

export const dailyPath = (s: ClaritySettings, dateKey: string): string => normalizePath(`${s.dailyFolder}/${dateKey}.md`);

export const isDailyFile = (s: ClaritySettings, file: TFile): boolean =>
  file.extension === 'md' && (file.parent?.path ?? '') === normalizePath(s.dailyFolder) && isDateKey(file.basename);

export function reportError(action: string, e: unknown): void {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`Clarity: ${action}`, e);
  new Notice(`Clarity could not ${action}: ${msg}`, 8000);
}

export async function readPlannerFull(app: App, s: ClaritySettings): Promise<ReturnType<typeof parsePlanner> & { exists: boolean }> {
  const file = app.vault.getAbstractFileByPath(normalizePath(s.plannerPath));
  if (!(file instanceof TFile)) return { planner: { recurring: [], habits: [] }, problems: [], exists: false };
  return { ...parsePlanner(await app.vault.cachedRead(file)), exists: true };
}

export const readPlanner = async (app: App, s: ClaritySettings): Promise<Planner> => (await readPlannerFull(app, s)).planner;

const seeding = new Set<string>();

/**
 * Adds the planner's items to a daily note once. Safe to call repeatedly: the `seeded` flag is read from the
 * file text inside the atomic edit (not from the metadata cache), and seeding itself never duplicates items.
 */
export async function seedIfNeeded(app: App, s: ClaritySettings, file: TFile): Promise<void> {
  if (seeding.has(file.path)) return;
  seeding.add(file.path);
  try {
    const dateKey = file.basename;
    const planner = await readPlanner(app, s);
    let seededNow = false;
    await editBody(app, file, (md) => {
      if (hasSeededFlag(md)) return md;
      seededNow = true;
      return seedDailyMarkdown(md, dateKey, planner);
    });
    if (!seededNow) return;
    await setProps(app, file, (fm) => {
      if (!fm.clarity) fm.clarity = 'daily';
      if (!fm.date) fm.date = dateKey;
      fm.seeded = true;
    }, false);
  } finally {
    seeding.delete(file.path);
  }
}

export async function ensureDaily(app: App, s: ClaritySettings, dateKey: string): Promise<TFile> {
  const path = dailyPath(s, dateKey);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) {
    await seedIfNeeded(app, s, existing);
    return existing;
  }
  const planner = await readPlanner(app, s);
  const content = yamlFrontmatter({ clarity: 'daily', date: dateKey, seeded: true }) + buildDailyBody(dateKey, planner);
  return (await createIfMissing(app, path, content)).file;
}

export async function openToday(app: App, s: ClaritySettings): Promise<TFile> {
  const file = await ensureDaily(app, s, toDateKey(new Date()));
  await app.workspace.getLeaf(false).openFile(file);
  return file;
}

export async function addTaskToToday(app: App, s: ClaritySettings, text: string): Promise<void> {
  const file = await ensureDaily(app, s, toDateKey(new Date()));
  await editBody(app, file, (md) => addTask(md, text));
}

/**
 * Seeds daily notes for yesterday, today and tomorrow that appear on their own (core Daily notes, Templater, by hand).
 * Older notes arriving by sync, paste or import are left alone. Also re-seeds when a template plugin later rewrites
 * the whole file and drops the `seeded` flag.
 */
export function registerDailySeeding(plugin: Plugin & { settings: ClaritySettings }): void {
  const { app } = plugin;
  const eligible = (f: TFile): boolean => isDailyFile(plugin.settings, f) && shouldAutoSeed(f.basename, toDateKey(new Date()));
  const seed = (f: TFile): void => {
    seedIfNeeded(app, plugin.settings, f).catch((e) => reportError(`seed ${f.path}`, e));
  };
  app.workspace.onLayoutReady(() => {
    plugin.registerEvent(
      app.vault.on('create', (f) => {
        if (!(f instanceof TFile) || !eligible(f)) return;
        window.setTimeout(() => seed(f), 500);
      }),
    );
    plugin.registerEvent(
      app.metadataCache.on('changed', (f, _data, cache) => {
        if (cache.frontmatter?.seeded === true || !eligible(f)) return;
        seed(f);
      }),
    );
  });
}
