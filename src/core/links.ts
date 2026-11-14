// Wiki-link values as stored in properties, e.g. area: "[[Writing]]".

/** The link target from a property value: `[[Folder/Name|alias]]` → `Folder/Name`. Accepts a one-item list. */
export function parseWikiTarget(value: unknown): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const m = /^\[\[([^\]]*)\]\]$/.exec(s);
  const inner = (m ? m[1] : s).split('|')[0].split('#')[0].trim();
  return inner || null;
}

export const toWikiValue = (name: string): string => `[[${name}]]`;

export type BindingUpdate = { action: 'keep' } | { action: 'set'; value: string } | { action: 'delete' };

/** What to do with a note's area/project property: untouched dropdowns keep the original value as written. */
export function bindingUpdate(chosen: string, changed: boolean): BindingUpdate {
  if (!changed) return { action: 'keep' };
  return chosen ? { action: 'set', value: toWikiValue(chosen) } : { action: 'delete' };
}
