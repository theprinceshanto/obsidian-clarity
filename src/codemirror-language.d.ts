// Obsidian provides @codemirror/language at runtime (it is an esbuild external), but the package is not a
// dependency of this project. These declarations cover the few fold helpers the research toggle uses.

declare module '@codemirror/language' {
  import type { EditorState, StateEffectType } from '@codemirror/state';

  interface FoldRange { from: number; to: number }

  export const foldEffect: StateEffectType<FoldRange>;
  export const unfoldEffect: StateEffectType<FoldRange>;
  export function foldable(state: EditorState, lineStart: number, lineEnd: number): FoldRange | null;
  export function foldedRanges(state: EditorState): {
    between(from: number, to: number, f: (from: number, to: number) => void | false): void;
  };
}
