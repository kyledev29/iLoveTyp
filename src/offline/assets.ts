import { useSyncExternalStore } from "react";

/**
 * Downloads every file of this build into Cache Storage ("ilovetyp-<version>"), with byte progress.
 * The service worker (public build only) then serves them, so the app starts and runs offline.
 * Safe to call again: files that are already cached are skipped, so an interrupted download resumes.
 */
const PREFIX = "ilovetyp-";
const CONCURRENCY = 3;

interface Entry { url: string; size: number; hash: string }
interface Manifest { version: string; total: number; files: Entry[] }

export type OfflinePhase = "idle" | "checking" | "downloading" | "ready" | "error" | "unsupported";
export interface OfflineStatus {
  phase: OfflinePhase;
  loaded: number;
  total: number;
  version: string | null;
  error: "offline" | "network" | null;
}

let status: OfflineStatus = { phase: "idle", loaded: 0, total: 0, version: null, error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<OfflineStatus>) => { status = { ...status, ...patch }; listeners.forEach((l) => l()); };
export const getOfflineStatus = () => status;
export function useOfflineStatus(): OfflineStatus {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getOfflineStatus);
}

export function offlineSupported(): boolean {
  return !import.meta.env.DEV && "serviceWorker" in navigator && "caches" in window && window.isSecureContext;
}

const root = () => new URL(import.meta.env.BASE_URL, location.href);
const abs = (rel: string) => new URL(rel, root()).href;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchManifest(): Promise<Manifest> {
  const res = await fetch(`${abs("precache-manifest.json")}?v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`manifest ${res.status}`);
  return res.json();
}

async function previousCaches(current: string) {
  const out: { cache: Cache; manifest: Manifest }[] = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === current) continue;
    const cache = await caches.open(name);
    const m = await cache.match(abs("precache-manifest.json"));
    if (m) try { out.push({ cache, manifest: await m.json() }); } catch { /* unreadable: ignore */ }
  }
  return out;
}

async function fetchInto(cache: Cache, f: Entry, onBytes: (n: number) => void) {
  const url = abs(f.url);
  // Cloudflare Pages redirects /index.html to /. Fetch the canonical app root,
  // but keep the cache key as /index.html so the service worker can find it.
  const requestUrl = f.url === "index.html" ? root().href : url;
  for (let attempt = 0; ; attempt++) {
    let counted = 0;
    try {
      const requestOptions: RequestInit = { cache: "reload" };
      if (f.url === "index.html") requestOptions.redirect = "error";
      const res = await fetch(requestUrl, requestOptions);
      if (!res.ok) throw new Error(`${res.status} ${f.url}`);
      if (f.url === "index.html" && res.redirected) {
        throw new Error(`App shell unexpectedly redirected: ${res.url}`);
      }
      const reader = res.clone().body?.getReader();
      const stored = cache.put(url, res);
      if (reader) for (;;) { const { done, value } = await reader.read(); if (done) break; counted += value.length; onBytes(value.length); }
      await stored;
      if (!reader) onBytes(f.size);
      return;
    } catch (e) {
      onBytes(-counted); // this attempt will be redone from zero
      if (attempt >= 2 || !navigator.onLine) throw e;
      await wait(600 * 2 ** attempt);
    }
  }
}

async function run() {
  set({ phase: "checking", error: null });
  let manifest: Manifest;
  try {
    manifest = await fetchManifest(); // offline, the service worker answers with the cached copy
  } catch {
    set({ phase: "error", error: navigator.onLine ? "network" : "offline" });
    return;
  }
  const name = PREFIX + manifest.version;
  const cache = await caches.open(name);
  const old = await previousCaches(name);

  let loaded = 0;
  const todo: Entry[] = [];
  for (const f of manifest.files) {
    if (await cache.match(abs(f.url))) { loaded += f.size; continue; }
    // Unchanged files (the 27 MB engine, fonts) are copied from the previous version, not downloaded again.
    const prev = old.find((o) => o.manifest.files.some((p) => p.url === f.url && p.hash === f.hash));
    const hit = prev && (await prev.cache.match(abs(f.url)));
    if (hit) { await cache.put(abs(f.url), hit); loaded += f.size; } else todo.push(f);
  }
  set({ phase: todo.length ? "downloading" : "checking", loaded, total: manifest.total, version: manifest.version, error: null });

  let failure: unknown = null;
  const queue = [...todo];
  const onBytes = (n: number) => { loaded += n; set({ loaded }); };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let f = queue.shift(); f && !failure; f = queue.shift()) {
      try { await fetchInto(cache, f, onBytes); } catch (e) { failure = e; }
    }
  }));

  if (failure) { set({ phase: "error", error: navigator.onLine ? "network" : "offline" }); return; }

  // The manifest goes in last: its presence marks this version as complete.
  await cache.put(abs("precache-manifest.json"), new Response(JSON.stringify(manifest), { headers: { "content-type": "application/json" } }));
  for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== name) await caches.delete(key);
  set({ phase: "ready", loaded: manifest.total, total: manifest.total, version: manifest.version });
}

export interface CacheHealth {
  /** Every file of the newest precache manifest is present in Cache Storage. */
  complete: boolean;
  /** Whether a precache manifest was found at all (false in dev builds / no SW). */
  known: boolean;
  total: number;
  missing: string[];
  version: string | null;
}

/**
 * Verifies that the offline cache actually holds every file of the newest manifest.
 * Catches the "engine could not start offline" case: a download that was interrupted
 * (the engine wasm is downloaded last, so it is what goes missing) or evicted by the browser.
 */
export async function cacheHealth(): Promise<CacheHealth> {
  const opts = { ignoreVary: true, ignoreSearch: true } as const;
  try {
    const m = await caches.match(abs("precache-manifest.json"), opts);
    if (!m) return { complete: false, known: false, total: 0, missing: [], version: null };
    const manifest: Manifest = await m.json();
    const missing: string[] = [];
    for (const f of manifest.files) if (!(await caches.match(abs(f.url), opts))) missing.push(f.url);
    return { complete: !missing.length, known: true, total: manifest.files.length, missing, version: manifest.version };
  } catch {
    return { complete: false, known: false, total: 0, missing: [], version: null };
  }
}

let running: Promise<void> | null = null;
/** Starts (or resumes) the download. Calling it while one is running returns the same promise. */
export function startOfflineDownload(): Promise<void> {
  if (!offlineSupported()) { set({ phase: "unsupported" }); return Promise.resolve(); }
  running ??= run().catch(() => set({ phase: "error", error: navigator.onLine ? "network" : "offline" })).finally(() => { running = null; });
  return running;
}
