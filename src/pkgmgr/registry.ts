/** Typst package registry index: fetching, caching and small helpers. */
import { useSyncExternalStore, useCallback, useEffect, useRef, useState } from "react";
import { putPackage, type PkgMeta, type PkgSpec } from "../packages/store";

export const INDEX_URL =
  "https://raw.githubusercontent.com/kyledev29/TypstPackageIndex/refs/heads/main/typst-packages.json";
export const TARBALL_URL = "https://packages.typst.org/preview";
export const RAW_PACKAGE_URL = (name: string, version: string, file: string) =>
  `https://raw.githubusercontent.com/typst/packages/main/packages/preview/${encodeURIComponent(name)}/${encodeURIComponent(version)}/${file}`;

/** Template metadata: the package ships a startable project (path inside the package, main file). */
export interface TemplateInfo { path: string; entrypoint: string }

export interface RegistryEntry {
  name: string;
  version: string;
  authors: string[] | null;
  license: string | null;
  description: string | null;
  homepage: string | null;
  repository: string | null;
  keywords: string[] | null;
  categories: string[] | null;
  disciplines: string[] | null;
  template: TemplateInfo | null;
  last_updated: string | null;
  thumbnail: string | null;
}

/** Default suggested name for a project created from a package template: "aatts project". */
export function templateProjectName(name: string): string {
  return `${name.replace(/-/g, " ")} project`;
}

/* ---------- persistent cache for the index (localStorage, small JSON) ---------- */
// v2: entries now carry the `template` field; drop caches saved before it existed.
const CACHE_KEY = "ilovetyp.pkgindex.v2";
const TTL = 6 * 60 * 60 * 1000; // revalidate every 6 hours

interface CacheShape { fetchedAt: number; entries: RegistryEntry[] }

function readCache(): CacheShape | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheShape;
    return Array.isArray(parsed.entries) ? parsed : null;
  } catch { return null; }
}
function writeCache(entries: RegistryEntry[]) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), entries })); } catch { /* quota: keep working */ }
}

/** Fetch a fresh copy of the index; falls back to any cached copy when offline. */
export async function fetchIndex(): Promise<{ entries: RegistryEntry[]; stale: boolean }> {
  const cached = readCache();
  try {
    const res = await fetch(INDEX_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const entries = (await res.json()) as RegistryEntry[];
    if (!Array.isArray(entries) || !entries.length) throw new Error("bad index");
    writeCache(entries);
    return { entries, stale: false };
  } catch {
    if (cached) return { entries: cached.entries, stale: true };
    throw new Error("offline");
  }
}

/* ---------- tiny external store so several views share one index ---------- */
type Listener = () => void;
const listeners = new Set<Listener>();
let state: { entries: RegistryEntry[]; loading: boolean; error: string | null; stale: boolean } = {
  entries: readCache()?.entries ?? [],
  loading: false,
  error: null,
  stale: false,
};

function set(patch: Partial<typeof state>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** Loads the index once per session; revalidates when the cached copy is older than the TTL. */
export function ensureIndex(force = false): Promise<void> {
  const cached = readCache();
  const fresh = cached && Date.now() - cached.fetchedAt < TTL;
  if (!force && state.entries.length && fresh) return Promise.resolve();
  if (state.loading) return new Promise((resolve) => {
    const l = () => { if (!state.loading) { listeners.delete(l); resolve(); } };
    listeners.add(l);
  });
  set({ loading: true, error: null });
  return fetchIndex()
    .then(({ entries, stale }) => set({ entries, stale, loading: false }))
    .catch((e) => set({ loading: false, error: e?.message ?? "error" }));
}

export function useIndex() {
  const snap = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => state,
    () => state,
  );
  useEffect(() => { void ensureIndex(); }, []);
  return snap;
}

/* ---------- derived views ---------- */

/** Keeps only the newest entry per package name, sorted by name. */
export function uniqueByName(entries: RegistryEntry[]): RegistryEntry[] {
  const best = new Map<string, RegistryEntry>();
  for (const e of entries) {
    const cur = best.get(e.name);
    if (!cur || (e.last_updated ?? "") > (cur.last_updated ?? "")) best.set(e.name, e);
  }
  return [...best.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function categoryCounts(entries: RegistryEntry[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const e of entries)
    for (const c of e.categories ?? []) {
      const k = c.toLowerCase();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Packages featured on the home page (curated picks, in the spirit of typst universe). */
export const FEATURED = ["touying", "cetz", "fletcher", "glossarium"];
export const ESSENTIAL = ["cetz", "touying", "unify", "glossarium", "fletcher", "codly", "showybox", "minted"];
export const SHOWCASE = ["quill", "timeliney", "alchemist", "diagraph", "tablex", "parity", "lilaq", "curryst"];

export function byNames(entries: RegistryEntry[], names: string[]): RegistryEntry[] {
  const map = new Map(entries.map((e) => [e.name.toLowerCase(), e]));
  return names.map((n) => map.get(n.toLowerCase())).filter((e): e is RegistryEntry => !!e);
}

/* ---------- installing ---------- */

export interface InstallProgress { pct: number; loaded: number; total: number }

/** Downloads and caches a package tarball. */
export async function installPackage(name: string, version: string, onProgress?: (p: InstallProgress) => void): Promise<void> {
  const res = await fetch(`${TARBALL_URL}/${encodeURIComponent(name)}-${encodeURIComponent(version)}.tar.gz`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  let body: ArrayBuffer;
  if (res.body && onProgress && total) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress({ pct: Math.min(100, Math.round((loaded / total) * 100)), loaded, total });
    }
    const merged = new Uint8Array(loaded);
    let off = 0;
    for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
    body = merged.buffer;
  } else {
    body = await res.arrayBuffer();
  }
  await putPackage({ namespace: "preview", name, version }, new Uint8Array(body));
}

/* ---------- misc helpers ---------- */

/** Semver-style compare of "x.y.z" strings. */
export function cmpVer(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Deterministic per-package gradient for card tiles, in the spirit of the colorful universe cards. */
const HUES = [212, 262, 158, 20, 330, 190, 45, 288, 100, 6];
export function pkgGradient(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = HUES[h % HUES.length];
  const hue2 = (hue + 40 + (h % 3) * 25) % 360;
  return `linear-gradient(135deg, oklch(0.62 0.13 ${hue}) 0%, oklch(0.5 0.16 ${hue2}) 100%)`;
}

export function entryToSpec(e: RegistryEntry): PkgSpec {
  return { namespace: "preview", name: e.name, version: e.version };
}

export function metaFor(meta: PkgMeta[], name: string, version: string): PkgMeta | undefined {
  return meta.find((m) => m.spec.namespace === "preview" && m.spec.name === name && m.spec.version === version);
}

/** Hook for an async text fetch with error state (README, LICENSE…). */
export function useRemoteText(url: string | null): { text: string | null; loading: boolean; error: boolean; retry: () => Promise<void> } {
  const [state, setState] = useState<{ text: string | null; loading: boolean; error: boolean }>({ text: null, loading: !!url, error: false });
  const seq = useRef(0);
  const fetchNow = useCallback(async () => {
    if (!url) return;
    const id = ++seq.current;
    setState({ text: null, loading: true, error: false });
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const text = await res.text();
      if (seq.current === id) setState({ text, loading: false, error: false });
    } catch {
      if (seq.current === id) setState({ text: null, loading: false, error: true });
    }
  }, [url]);
  useEffect(() => { void fetchNow(); }, [fetchNow]);
  return { ...state, retry: fetchNow };
}
