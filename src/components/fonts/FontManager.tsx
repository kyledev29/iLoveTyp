import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, RefreshCw, Search, Upload } from "lucide-react";
import { useI18n } from "../../i18n";
import { getCompiler } from "../../compiler/client";
import { refreshFontCatalog, useFontCatalog, type FontEntry } from "../../fonts/catalog";
import { downloadFamily, fetchVerified, type FontData } from "../../fonts/download";
import { getFont, putFont, removeFont, useLibraryFonts, type LibraryFont } from "../../fonts/library";
import { PROJECT_FONTS, fontGroup, fontRule, fontSlug, isFontFile } from "../../fonts/paths";
import type { FontTarget } from "../../fonts/project";
import { numberedPath } from "../../project/conflicts";
import { formatBytes } from "../../storage/persistence";
import { Dialog } from "../Dialog";
import { Badge, Button, Segmented } from "../ui";
import { Preview } from "./Preview";

type Tab = "browse" | "library" | "project";
const PAGE = 50;
const CATEGORIES = ["SANS_SERIF", "SERIF", "DISPLAY", "HANDWRITING", "MONOSPACE"] as const;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const toProject = (family: string, files: FontData[]) => files.map((f) => ({ path: `${PROJECT_FONTS}/${fontSlug(family)}/${f.name}`, data: f.data }));
/** The upright file closest to weight 400: what a preview shows. */
const regular = <T extends { style: string; weight: number }>(files: T[]) =>
  [...files].sort((a, b) => Number(a.style !== "normal") - Number(b.style !== "normal") || Math.abs(a.weight - 400) - Math.abs(b.weight - 400))[0];

async function familiesOf(data: Uint8Array) {
  const { client, ready } = getCompiler();
  await ready;
  return client.fontFamilies(data);
}

function Row({ title, meta, open, onToggle, actions, children }: { title: string; meta: string; open?: boolean; onToggle?: () => void; actions: ReactNode; children?: ReactNode }) {
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          {onToggle
            ? <button aria-expanded={open} onClick={onToggle} className="text-left text-[15px] font-semibold hover:underline">{title}</button>
            : <p className="break-words text-[15px] font-semibold">{title}</p>}
          <p className="text-xs text-muted">{meta}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      </div>
      {children && <div className="mt-2">{children}</div>}
    </li>
  );
}
const Empty = ({ children }: { children: ReactNode }) => <p className="mx-auto max-w-md px-4 py-12 text-center text-sm text-muted">{children}</p>;
const list = "divide-y divide-line rounded-xl border border-line bg-surface";

export function FontManager({ target }: { target: FontTarget | null }) {
  const { t } = useI18n();
  const catalog = useFontCatalog();
  const library = useLibraryFonts();
  const [tab, setTab] = useState<Tab>("browse");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [vietnamese, setVietnamese] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [removing, setRemoving] = useState("");
  const [names, setNames] = useState<Record<string, string[]>>({});
  const picker = useRef<HTMLInputElement>(null);
  const pickToProject = useRef(false);

  const groups = useMemo(() => {
    const out = new Map<string, { path: string; size: number }[]>();
    for (const f of target?.files ?? []) { const g = fontGroup(f.path); out.set(g, [...(out.get(g) ?? []), f]); }
    return out;
  }, [target?.files]);
  const inProject = (family: string) => groups.has(`${PROJECT_FONTS}/${fontSlug(family)}`);

  // Ask the compiler what each project font is called: that is the name a document has to use.
  const signature = (target?.files ?? []).map((f) => `${f.path}:${f.size}`).join("|");
  useEffect(() => {
    if (tab !== "project" || !target) return;
    let live = true;
    void (async () => {
      const out: Record<string, string[]> = {};
      for (const [group, files] of groups) {
        const found = new Set<string>();
        for (const f of files) for (const n of await familiesOf(await target.read(f.path))) found.add(n);
        out[group] = [...found];
        if (live) setNames({ ...out });
      }
    })().catch((e) => { if (live) setStatus({ text: message(e), error: true }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, signature]);

  const needle = q.trim().toLowerCase();
  const results = useMemo(() => (catalog.index?.entries ?? []).filter((e) =>
    (!needle || e.family.toLowerCase().includes(needle) || e.designer.toLowerCase().includes(needle))
    && (!category || e.category === category)
    && (!vietnamese || e.subsets.includes("vietnamese"))), [catalog.index, needle, category, vietnamese]);
  useEffect(() => setLimit(PAGE), [needle, category, vietnamese]);

  /** Runs one action on one family, with progress on its row and the outcome at the top. */
  const act = async (key: string, job: (progress: (n: number) => void) => Promise<string | void>) => {
    setBusy((b) => ({ ...b, [key]: 0 })); setStatus(null);
    try {
      const done = await job((n) => setBusy((b) => ({ ...b, [key]: n })));
      if (done) setStatus({ text: done });
    } catch (e) { setStatus({ text: t("fonts.failed", { name: key, message: message(e) }), error: true }); }
    finally { setBusy((b) => { const { [key]: _, ...rest } = b; return rest; }); }
  };
  const ensureDownloaded = async (e: FontEntry, progress: (n: number) => void): Promise<LibraryFont> =>
    (await getFont(e.family)) ?? putFont(e.family, await downloadFamily(catalog.index!, e, progress));
  const addToProject = async (family: string, files: FontData[]) =>
    (await target!.add(toProject(family, files))) ? t("fonts.added", { name: family }) : undefined;

  /** Font files from this device: kept in the library, and added to the project when asked from its tab. */
  const importFiles = (picked: File[]) => act(t("fonts.importing"), async () => {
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
      if (pickToProject.current && target && !(await target.add(toProject(family, files)))) return;
    }
    if (rejected.length) throw new Error(t("fonts.notFonts", { names: rejected.join(", ") }));
    return t(pickToProject.current ? "fonts.added" : "fonts.imported", { name: [...found.keys()].join(", ") });
  });
  const pick = (project: boolean) => { pickToProject.current = project; picker.current?.click(); };

  const addButton = (family: string, run: () => void) => {
    if (busy[family] !== undefined) return <Button disabled aria-live="polite"><Loader2 size={15} className="animate-spin" />{Math.round(busy[family] * 100)}%</Button>;
    if (!target) return null;
    if (inProject(family)) return <span className="inline-flex items-center gap-1.5 text-sm font-medium text-accent"><Check size={15} />{t("fonts.inProject")}</span>;
    return <Button variant="primary" aria-label={`${t("fonts.add")}: ${family}`} onClick={run}>{t("fonts.add")}</Button>;
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-3 border-b border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented<Tab> label={t("fonts.title")} value={tab} onChange={(v) => { setTab(v); setOpen(""); }} options={[
            { value: "browse", label: t("fonts.tabs.browse") },
            { value: "library", label: `${t("fonts.tabs.library")} (${library.length})` },
            { value: "project", label: `${t("fonts.tabs.project")} (${groups.size})` },
          ]} />
          {tab !== "browse" && <Button disabled={tab === "project" && !target} onClick={() => pick(tab === "project")}><Upload size={15} />{t("fonts.importFiles")}</Button>}
        </div>
        {tab === "browse" && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48 flex-1">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("fonts.search")} aria-label={t("fonts.search")}
                className="w-full rounded-md border border-line bg-bg py-2 pl-9 pr-3 text-sm placeholder:text-muted" />
            </div>
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("fonts.category")} className="rounded-md border border-line bg-bg px-2 py-2 text-sm">
              <option value="">{t("fonts.categories.ALL")}</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{t(`fonts.categories.${c}`)}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={vietnamese} onChange={(e) => setVietnamese(e.target.checked)} />{t("fonts.vietnamese")}</label>
          </div>
        )}
        {status && <p role={status.error ? "alert" : "status"} className={`break-words text-sm ${status.error ? "text-danger" : "text-muted"}`}>{status.text}</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === "browse" && (!catalog.index ? (
          <Empty>
            {catalog.error ? t("fonts.catalogFailed", { message: catalog.error }) : t("fonts.catalogLoading")}
            {catalog.error && <Button className="mx-auto mt-4 flex" onClick={() => void refreshFontCatalog()}><RefreshCw size={15} />{t("fonts.retry")}</Button>}
          </Empty>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted">{t("fonts.count", { count: results.length })}</p>
            {results.length === 0 ? <Empty>{t("fonts.noMatch")}</Empty> : (
              <ul className={list}>
                {results.slice(0, limit).map((e) => (
                  <Row key={e.family} title={e.family} open={open === e.family} onToggle={() => setOpen(open === e.family ? "" : e.family)}
                    meta={[e.designer, t(`fonts.categories.${(CATEGORIES as readonly string[]).includes(e.category) ? e.category as typeof CATEGORIES[number] : "ALL"}`), e.files.some((f) => f.variable) ? t("fonts.variable") : t("fonts.styles", { count: e.files.length }), formatBytes(e.files.reduce((n, f) => n + f.size, 0)), e.license].filter(Boolean).join(", ")}
                    actions={<>
                      {!library.some((l) => l.family === e.family) && busy[e.family] === undefined
                        && <Button aria-label={`${t("fonts.download")}: ${e.family}`} onClick={() => void act(e.family, async (p) => { await ensureDownloaded(e, p); return t("fonts.imported", { name: e.family }); })}>{t("fonts.download")}</Button>}
                      {addButton(e.family, () => void act(e.family, async (p) => addToProject(e.family, (await ensureDownloaded(e, p)).files)))}
                    </>}>
                    {open === e.family && <Preview vietnamese={e.subsets.includes("vietnamese")}
                      load={async () => fetchVerified(catalog.index!.bases, regular(e.files))} />}
                  </Row>
                ))}
              </ul>
            )}
            {results.length > limit && <Button className="mx-auto mt-4 flex" onClick={() => setLimit(limit + PAGE)}>{t("fonts.more")}</Button>}
          </>
        ))}

        {tab === "library" && (library.length === 0 ? <Empty>{t("fonts.libraryEmpty")}</Empty> : (
          <ul className={list}>
            {library.map((f) => (
              <Row key={f.family} title={f.family} meta={[t("fonts.fileCount", { count: f.files.filter((x) => isFontFile(x.name)).length }), formatBytes(f.size)].join(", ")}
                open={open === f.family} onToggle={() => setOpen(open === f.family ? "" : f.family)}
                actions={<>
                  {f.local && <Badge>{t("fonts.local")}</Badge>}
                  {addButton(f.family, () => void act(f.family, () => addToProject(f.family, f.files)))}
                  <Button aria-label={`${t("fonts.removeDevice")}: ${f.family}`} onClick={() => void act(f.family, () => removeFont(f.family))}>{t("fonts.removeDevice")}</Button>
                </>}>
                {open === f.family && <Preview vietnamese load={async () => (f.files.find((x) => /regular/i.test(x.name)) ?? f.files.find((x) => isFontFile(x.name))!).data} />}
              </Row>
            ))}
          </ul>
        ))}

        {tab === "project" && (!target ? <Empty>{t("fonts.noProject")}</Empty> : groups.size === 0 ? <Empty>{t("fonts.projectEmpty", { dir: PROJECT_FONTS })}</Empty> : (
          <ul className={list}>
            {[...groups].map(([group, files]) => (
              <Row key={group} title={names[group]?.join(", ") || group.slice(PROJECT_FONTS.length + 1)}
                meta={[group, t("fonts.fileCount", { count: files.length }), formatBytes(files.reduce((n, f) => n + f.size, 0))].join(", ")}
                actions={<Button aria-label={`${t("fonts.remove")}: ${group}`} onClick={() => setRemoving(group)}>{t("fonts.remove")}</Button>}>
                {names[group]?.length === 0 && <p className="text-sm text-danger">{t("fonts.unreadable")}</p>}
                {names[group]?.map((name) => (
                  <div key={name} className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 break-all rounded bg-sunken px-2 py-1 text-xs">{fontRule(name)}</code>
                    <Button onClick={() => void navigator.clipboard?.writeText(fontRule(name)).then(() => setStatus({ text: t("fonts.copied") }))}>{t("fonts.copy")}</Button>
                    {target.insert && <Button variant="primary" onClick={() => target.insert!(name)}>{t("fonts.insert")}</Button>}
                  </div>
                ))}
              </Row>
            ))}
          </ul>
        ))}
      </div>

      <input ref={picker} type="file" accept=".ttf,.otf,.ttc,.otc" multiple hidden onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void importFiles(files); }} />
      {removing && (
        <Dialog title={t("fonts.removeTitle")} onClose={() => setRemoving("")} footer={<>
          <Button variant="ghost" onClick={() => setRemoving("")}>{t("common.cancel")}</Button>
          <Button variant="danger" onClick={() => { const g = removing; setRemoving(""); void act(g, () => target!.remove(g)); }}>{t("fonts.remove")}</Button>
        </>}>
          <p className="break-words text-sm text-muted">{t("fonts.removeBody", { path: removing })}</p>
        </Dialog>
      )}
    </div>
  );
}
