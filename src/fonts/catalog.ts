/** The font index (Google Fonts, from storytold/craft-font-index): fetched once, slimmed down and cached for offline browsing. */
import { useEffect, useSyncExternalStore } from "react";
import { kvGet, kvSet } from "../packages/catalog";
import { CATALOG_TTL_MS } from "../packages/config";

export const FONT_INDEX_URL = "https://raw.githubusercontent.com/storytold/craft-font-index/main/indexes/google-fonts.json";

export interface Axis { tag: string; min: number; max: number }
export interface FontFileInfo { path: string; size: number; sha256: string; style: string; weight: number; variable: boolean; axes: Axis[] }
export interface Language { id: string; name: string; autonym: string; script: string; population: number }
export interface FontEntry {
  family: string;
  designer: string;
  category: string;        // SANS_SERIF, SERIF, DISPLAY, HANDWRITING, MONOSPACE
  subsets: string[];
  license: string;
  licenseFile: { path: string; size: number; sha256: string } | null;
  files: FontFileInfo[];
  scripts: string[];
  languages: number[];     // positions in FontIndex.languages
  tags: string[];          // "Feeling/Calm", "Sans/Geometric" …
  sampleScript: string;
  copyright: string;
  upstream: string;
}
export interface FontIndex {
  bases: string[];
  entries: FontEntry[];
  languages: Language[];
  scripts: { id: string; name: string }[];
  samples: Record<string, { text: string; language: string }>;
}

const safePath = (p: unknown): p is string => typeof p === "string" && !!p && !p.startsWith("/") && !p.split("/").includes("..");
const httpsUrl = (u: unknown): u is string => typeof u === "string" && u.startsWith("https://");

export function parseFontIndex(raw: any): FontIndex {
  if (raw?.schema !== 1 || !Array.isArray(raw.families)) throw new Error("The font index has an unsupported format");
  const entries: FontEntry[] = [];
  for (const f of raw.families) {
    const files: FontFileInfo[] = (f?.files ?? [])
      .filter((x: any) => safePath(x?.path) && typeof x.sha256 === "string" && typeof x.size === "number")
      .map((x: any) => ({ path: x.path, size: x.size, sha256: x.sha256, style: x.style ?? "normal", weight: x.weight ?? 400, variable: !!x.axes?.length, axes: x.axes ?? [] }));
    if (typeof f?.family !== "string" || !files.length) continue;
    const lic = f.license_file;
    entries.push({
      family: f.family, designer: f.designer ?? "", category: f.categories?.[0] ?? "", license: f.license ?? "",
      subsets: (f.subsets ?? []).filter((s: string) => s !== "menu"), files,
      scripts: f.scripts ?? [], languages: f.languages ?? [], tags: f.tags ?? [], sampleScript: f.sample_script ?? "Latn",
      copyright: f.copyright ?? "", upstream: httpsUrl(f.upstream) ? f.upstream : "",
      licenseFile: safePath(lic?.path) ? { path: lic.path, size: lic.size, sha256: lic.sha256 } : null,
    });
  }
  return { bases: [raw.base_url, raw.fallback_base_url].filter(httpsUrl), entries, languages: raw.languages ?? [], scripts: raw.scripts ?? [], samples: raw.samples ?? {} };
}

export interface FontCatalogState { index: FontIndex | null; loading: boolean; error: string; fetchedAt: number }
let state: FontCatalogState = { index: null, loading: false, error: "", fetchedAt: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<FontCatalogState>) => { state = { ...state, ...patch }; listeners.forEach((f) => f()); };
const KEY = "fonts:google:2";

export async function refreshFontCatalog() {
  if (state.loading) return;
  set({ loading: true, error: "" });
  try {
    const res = await fetch(FONT_INDEX_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const index = parseFontIndex(await res.json());
    const fetchedAt = Date.now();
    set({ index, fetchedAt });
    await kvSet(KEY, { index, fetchedAt }).catch(() => undefined);
  } catch (e) {
    set({ error: e instanceof Error ? e.message : String(e) });
  } finally {
    set({ loading: false });
  }
}

let started = false;
async function start() {
  if (started) return;
  started = true;
  const cached = (await kvGet(KEY).catch(() => undefined)) as { index: FontIndex; fetchedAt: number } | undefined;
  if (cached) set({ index: cached.index, fetchedAt: cached.fetchedAt });
  if (!cached || Date.now() - cached.fetchedAt > CATALOG_TTL_MS) await refreshFontCatalog();
}

export function useFontCatalog(): FontCatalogState {
  useEffect(() => { void start(); }, []);
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state);
}
