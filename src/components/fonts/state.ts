/** What the font manager remembers while the app is open, and the actions its pages share. */
import { useState, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { getCompiler } from "../../compiler/client";
import type { FontEntry, FontIndex } from "../../fonts/catalog";
import { downloadFamily, type FontData } from "../../fonts/download";
import { NO_FILTERS, type Filters, type Sort } from "../../fonts/filter";
import { getFont, putFont, type LibraryFont } from "../../fonts/library";
import { PROJECT_FONTS, fontSlug, isFontFile } from "../../fonts/paths";
import type { FontTarget } from "../../fonts/project";
import { numberedPath } from "../../project/conflicts";

export type FontView = { page: "browse" | "downloaded" | "project" } | { page: "font"; family: string };

interface Prefs { filters: Filters; sort: Sort; layout: "rows" | "grid"; text: string; size: number }
let prefs: Prefs = { filters: NO_FILTERS, sort: "featured", layout: "rows", text: "", size: 40 };
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export const setPrefs = (patch: Partial<Prefs>) => { prefs = { ...prefs, ...patch }; listeners.forEach((f) => f()); };
export const setFilters = (patch: Partial<Filters>) => setPrefs({ filters: { ...prefs.filters, ...patch } });
export const usePrefs = () => useSyncExternalStore(subscribe, () => prefs);

export const projectFolder = (family: string) => `${PROJECT_FONTS}/${fontSlug(family)}`;
const toProject = (family: string, files: FontData[]) => files.map((f) => ({ path: `${projectFolder(family)}/${f.name}`, data: f.data }));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function familiesOf(data: Uint8Array) {
  const { client, ready } = getCompiler();
  await ready;
  return client.fontFamilies(data);
}

export function useFontActions(target: FontTarget | null) {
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
  const downloaded = async (index: FontIndex, e: FontEntry, progress: (n: number) => void): Promise<LibraryFont> =>
    (await getFont(e.family)) ?? putFont(e.family, await downloadFamily(index, e, progress));
  const addFiles = async (family: string, files: FontData[]) =>
    (await target!.add(toProject(family, files))) ? t("fonts.added", { name: family }) : undefined;

  return {
    busy, status, setStatus, act,
    download: (index: FontIndex, e: FontEntry) => act(e.family, async (p) => { await downloaded(index, e, p); return t("fonts.imported", { name: e.family }); }),
    add: (index: FontIndex, e: FontEntry) => act(e.family, async (p) => addFiles(e.family, (await downloaded(index, e, p)).files)),
    addDownloaded: (f: LibraryFont) => act(f.family, () => addFiles(f.family, f.files)),
    /** Font files from this device: kept on it, and added to the project when asked from its page. */
    importFiles: (picked: File[], intoProject: boolean) => act(t("fonts.importing"), async () => {
      const found = new Map<string, FontData[]>();
      const rejected: string[] = [];
      for (const file of picked) {
        const data = new Uint8Array(await file.arrayBuffer());
        const family = isFontFile(file.name) ? (await familiesOf(data))[0] : undefined;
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
        await putFont(family, merged, true);
        if (intoProject && target && !(await target.add(toProject(family, files)))) return;
      }
      if (rejected.length) throw new Error(t("fonts.notFonts", { names: rejected.join(", ") }));
      return t(intoProject ? "fonts.added" : "fonts.imported", { name: [...found.keys()].join(", ") });
    }),
  };
}
export type FontActions = ReturnType<typeof useFontActions>;
