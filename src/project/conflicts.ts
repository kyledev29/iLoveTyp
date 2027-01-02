/**
 * Decides what happens to paths that are already taken, before anything is written: nothing in a project is
 * overwritten unless the person says so.
 */
export type ConflictAction = "replace" | "keep" | "skip";
export type EntryKind = "file" | "dir";
export interface Incoming { path: string; kind: EntryKind; /** false when replacing would destroy the source itself. */ replaceable?: boolean }
export interface Conflict {
  path: string;
  kind: EntryKind;          // what is already there
  canReplace: boolean;
  total: number;            // items in this operation
  remaining: number;        // further conflicts after this one
}
/** null = cancel the whole operation. `all` applies the answer to the conflicts that follow. */
export type Ask = (c: Conflict) => Promise<{ action: ConflictAction; all: boolean } | null>;

/** `a/x.png` → `a/x (2).png`, `x (3).png` … Folders and dotfiles get the number at the end. */
export function numberedPath(path: string, kind: EntryKind, taken: (p: string) => boolean): string {
  const slash = path.lastIndexOf("/"), dot = path.lastIndexOf(".");
  const cut = kind === "file" && dot > slash + 1 ? dot : path.length;
  for (let n = 2; ; n++) {
    const next = `${path.slice(0, cut)} (${n})${path.slice(cut)}`;
    if (!taken(next)) return next;
  }
}

/**
 * For every incoming item: the path to write it to, or null to leave it out. Returns null when cancelled.
 * @param files @param dirs what exists in the project now
 */
export async function resolveConflicts(items: Incoming[], files: Set<string>, dirs: Set<string>, ask: Ask): Promise<(string | null)[] | null> {
  const exists = (p: string) => files.has(p) || dirs.has(p);
  const wanted = new Set(items.map((i) => i.path));
  const claimed = new Set<string>();
  const taken = (p: string) => exists(p) || claimed.has(p) || wanted.has(p);
  let forAll: ConflictAction | null = null;
  const out: (string | null)[] = [];
  for (const [i, { path, kind, replaceable = true }] of items.entries()) {
    let dest: string | null = path;
    if (claimed.has(path)) dest = numberedPath(path, kind, taken); // twice in the same pick
    else if (exists(path)) {
      const there: EntryKind = dirs.has(path) ? "dir" : "file";
      const canReplace = replaceable && there === kind;
      let action: ConflictAction | null = forAll === "replace" && !canReplace ? null : forAll;
      if (!action) {
        const answer = await ask({ path, kind: there, canReplace, total: items.length, remaining: items.slice(i + 1).filter((x) => exists(x.path)).length });
        if (!answer) return null;
        action = answer.action;
        if (answer.all) forAll = action;
      }
      if (action === "skip") dest = null;
      else if (action === "keep" || !canReplace) dest = numberedPath(path, kind, taken);
    }
    if (dest) claimed.add(dest);
    out.push(dest);
  }
  return out;
}
