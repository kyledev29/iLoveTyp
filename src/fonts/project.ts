/** What the font manager needs from whoever holds the project: the open editor, or the fonts page writing to disk. */
export interface ProjectFile { path: string; data: Uint8Array }
export interface FontTarget {
  /** The project's font files (everything under compiler/fonts). */
  files: { path: string; size: number }[];
  read: (path: string) => Promise<Uint8Array>;
  /** Writes the files, asking about taken names. False when the person cancelled. */
  add: (files: ProjectFile[]) => Promise<boolean>;
  /** Removes a font's folder (or loose file). */
  remove: (path: string) => Promise<void>;
  /** Puts the `#set text(font: …)` rule into the open document, when there is one. */
  insert?: (family: string) => void;
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Leaves out files that are already there with the very same content: adding a font twice asks nothing. */
export async function changedFiles(incoming: ProjectFile[], existing: Set<string>, read: (path: string) => Promise<Uint8Array>): Promise<ProjectFile[]> {
  const out: ProjectFile[] = [];
  for (const f of incoming) if (!existing.has(f.path) || !same(await read(f.path), f.data)) out.push(f);
  return out;
}
