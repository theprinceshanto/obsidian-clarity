/// <reference types="node" />
// The vault as the AI connection sees it: Markdown notes on disk, minus everything hidden from AI. Every path a
// tool receives goes through here, so a hidden note can be neither found, read, nor written.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { cleanVaultPath, hiddenByList, hiddenByProperty, maskHiddenLinks } from '../core/access';
import { DEFAULT_SETTINGS, type ClaritySettings } from '../core/config';

/** An error the AI should read: shown as the tool's answer rather than as a crash. */
export class ToolError extends Error {}

const stemOf = (p: string): string => p.toLowerCase().replace(/\.md$/, '');

export class VaultAccess {
  private readonly cache = new Map<string, string>();
  private notes: string[] | null = null;
  private byStem: Map<string, string> | null = null;

  constructor(readonly root: string, readonly settings: ClaritySettings, private readonly backupDir: string) {}

  /** The vault and settings the plugin saved; read fresh on every call, so setting changes apply at once. */
  static load(root: string, pluginDir: string): VaultAccess {
    let saved: Partial<ClaritySettings> = {};
    try { saved = JSON.parse(fs.readFileSync(path.join(pluginDir, 'data.json'), 'utf8')) as Partial<ClaritySettings>; } catch { /* defaults */ }
    return new VaultAccess(root, { ...DEFAULT_SETTINGS, ...saved }, path.join(pluginDir, 'ai-backups'));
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
      s = fs.readFileSync(this.abs(rel), 'utf8');
      this.cache.set(rel, s);
    }
    return s;
  }

  exists(rel: string): boolean {
    try { return fs.statSync(this.abs(rel)).isFile(); } catch { return false; }
  }

  isHidden(rel: string): boolean {
    if (hiddenByList(rel, this.settings.aiHidden)) return true;
    try { return hiddenByProperty(this.raw(rel)); } catch { return false; }
  }

  visibleNotes(): string[] {
    return this.allNotes().filter((p) => !this.isHidden(p));
  }

  /** The note a link target points at, the way Obsidian picks it: exact path first, then the shortest match by name. */
  resolve(target: string): string | null {
    const t = target.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!t) return null;
    if (!this.byStem) this.byStem = new Map(this.allNotes().map((p) => [stemOf(p), p]));
    const want = stemOf(t);
    const exact = this.byStem.get(want);
    if (exact) return exact;
    const matches = this.allNotes().filter((p) => stemOf(p).endsWith(`/${want}`));
    return matches.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0] ?? null;
  }

  readonly hiddenTarget = (target: string): boolean => {
    const r = this.resolve(target);
    return !!r && this.isHidden(r);
  };

  /** The note's text as the AI sees it: links to hidden notes masked. */
  masked(rel: string): string {
    return maskHiddenLinks(this.raw(rel), this.hiddenTarget);
  }

  hasHiddenLinks(rel: string): boolean {
    return this.masked(rel) !== this.raw(rel);
  }

  /** The text written in a link to `rel`: its name, or its path when another note shares the name. */
  linktext(rel: string): string {
    const name = path.posix.basename(rel).replace(/\.md$/i, '');
    const same = this.allNotes().filter((p) => path.posix.basename(p).toLowerCase() === path.posix.basename(rel).toLowerCase());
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

  write(rel: string, content: string): void {
    const a = this.abs(rel);
    fs.mkdirSync(path.dirname(a), { recursive: true });
    fs.writeFileSync(a, content, 'utf8');
    this.cache.set(rel, content);
    if (this.notes && !this.notes.includes(rel)) { this.notes = null; this.byStem = null; }
  }

  /** Copies the note's current text aside before a whole-note rewrite. Returns where it went. */
  backup(rel: string): string {
    fs.mkdirSync(this.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const to = path.join(this.backupDir, `${stamp} ${rel.replace(/\//g, ' » ')}`);
    fs.copyFileSync(this.abs(rel), to);
    return to;
  }

  /** Moves the note to the vault's .trash folder, where Obsidian keeps deleted notes. Returns its new path. */
  trash(rel: string): string {
    const dir = path.join(this.root, '.trash');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.posix.basename(rel).replace(/\.md$/i, '');
    let name = `${base}.md`;
    for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${base} ${n}.md`;
    fs.renameSync(this.abs(rel), path.join(dir, name));
    this.notes = null;
    this.byStem = null;
    this.cache.delete(rel);
    return `.trash/${name}`;
  }
}
