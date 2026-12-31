import { checkProjectSize, isBackup, readZip, type ZipItem } from "../lib/zipImport";
import { createFolder, listFolders } from "../storage/db";
import { createDir, writeFile } from "./fs";
import type { Picked } from "../lib/folderImport";
import { startImport } from "./conversion";
import { mainDocument, readerFor } from "../import/formats";

/** A folder dropped from the file manager: one project that keeps its structure. */
export interface DroppedFolder { name: string; items: ZipItem[] }

export function droppedFolders(picked: Picked): DroppedFolder[] {
  return picked.dirs.filter((d) => !d.includes("/")).map((name) => {
    const inside = (p: string) => p.startsWith(`${name}/`);
    const strip = (p: string) => p.slice(name.length + 1);
    return {
      name,
      items: [
        ...picked.dirs.filter(inside).map((d): ZipItem => ({ path: strip(d), dir: true, size: 0, read: async () => new Uint8Array() })),
        ...picked.files.filter((f) => inside(f.path)).map(({ file, path }): ZipItem => ({ path: strip(path), dir: false, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) })),
      ],
    };
  });
}

export interface ImportResult { projects: number; failed: { name: string; message: string }[] }

const stem = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/(.)\.[^.]+$/, "$1") || "project";

/** `convert` is set for uploads from outside; restoring a backup keeps projects exactly as they were. */
async function importProject(name: string, items: ZipItem[], folderId: string | null, convert?: { doc?: ZipItem }) {
  checkProjectSize(items);
  const needed = !!convert && items.some((i) => !i.dir) && (!!convert.doc || !items.some((i) => !i.dir && /\.typ$/i.test(i.path)));
  const source = needed ? (convert.doc ?? mainDocument(items.filter((i) => !i.dir)))?.path ?? "" : "";
  await startImport(name, folderId, needed ? source : null, async (id) => {
    await createDir(id, ""); // an empty project still needs its directory
    for (const i of items) {
      if (i.dir) await createDir(id, i.path);
      else await writeFile(id, i.path, await i.read());
    }
  });
}

/**
 * Each ZIP becomes one project in `folderId`; a backup ZIP is restored with its own structure.
 * Every other document becomes one project too. Files that are not documents (images, .bib, ...)
 * are copied next to them, or form a project of their own when no document was picked.
 */
export async function importFiles(files: File[], folderId: string | null, onProgress?: (name: string) => void, trees: DroppedFolder[] = []): Promise<ImportResult> {
  const result: ImportResult = { projects: 0, failed: [] };
  const attempt = async (name: string, job: () => Promise<void>) => {
    onProgress?.(name);
    try { await job(); } catch (e) { result.failed.push({ name, message: e instanceof Error ? e.message : String(e) }); }
  };
  const add = async (name: string, items: ZipItem[], into: string | null, convert?: { doc?: ZipItem }) => {
    await importProject(name, items, into, convert);
    result.projects++;
  };

  for (const tree of trees) await attempt(tree.name, () => add(tree.name, tree.items, folderId, {}));

  const zips = files.filter((f) => /\.zip$/i.test(f.name));
  for (const file of zips) {
    await attempt(file.name, async () => {
      const items = await readZip(file);
      if (!isBackup(items)) return add(stem(file.name), items, folderId, {});

      const folders = new Map((await listFolders()).map((f) => [f.name, f.id]));
      const folder = async (name: string) => {
        if (!folders.has(name)) folders.set(name, (await createFolder(name)).id);
        return folders.get(name)!;
      };
      for (const i of items) if (i.dir) await folder(i.path);
      for (const i of items.filter((x) => !x.dir)) {
        const parent = i.path.includes("/") ? i.path.slice(0, i.path.lastIndexOf("/")) : "";
        await attempt(i.path, async () => {
          const inner = await readZip(new Blob([(await i.read()) as BlobPart]));
          await add(stem(i.path), inner, parent ? await folder(parent) : null);
        });
      }
    });
  }

  const loose: ZipItem[] = files.filter((f) => !zips.includes(f)).map((f) => ({
    path: f.name, dir: false, size: f.size, read: async () => new Uint8Array(await f.arrayBuffer()),
  }));
  const isDoc = (i: ZipItem) => !!readerFor(i.path) || /\.typ$/i.test(i.path);
  const docs = loose.filter(isDoc);
  const assets = loose.filter((i) => !isDoc(i));
  for (const doc of docs) {
    await attempt(doc.path, () => add(stem(doc.path), [doc, ...assets], folderId, { doc: readerFor(doc.path) ? doc : undefined }));
  }
  if (!docs.length && assets.length) await attempt(assets[0].path, () => add(stem(assets[0].path), assets, folderId, {}));
  return result;
}
