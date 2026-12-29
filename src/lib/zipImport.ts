import { BlobReader, Uint8ArrayWriter, ZipReader, configure } from "@zip.js/zip.js";
import { MAX_BYTES, MAX_FILES } from "./folderImport";

configure({ useWebWorkers: false, useCompressionStream: true });

export interface ZipItem { path: string; dir: boolean; size: number; read: () => Promise<Uint8Array> }

const JUNK = /(^|\/)(__MACOSX(\/|$)|\.DS_Store$|Thumbs\.db$)/;

/** The entries of a ZIP, without OS clutter. Rejects paths that would leave the project. */
export async function readZip(blob: Blob): Promise<ZipItem[]> {
  const entries = await new ZipReader(new BlobReader(blob)).getEntries();
  return entries.flatMap((e) => {
    const path = e.filename.replace(/\\/g, "/").replace(/\/+$/, "");
    if (!path || JUNK.test(path)) return [];
    if (path.split("/").some((part) => part === ".." || part === "." || part === "")) throw new Error(`Unsafe path in ZIP: ${e.filename}`);
    const read = async () => {
      if (e.directory) return new Uint8Array();
      return e.getData(new Uint8ArrayWriter());
    };
    return [{ path, dir: e.directory, size: e.uncompressedSize, read }];
  });
}

/** A "Download my data" archive holds only folders and project ZIPs, never a loose file. */
export function isBackup(items: ZipItem[]): boolean {
  return items.length > 0 && items.every((i) => i.dir || /\.zip$/i.test(i.path));
}

export function checkProjectSize(items: ZipItem[]) {
  const files = items.filter((i) => !i.dir);
  if (files.length > MAX_FILES || files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) {
    throw new Error(`Too large (limit ${MAX_FILES} files, ${Math.round(MAX_BYTES / 1048576)} MB per project)`);
  }
}
