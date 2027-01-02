/** The font manager as a page of its own (#/fonts), like the package manager. It writes into the chosen project on disk. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { useIsMobile } from "../storage/settings";
import { lastOutsideRoute, leavePackages } from "../router";
import { listProjects, touchProject, type Project } from "../storage/db";
import { listFiles, listTree, readFile, removeEntry, writeFile, type FileEntry } from "../project/fs";
import { openSync, type SyncMessage } from "../project/sync";
import { resolveConflicts, type Ask, type Conflict } from "../project/conflicts";
import { isProjectFont } from "../fonts/paths";
import { changedFiles, type FontTarget, type ProjectFile } from "../fonts/project";
import { TopBar } from "../components/TopBar";
import { AppRail } from "../components/AppRail";
import { BrandNavigation } from "../components/ui";
import { SettingsDialog } from "../components/SettingsDialog";
import { ConflictDialog } from "../components/ConflictDialog";
import { FontManager } from "../components/fonts/FontManager";
import { refreshFontCatalog } from "../fonts/catalog";

type Answer = Awaited<ReturnType<Ask>>;

export default function Fonts() {
  const { t } = useI18n();
  const mobile = useIsMobile();
  const [projects, setProjects] = useState<Project[]>([]);
  const [id, setId] = useState(() => /^\/project\/([\w-]+)$/.exec(lastOutsideRoute())?.[1] ?? "");
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [conflict, setConflict] = useState<(Conflict & { done: (a: Answer) => void }) | null>(null);
  const pending = useRef<((a: Answer) => void) | null>(null);
  useEffect(() => () => pending.current?.(null), []);
  useEffect(() => { void listProjects().then((p) => setProjects([...p].sort((a, b) => b.updatedAt - a.updatedAt))); }, []);

  const refresh = useCallback(async () => { setFiles(id ? (await listFiles(id)).filter((f) => isProjectFont(f.path)) : []); }, [id]);
  useEffect(() => { setFiles([]); void refresh(); }, [refresh]);

  /** Other tabs that have this project open load the change into their compiler straight away. */
  const post = (messages: SyncMessage[]) => {
    const channel = openSync(id);
    messages.forEach((m) => channel?.postMessage(m));
    channel?.close();
  };
  const ask: Ask = (c) => new Promise((resolve) => {
    const done = (a: Answer) => { pending.current = null; setConflict(null); resolve(a); };
    pending.current = done;
    setConflict({ ...c, done });
  });

  const target: FontTarget | null = projects.some((p) => p.id === id) ? {
    files,
    read: (path) => readFile(id, path),
    add: async (incoming: ProjectFile[]) => {
      const tree = await listTree(id);
      const existing = new Set(tree.files.map((f) => f.path));
      const fresh = await changedFiles(incoming, existing, (p) => readFile(id, p));
      const targets = await resolveConflicts(fresh.map((f) => ({ path: f.path, kind: "file" as const })), existing, new Set(tree.dirs), ask);
      if (!targets) return false;
      const messages: SyncMessage[] = [];
      for (const [i, f] of fresh.entries()) {
        const path = targets[i];
        if (!path) continue;
        await writeFile(id, path, f.data);
        messages.push({ type: "file", path, data: f.data });
      }
      post(messages);
      await touchProject(id);
      await refresh();
      return true;
    },
    remove: async (path) => {
      await removeEntry(id, path);
      post([{ type: "remove", path }]);
      await touchProject(id);
      await refresh();
    },
  } : null;

  return (
    <div className="flex h-full flex-col">
      <TopBar compact={mobile} menus={[{ label: t("fonts.title"), items: [{ label: t("fonts.refresh"), onClick: () => void refreshFontCatalog() }, "sep", { label: t("store.menu.back"), onClick: leavePackages }] }]}
        leading={<BrandNavigation mode="back" label={t("store.menu.back")} onClick={leavePackages} />}
        center={mobile ? <span className="text-fg">{t("fonts.title")}</span> : <>{t("app.name")} <span className="mx-1">›</span> <span className="text-fg">{t("fonts.title")}</span></>}
        right={<label className="flex items-center gap-2 text-sm text-muted">
          {!mobile && t("fonts.project")}
          <select aria-label={t("fonts.project")} value={target ? id : ""} onChange={(e) => setId(e.target.value)} className={`${mobile ? "max-w-28" : "max-w-40"} rounded-md border border-line bg-surface px-2 py-1 text-fg`}>
            <option value="">{t("fonts.chooseProject")}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>} />
      <div className="flex min-h-0 flex-1">
        <AppRail current="fonts" onSettings={() => setSettingsOpen(true)} />
        <main className="min-w-0 flex-1"><div className="mx-auto h-full max-w-5xl"><FontManager key={id} target={target} /></div></main>
      </div>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {conflict && <ConflictDialog conflict={conflict} onAnswer={conflict.done} />}
    </div>
  );
}
