/** Project files live in the Origin Private File System: /projects/<id>/<path>. */
export interface FileEntry { path: string; size: number }

const DEFAULT_MAIN = `= Hello, Typst!

Start writing here. The preview on the right updates as you type.

$ sum_(k=1)^n k = (n(n+1)) / 2 $
`;

export const DEFAULT_MAIN_FILE = "main.typ";
const TEXT_EXT = /\.(typ|txt|md|bib|yml|yaml|json|csv|toml|xml|svg|tsv|html|css|js)$/i;
export const isTextFile = (p: string) => TEXT_EXT.test(p);
export const isImageFile = (p: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(p);

async function projectsRoot(create = true) {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle("projects", { create });
}
async function projectDir(id: string, create = true) {
  return (await projectsRoot(create)).getDirectoryHandle(id, { create });
}
async function walk(dir: FileSystemDirectoryHandle, path: string[], create: boolean) {
  let d = dir;
  for (const part of path) d = await d.getDirectoryHandle(part, { create });
  return d;
}
const split = (p: string) => p.split("/").filter(Boolean);

export async function listFiles(id: string): Promise<FileEntry[]> {
  const out: FileEntry[] = [];
  async function rec(dir: FileSystemDirectoryHandle, prefix: string) {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === "directory") await rec(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
      else out.push({ path: prefix + name, size: (await (h as FileSystemFileHandle).getFile()).size });
    }
  }
  await rec(await projectDir(id), "");
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export async function readFile(id: string, path: string): Promise<Uint8Array> {
  const parts = split(path);
  const dir = await walk(await projectDir(id), parts.slice(0, -1), false);
  const file = await (await dir.getFileHandle(parts.at(-1)!)).getFile();
  return new Uint8Array(await file.arrayBuffer());
}

export async function writeFile(id: string, path: string, data: Uint8Array | string) {
  const parts = split(path);
  const dir = await walk(await projectDir(id), parts.slice(0, -1), true);
  const w = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
  await w.write(data as FileSystemWriteChunkType);
  await w.close();
}

export async function removeEntry(id: string, path: string) {
  const parts = split(path);
  const dir = await walk(await projectDir(id), parts.slice(0, -1), false);
  await dir.removeEntry(parts.at(-1)!, { recursive: true });
}

export async function exists(id: string, path: string) {
  try { await readFile(id, path); return true; } catch { return false; }
}

export async function renameFile(id: string, from: string, to: string) {
  await writeFile(id, to, await readFile(id, from));
  await removeEntry(id, from);
}

export async function createProjectFiles(id: string) {
  await writeFile(id, DEFAULT_MAIN_FILE, DEFAULT_MAIN);
}

export async function copyProject(from: string, to: string) {
  for (const f of await listFiles(from)) await writeFile(to, f.path, await readFile(from, f.path));
}

export async function removeProjectFiles(id: string) {
  try { await (await projectsRoot(false)).removeEntry(id, { recursive: true }); } catch { /* nothing stored */ }
}

export const opfsSupported = () =>
  typeof navigator !== "undefined" && !!navigator.storage && "getDirectory" in navigator.storage;
