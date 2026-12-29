import { checkProjectSize, isBackup, readZip, type ZipItem } from "../lib/zipImport";
import { createFolder, createProject, deleteProject, listFolders } from "../storage/db";
import { createDir, pinStorageKey, writeFile } from "./fs";
import { createConverter, type Converter } from "../import/convert";
import { extOf, mainDocument, readerFor } from "../import/formats";

export interface ImportResult { projects: number; failed: { name: string; message: string }[] }

const stem = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/(.)\.[^.]+$/, "$1") || "project";

/** Always creates a new project; a failed one is removed again, so nothing is left half imported. */
/** Adds a .typ entry file next to `source` (or at the root), never over an existing file. */
async function addEntry(id: string, items: ZipItem[], source: string, text: string) {
  const dir = source.slice(0, source.lastIndexOf("/") + 1);
  const used = new Set(items.map((i) => i.path.toLowerCase()));
  let path = `${dir}main.typ`;
  for (let n = 2; used.has(path); n++) path = `${dir}main-${n}.typ`;
  await writeFile(id, path, text);
  if (path !== "main.typ") localStorage.setItem(pinStorageKey(id), path);
}

/** Pandoc sees the document and its neighbours (for \input, .bib and the like). */
async function convertInto(id: string, items: ZipItem[], doc: ZipItem, pandoc: Converter) {
  const dir = doc.path.slice(0, doc.path.lastIndexOf("/") + 1);
  const files: Record<string, Uint8Array> = {};
  for (const i of items) {
    const local = i.path.slice(dir.length);
    if (i.dir || !i.path.startsWith(dir) || local.includes("/")) continue;
    if (i === doc || /\.(tex|sty|bib|csl|md|rst|org)$/i.test(local)) files[local] = await i.read();
  }
  const r = await pandoc.run(readerFor(doc.path)!, doc.path.slice(dir.length), files);
  for (const [path, bytes] of Object.entries(r.media)) await writeFile(id, dir + path, bytes);
  await addEntry(id, items, doc.path, r.typst);
}

const quote = (s: string) => JSON.stringify(s); // Typst string literals escape like JSON for file names
const CODE = /^(txt|log|py|js|ts|jsx|tsx|c|h|cpp|java|rs|go|rb|php|sh|sql|css|json|yaml|yml|toml|xml|lua|r|kt|swift|cs)$/;

/** Nothing pandoc can read: a starter document that shows images and text files. */
function starter(items: ZipItem[]): string {
  return items.filter((i) => !i.dir).slice(0, 100).map((i) => {
    const e = extOf(i.path), p = quote(i.path);
    if (/^(png|jpe?g|gif|svg|webp|pdf)$/.test(e)) return `#image(${p}, width: 100%)`;
    if (CODE.test(e) && i.size < 200_000) return `#raw(read(${p}), block: true, lang: ${quote(e)})`;
    return `- #raw(${p})`;
  }).join("\n\n") + "\n";
}

/** `convert` is set for uploads from outside; restoring a backup keeps projects exactly as they were. */
async function importProject(name: string, items: ZipItem[], folderId: string | null, convert?: { pandoc: Converter; doc?: ZipItem; onError: (e: unknown) => void }) {
  checkProjectSize(items);
  const p = await createProject(name, folderId, false);
  try {
    await createDir(p.id, ""); // an empty project still needs its directory
    for (const i of items) {
      if (i.dir) await createDir(p.id, i.path);
      else await writeFile(p.id, i.path, await i.read());
    }
    if (convert && (convert.doc || !items.some((i) => !i.dir && /\.typ$/i.test(i.path)))) {
      const doc = convert.doc ?? mainDocument(items.filter((i) => !i.dir));
      try {
        if (doc) await convertInto(p.id, items, doc, convert.pandoc);
        else if (items.some((i) => !i.dir)) await addEntry(p.id, items, "", starter(items));
      } catch (e) {
        convert.onError(e); // keep the uploaded files; only the conversion is missing
        await addEntry(p.id, items, "", starter(items.filter((i) => i !== doc)));
      }
    }
  } catch (e) {
    await deleteProject(p.id).catch(() => undefined);
    throw e;
  }
}

/**
 * Each ZIP becomes one project in `folderId`; a backup ZIP is restored with its own structure.
 * Every other document becomes one project too. Files that are not documents (images, .bib, ...)
 * are copied next to them, or form a project of their own when no document was picked.
 */
export async function importFiles(files: File[], folderId: string | null, onProgress?: (name: string) => void): Promise<ImportResult> {
  const result: ImportResult = { projects: 0, failed: [] };
  const attempt = async (name: string, job: () => Promise<void>) => {
    onProgress?.(name);
    try { await job(); } catch (e) { result.failed.push({ name, message: e instanceof Error ? e.message : String(e) }); }
  };
  const pandoc = createConverter();
  const external = (name: string, doc?: ZipItem) => ({ pandoc, doc, onError: (e: unknown) => result.failed.push({ name, message: e instanceof Error ? e.message : String(e) }) });
  const add = async (name: string, items: ZipItem[], into: string | null, convert?: ReturnType<typeof external>) => {
    await importProject(name, items, into, convert);
    result.projects++;
  };

  const zips = files.filter((f) => /\.zip$/i.test(f.name));
  for (const file of zips) {
    await attempt(file.name, async () => {
      const items = await readZip(file);
      if (!isBackup(items)) return add(stem(file.name), items, folderId, external(file.name));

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
    await attempt(doc.path, () => add(stem(doc.path), [doc, ...assets], folderId, external(doc.path, readerFor(doc.path) ? doc : undefined)));
  }
  if (!docs.length && assets.length) await attempt(assets[0].path, () => add(stem(assets[0].path), assets, folderId, external(assets[0].path)));
  pandoc.close();
  return result;
}
