/** Tests for name conflicts and asset sorting.   Run: npm run test:conflicts */
import { numberedPath, resolveConflicts, type Ask, type Conflict, type Incoming } from "../src/project/conflicts.ts";
import { assetDir } from "../src/editor/paste.ts";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a !== b) { failed++; console.log(`  ✗ ${name}\n      got  ${a}\n      want ${b}`); } else console.log("  ✓ " + name);
};
const files = new Set(["a.png", "b.png", "dir/x.typ", "x (2).typ", "x.typ"]), dirs = new Set(["dir"]);
const f = (path: string): Incoming => ({ path, kind: "file" });
const seen: Conflict[] = [];
const answer = (...list: (Awaited<ReturnType<Ask>>)[]): Ask => async (c) => { seen.push(c); return list.shift() ?? null; };
const run = (items: Incoming[], ask: Ask) => { seen.length = 0; return resolveConflicts(items, files, dirs, ask); };

console.log("■ name conflicts");
eq("free names: no question", [await run([f("new.png")], answer()), seen.length], [["new.png"], 0]);
eq("cancel stops everything", await run([f("new.png"), f("a.png")], answer(null)), null);
eq("replace", await run([f("a.png")], answer({ action: "replace", all: false })), ["a.png"]);
eq("keep both", await run([f("x.typ")], answer({ action: "keep", all: false })), ["x (3).typ"]);
eq("skip one, replace the next", await run([f("a.png"), f("b.png")], answer({ action: "skip", all: false }, { action: "replace", all: false })), [null, "b.png"]);
eq("apply to all", [await run([f("a.png"), f("b.png")], answer({ action: "keep", all: true })), seen.length], [["a (2).png", "b (2).png"], 1]);
eq("a folder is never replaced by a file, even with replace-all",
  [await run([f("a.png"), f("dir")], answer({ action: "replace", all: true }, { action: "keep", all: false })), seen[1]?.canReplace], [["a.png", "dir (2)"], false]);
eq("not replaceable (would destroy the source)", [await run([{ path: "dir", kind: "dir", replaceable: false }], answer({ action: "replace", all: false })), seen[0].canReplace], [["dir (2)"], false]);
eq("the same name twice in one pick", await run([f("n.txt"), f("n.txt")], answer()), ["n.txt", "n (2).txt"]);
eq("dotfiles and folders are numbered at the end", [numberedPath("d/.env", "file", () => false), numberedPath("v1.0", "dir", () => false)], ["d/.env (2)", "v1.0 (2)"]);

console.log("\n■ asset folders");
for (const [name, mime, kind] of [
  ["a.PNG", "", "media"], ["v.mp4", "video/mp4", "media"], ["s.mp3", "", "media"], ["r.pdf", "", "documents"], ["t.csv", "", "data"],
  ["refs.bib", "", "bibliography"], ["f.woff2", "", "fonts"], ["m.ts", "video/mp2t", "code"], ["z.zip", "", "archives"],
  ["q.xyz", "video/x-new", "media"], ["q.xyz", "", "other"],
]) eq(`${name} ${mime}`, assetDir(name, mime), `assets/${kind}`);
eq("usable fonts go to the project font folder", [assetDir("a.ttf"), assetDir("b.OTF")], ["compiler/fonts", "compiler/fonts"]);

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
