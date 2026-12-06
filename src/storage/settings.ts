import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark" | "system";
export type ViewMode = "grid" | "list";
export type SortBy = "modified" | "created" | "name";
export type SortDir = "desc" | "asc";

export interface Settings {
  setupDone: boolean;
  theme: Theme;
  locale: string;
  view: ViewMode;
  sortBy: SortBy;
  sortDir: SortDir;
}

const KEY = "ilovetypst.settings.v1";
const defaults: Settings = {
  setupDone: false,
  theme: "system",
  locale: "en",
  view: "grid",
  sortBy: "modified",
  sortDir: "desc",
};

function load(): Settings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return defaults;
  }
}

let state = load();
const listeners = new Set<() => void>();

export function applyTheme() {
  const dark =
    state.theme === "dark" ||
    (state.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

export function updateSettings(patch: Partial<Settings>) {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage may be blocked; keep the in-memory value */
  }
  applyTheme();
  listeners.forEach((l) => l());
}

export const getSettings = () => state;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings);
}
