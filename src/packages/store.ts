/** Offline package store (IndexedDB). Works on the main thread and in workers. */
export interface PkgSpec {
  namespace: string;
  name: string;
  version: string;
}
export interface PkgRecord {
  key: string;
  spec: PkgSpec;
  data: Uint8Array; // .tar.gz exactly as published
  size: number;
  installedAt: number;
}

export const specKey = (s: PkgSpec) => `@${s.namespace}/${s.name}:${s.version}`;

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("ilovetyp-packages", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("tars", { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  });
  return dbp;
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction("tars", mode).objectStore("tars"));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const getPackage = (spec: PkgSpec) => run<PkgRecord | undefined>("readonly", (s) => s.get(specKey(spec)));
export const listPackages = () => run<PkgRecord[]>("readonly", (s) => s.getAll());
export const removePackage = (spec: PkgSpec) => run("readwrite", (s) => s.delete(specKey(spec)));
export const putPackage = (spec: PkgSpec, data: Uint8Array) =>
  run("readwrite", (s) => s.put({ key: specKey(spec), spec, data, size: data.byteLength, installedAt: Date.now() } satisfies PkgRecord));
