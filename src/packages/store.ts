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

export interface PkgMeta {
  key: string;
  spec: PkgSpec;
  size: number;
  installedAt: number;
}

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("ilovetyp-packages", 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("tars")) db.createObjectStore("tars", { keyPath: "key" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  });
  return dbp;
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, store = "tars"): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(store, mode).objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function runBoth(mode: IDBTransactionMode, fn: (s: IDBObjectStore, meta: IDBObjectStore) => void): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["tars", "meta"], mode);
    fn(tx.objectStore("tars"), tx.objectStore("meta"));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const getPackage = (spec: PkgSpec) => run<PkgRecord | undefined>("readonly", (s) => s.get(specKey(spec)));
export const listPackages = () => run<PkgRecord[]>("readonly", (s) => s.getAll());
/** Lightweight listing without tarball bytes (for the installed-packages manager). */
export const listPackageMeta = () => run<PkgMeta[]>("readonly", (s) => s.getAll(), "meta");
export const removePackage = (spec: PkgSpec) =>
  runBoth("readwrite", (s, meta) => { s.delete(specKey(spec)); meta.delete(specKey(spec)); });
export const putPackage = (spec: PkgSpec, data: Uint8Array) => {
  const key = specKey(spec);
  return runBoth("readwrite", (s, meta) => {
    s.put({ key, spec, data, size: data.byteLength, installedAt: Date.now() } satisfies PkgRecord);
    meta.put({ key, spec, size: data.byteLength, installedAt: Date.now() } satisfies PkgMeta);
  });
};
/** Repair legacy installs that predate the meta store. */
export async function backfillMeta(): Promise<void> {
  const metas = await run<PkgMeta[]>("readonly", (s) => s.getAll(), "meta");
  const have = new Set(metas.map((m) => m.key));
  const all = await listPackages();
  const missing = all.filter((p) => !have.has(p.key));
  if (!missing.length) return;
  await runBoth("readwrite", (_s, meta) => {
    for (const p of missing)
      meta.put({ key: p.key, spec: p.spec, size: p.size, installedAt: p.installedAt } satisfies PkgMeta);
  });
}
