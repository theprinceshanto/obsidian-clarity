/// <reference types="node" />
// The vault as the AI connection sees it: Markdown notes on disk, minus everything hidden from AI. Every path a
// tool receives goes through here, so a hidden note can be neither found, read, nor written.
//
// One VaultAccess serves one tool call. It caches what it reads (file text, frontmatter, the note list and a name
// index), so a call that looks at many notes reads each file once.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { cleanVaultPath, frontmatter, hiddenByList, hiddenByProperty, maskHiddenLinks } from '../core/access';
import { DEFAULT_SETTINGS, type ClaritySettings } from '../core/config';

/** An error the AI should read: shown as the tool's answer rather than as a crash. */
export class ToolError extends Error {}

const stemOf = (p: string): string => p.toLowerCase().replace(/\.md$/, '');
const BACKUP_DAYS = 30;

/**
 * What this server process last wrote to each file. A note whose text is not ours and that changed in the last few
 * seconds is probably being typed in Obsidian, so the AI waits instead of overwriting it.
 */
const ourWrites = new Map<string, string>();

/**
 * File text kept between calls by the running server, reused while the file's size and modified time are unchanged.
 * A call still checks every file, but only reads the ones that changed.
 */
const diskCache = new Map<string, { mtimeMs: number; size: number; text: string }>();

export interface VaultOptions {
  /** How recently a note must have changed (not by us) to count as being edited right now. 0 turns this off. */
  busyMs?: number;
}

export class VaultAccess {
  private readonly cache = new Map<string, string>();
  private readonly fmCache = new Map<string, Record<string, string>>();
  private readonly hiddenCache = new Map<string, boolean>();
  private notes: string[] | null = null;
  private visible: string[] | null = null;
  private byStem: Map<string, string> | null = null;
  private byName: Map<string, string[]> | null = null;
  /** Per-call results of costly lookups (areas, the link index), dropped whenever a file is written. */
  readonly memo = new Map<string, unknown>();
  private readonly busyMs: number;

  constructor(readonly root: string, readonly settings: ClaritySettings, private readonly backupDir: string, options: VaultOptions = {}) {
    this.busyMs = options.busyMs ?? 0;
  }

  /**
   * The vault and settings the plugin saved; read fresh on every call, so setting changes apply at once. A settings
   * file that exists but cannot be read (half-saved, or a sync conflict) stops the call: guessing would drop the
   * "Hidden from AI" list and show everything.
   */
  static load(root: string, pluginDir: string): VaultAccess {
    const file = path.join(pluginDir, 'data.json');
    let saved: Partial<ClaritySettings> = {};
    if (fs.existsSync(file)) {
      try {
        saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<ClaritySettings>;
      } catch {
        throw new ToolError("Clarity's settings can't be read right now (they may be mid-save or in a sync conflict), so nothing is shown. Try again in a moment; if it keeps happening, ask the user to open Clarity's settings in Obsidian.");
      }
      if (saved.aiHidden !== undefined && !Array.isArray(saved.aiHidden)) {
        throw new ToolError("Clarity's Hidden from AI setting is damaged, so nothing is shown. Ask the user to check it in Clarity's settings.");
      }
    }
    return new VaultAccess(root, { ...DEFAULT_SETTINGS, ...saved }, path.join(pluginDir, 'ai-backups'), { busyMs: 3000 });
  }

  abs(rel: string): string {
    const a = path.resolve(this.root, ...rel.split('/'));
    if (!a.startsWith(path.resolve(this.root) + path.sep)) throw new ToolError('That path is outside the vault.');
    return a;
  }

  /** Every Markdown note in the vault, hidden or not, leaving out dot folders such as .obsidian and .trash. */
  allNotes(): string[] {
    if (this.notes) return this.notes;
    const out: string[] = [];
    const walk = (dir: string, rel: string): void => {
      let entries: fs.Dirent[] = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(path.join(dir, e.name), r);
        else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(r);
      }
    };
    walk(this.root, '');
    this.notes = out.sort((a, b) => a.localeCompare(b));
    return this.notes;
  }

  raw(rel: string): string {
    let s = this.cache.get(rel);
    if (s === undefined) {
      const a = this.abs(rel);
      const st = fs.statSync(a);
      const kept = diskCache.get(a);
      if (kept && kept.mtimeMs === st.mtimeMs && kept.size === st.size) s = kept.text;
      else {
        s = fs.readFileSync(a, 'utf8');
        diskCache.set(a, { mtimeMs: st.mtimeMs, size: st.size, text: s });
      }
      this.cache.set(rel, s);
    }
    return s;
  }

  /** The note's frontmatter, parsed once per call. */
  fm(rel: string): Record<string, string> {
    let f = this.fmCache.get(rel);
    if (!f) {
      f = frontmatter(this.raw(rel));
      this.fmCache.set(rel, f);
    }
    return f;
  }

  exists(rel: string): boolean {
    try { return fs.statSync(this.abs(rel)).isFile(); } catch { return false; }
  }

  isHidden(rel: string): boolean {
    let h = this.hiddenCache.get(rel);
    if (h === undefined) {
      h = hiddenByList(rel, this.settings.aiHidden);
      if (!h) { try { h = hiddenByProperty(this.raw(rel)); } catch { h = false; } }
      this.hiddenCache.set(rel, h);
    }
    return h;
  }

  visibleNotes(): string[] {
    if (!this.visible) this.visible = this.allNotes().filter((p) => !this.isHidden(p));
    return this.visible;
  }

  /** The note a link target points at, the way Obsidian picks it: exact path first, then the shortest match by name. */
  resolve(target: string): string | null {
    const t = target.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!t) return null;
    if (!this.byStem || !this.byName) {
      this.byStem = new Map();
      this.byName = new Map();
      for (const p of this.allNotes()) {
        this.byStem.set(stemOf(p), p);
        const name = stemOf(path.posix.basename(p));
        this.byName.set(name, [...(this.byName.get(name) ?? []), p]);
      }
    }
    const want = stemOf(t);
    const exact = this.byStem.get(want);
    if (exact) return exact;
    const candidates = this.byName.get(want.split('/').pop()!) ?? [];
    const matches = want.includes('/') ? candidates.filter((p) => stemOf(p).endsWith(`/${want}`)) : candidates;
    return [...matches].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0] ?? null;
  }

  readonly hiddenTarget = (target: string): boolean => {
    const r = this.resolve(target);
    return !!r && this.isHidden(r);
  };

  /** Any text as the AI may see it: links to hidden notes masked. */
  mask(text: string): string {
    return maskHiddenLinks(text, this.hiddenTarget);
  }

  /** The note's text as the AI sees it: links to hidden notes masked. */
  masked(rel: string): string {
    return this.mask(this.raw(rel));
  }

  hasHiddenLinks(rel: string): boolean {
    return this.masked(rel) !== this.raw(rel);
  }

  /** The text written in a link to `rel`: its name, or its path when another note shares the name. */
  linktext(rel: string): string {
    const name = path.posix.basename(rel).replace(/\.md$/i, '');
    this.resolve(name);
    const same = this.byName?.get(stemOf(path.posix.basename(rel))) ?? [];
    return same.length > 1 ? rel.replace(/\.md$/i, '') : name;
  }

  /**
   * A visible note named by path or by name. Hidden notes get the same answer as missing ones, so the AI cannot
   * tell that they exist.
   */
  findNote(input: string): string {
    const clean = cleanVaultPath(input);
    if (!clean) throw new ToolError(`No note at "${input}".`);
    const rel = /\.md$/i.test(clean) ? clean : `${clean}.md`;
    const found = this.exists(rel) ? (this.allNotes().find((p) => p.toLowerCase() === rel.toLowerCase()) ?? rel) : this.resolve(clean);
    if (!found || this.isHidden(found)) throw new ToolError(`No note at "${input}". Use search_notes or list_notes to find it.`);
    return found;
  }

  /** A path the AI may create a note at: inside the vault, outside hidden folders, not taken. */
  newNotePath(input: string): string {
    const clean = cleanVaultPath(input);
    if (!clean) throw new ToolError(`Can't create a note at "${input}". Use a path inside the vault, like "Notes/Plan.md".`);
    const rel = /\.md$/i.test(clean) ? clean : `${clean}.md`;
    if (hiddenByList(rel, this.settings.aiHidden)) throw new ToolError(`Can't create a note at "${input}".`);
    if (this.exists(rel)) throw new ToolError(`A note already exists at "${rel}". Read it, then use write_note with mode "overwrite" or "append", or replace_in_note.`);
    return rel;
  }

  /**
   * Refuses to write over a note that changed since this call read it, or that someone (most likely the user, in
   * Obsidian) changed in the last few seconds: their unsaved typing and this write would overwrite each other.
   */
  private guard(rel: string, a: string): void {
    let disk: string;
    let mtime: number;
    try {
      disk = fs.readFileSync(a, 'utf8');
      mtime = fs.statSync(a).mtimeMs;
    } catch {
      return; // a new note
    }
    const read = this.cache.get(rel);
    if (read !== undefined && read !== disk) throw new ToolError(`${rel} changed while you were working on it. Read it again, then retry.`);
    if (this.busyMs > 0 && ourWrites.get(a) !== disk && Date.now() - mtime < this.busyMs) {
      throw new ToolError(`${rel} is being edited in Obsidian right now. Wait a few seconds, then retry.`);
    }
  }

  private changed(): void {
    this.notes = null;
    this.visible = null;
    this.byStem = null;
    this.byName = null;
    this.memo.clear();
  }

  write(rel: string, content: string): void {
    const a = this.abs(rel);
    this.guard(rel, a);
    fs.mkdirSync(path.dirname(a), { recursive: true });
    fs.writeFileSync(a, content, 'utf8');
    ourWrites.set(a, content);
    // Keep the cross-call cache in step: an edit of the same size inside one clock tick would otherwise look unchanged.
    const st = fs.statSync(a);
    diskCache.set(a, { mtimeMs: st.mtimeMs, size: st.size, text: content });
    this.cache.set(rel, content);
    this.fmCache.delete(rel);
    this.hiddenCache.delete(rel);
    this.changed();
  }

  /** Copies the note's current text aside before a whole-note rewrite, and clears backups older than 30 days. */
  backup(rel: string): string {
    fs.mkdirSync(this.backupDir, { recursive: true });
    const cutoff = Date.now() - BACKUP_DAYS * 24 * 60 * 60 * 1000;
    for (const f of fs.readdirSync(this.backupDir)) {
      const p = path.join(this.backupDir, f);
      try { if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p); } catch { /* skip */ }
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const to = path.join(this.backupDir, `${stamp} ${rel.replace(/\//g, ' » ')}`);
    fs.copyFileSync(this.abs(rel), to);
    return to;
  }

  /** Removes a note the AI has just rewritten elsewhere (a promoted project). Not for deleting: see trash. */
  remove(rel: string): void {
    const a = this.abs(rel);
    this.guard(rel, a);
    fs.unlinkSync(a);
    diskCache.delete(a);
    this.cache.delete(rel);
    this.changed();
  }

  /** Moves the note to the vault's .trash folder, where Obsidian keeps deleted notes. Returns its new path. */
  trash(rel: string): string {
    const a = this.abs(rel);
    this.guard(rel, a);
    const dir = path.join(this.root, '.trash');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.posix.basename(rel).replace(/\.md$/i, '');
    let name = `${base}.md`;
    for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${base} ${n}.md`;
    fs.renameSync(a, path.join(dir, name));
    diskCache.delete(a);
    this.cache.delete(rel);
    this.changed();
    return `.trash/${name}`;
  }
}
