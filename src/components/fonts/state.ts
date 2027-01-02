/** What the font manager remembers while the app is open, and the actions its pages share. */
import { useState, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { getCompiler } from "../../compiler/client";
import type { FontEntry, FontIndex } from "../../fonts/catalog";
import { downloadFamily, type FontData } from "../../fonts/download";
import { NO_FILTERS, type Filters, type Sort } from "../../fonts/filter";
import { getFont, putFont, removeFont } from "../../fonts/library";
import { isFontFile } from "../../fonts/paths";
import { numberedPath } from "../../project/conflicts";

export type FontView = { page: "browse" | "installed" } | { page: "font"; family: string };

interface Prefs { filters: Filters; sort: Sort; layout: "rows" | "grid"; text: string; size: number }
let prefs: Prefs = { filters: NO_FILTERS, sort: "featured", layout: "rows", text: "", size: 40 };
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export const setPrefs = (patch: Partial<Prefs>) => { prefs = { ...prefs, ...patch }; listeners.forEach((f) => f()); };
export const setFilters = (patch: Partial<Filters>) => setPrefs({ filters: { ...prefs.filters, ...patch } });
export const usePrefs = () => useSyncExternalStore(subscribe, () => prefs);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The names documents have to use for these files; undefined when the engine cannot tell. */
async function namesOf(files: FontData[]): Promise<string[] | undefined> {
  try {
    const { client, ready } = getCompiler();
    await ready;
    const found = new Set<string>();
    for (const f of files) if (isFontFile(f.name)) for (const n of await client.fontFamilies(f.data)) found.add(n);
    return found.size ? [...found] : undefined;
  } catch { return undefined; }
}

export function useFontActions() {
  const { t } = useI18n();
  const [busy, setBusy] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);

  const act = async (key: string, job: (progress: (n: number) => void) => Promise<string | void>) => {
    setBusy((b) => ({ ...b, [key]: 0 })); setStatus(null);
    try {
      const done = await job((n) => setBusy((b) => ({ ...b, [key]: n })));
      if (done) setStatus({ text: done });
    } catch (e) { setStatus({ text: t("fonts.failed", { name: key, message: message(e) }), error: true }); }
    finally { setBusy((b) => { const { [key]: _, ...rest } = b; return rest; }); }
  };
  return {
    busy, status, setStatus, act,
    install: (index: FontIndex, e: FontEntry) => act(e.family, async (progress) => {
      if (!(await getFont(e.family))) {
        const files = await downloadFamily(index, e, progress);
        await putFont(e.family, files, false, await namesOf(files));
      }
      return t("fonts.installedNow", { name: e.family });
    }),
    uninstall: (family: string) => act(family, () => removeFont(family)),
    /** Font files from this device. */
    importFiles: (picked: File[]) => act(t("fonts.importing"), async () => {
      const found = new Map<string, FontData[]>();
      const rejected: string[] = [];
      for (const file of picked) {
        const data = new Uint8Array(await file.arrayBuffer());
        const family = isFontFile(file.name) ? (await namesOf([{ name: file.name, data }]))?.[0] : undefined;
        if (!family) { rejected.push(file.name); continue; }
        found.set(family, [...(found.get(family) ?? []), { name: file.name, data }]);
      }
      for (const [family, files] of found) {
        const merged = [...((await getFont(family))?.files ?? [])];
        for (const f of files) {
          const old = merged.find((m) => m.name === f.name);
          if (old && old.data.length === f.data.length && old.data.every((x, i) => x === f.data[i])) continue;
          merged.push(old ? { ...f, name: numberedPath(f.name, "file", (n) => merged.some((m) => m.name === n)) } : f);
        }
        await putFont(family, merged, true, await namesOf(merged));
      }
      if (rejected.length) throw new Error(t("fonts.notFonts", { names: rejected.join(", ") }));
      return t("fonts.installedNow", { name: [...found.keys()].join(", ") });
    }),
  };
}
export type FontActions = ReturnType<typeof useFontActions>;
