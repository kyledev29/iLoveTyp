/** Fonts kept on this device (IndexedDB), so they can be added to any project, offline too. */
import { useEffect, useState } from "react";
import type { FontData } from "./download";

export interface LibraryFont { family: string; /** What Typst calls it, when that was read from the files. */ names?: string[]; files: FontData[]; size: number; installedAt: number; local?: boolean }

let dbp: Promise<IDBDatabase> | null = null;
const open = () => (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open("ilovetyp-fonts", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("families", { keyPath: "family" });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => { dbp = null; reject(req.error); };
}));
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("families", mode), r = fn(tx.objectStore("families"));
    tx.oncomplete = () => resolve(r.result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? r.error);
  });
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export const getFont = (family: string) => run<LibraryFont | undefined>("readonly", (s) => s.get(family));
export const listFonts = () => run<LibraryFont[]>("readonly", (s) => s.getAll());
export async function putFont(family: string, files: FontData[], local = false, names?: string[]): Promise<LibraryFont> {
  const font: LibraryFont = { family, names, files, local, installedAt: Date.now(), size: files.reduce((n, f) => n + f.data.length, 0) };
  await run("readwrite", (s) => s.put(font));
  notify();
  return font;
}
export async function removeFont(family: string) {
  await run("readwrite", (s) => s.delete(family));
  notify();
}

export function useLibraryFonts(): LibraryFont[] {
  const [fonts, setFonts] = useState<LibraryFont[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => { void listFonts().then((f) => { if (live) setFonts(f); }).catch(() => undefined); };
    load(); listeners.add(load);
    return () => { live = false; listeners.delete(load); };
  }, []);
  return fonts;
}
