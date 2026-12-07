import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { undo, redo } from "@codemirror/commands";
import { gotoLine as cmGotoLine, openSearchPanel } from "@codemirror/search";
import { AtSign, ArrowLeft, Bold, Code, FolderTree, HelpCircle, Heading, Italic, List, ListOrdered, ListTree, Minus, Plus, Search, Settings, Sigma, Sparkles, Underline } from "lucide-react";
import { useI18n } from "../i18n";
import { useSettings } from "../storage/settings";
import { getProject, touchProject, type Project } from "../storage/db";
import { DEFAULT_MAIN_FILE, exists, isImageFile, isTextFile, listFiles, readFile, removeEntry, renameFile, writeFile, type FileEntry } from "../project/fs";
import { getCompiler } from "../compiler/client";
import type { Diagnostic, FileData, MissingPackageInfo } from "../compiler/protocol";
import { artifactToSvg, PreviewController } from "../preview/controller";
import { CodeEditor, type CodeEditorHandle } from "../editor/CodeEditor";
import { gotoLine, insertAtCursor, toggleLinePrefix, wrapSelection } from "../editor/commands";
import { FilesPanel, OutlinePanel, ProblemsPanel, SearchPanel } from "../editor/panels";
import { MenuBar, type Menu } from "../components/MenuBar";
import { Dialog } from "../components/Dialog";
import { SettingsDialog } from "../components/SettingsDialog";
import { Button, Logo } from "../components/ui";
import { navigate } from "../router";

const dec = new TextDecoder();
type PanelId = "files" | "search" | "outline" | "improve";
type Layout = "both" | "editor" | "preview";

function useIsDark() {
  const { theme } = useSettings();
  const [sys, setSys] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const m = matchMedia("(prefers-color-scheme: dark)");
    const f = () => setSys(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return theme === "dark" || (theme === "system" && sys);
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

type Dlg =
  | { kind: "prompt"; title: string; initial: string; onSubmit: (v: string) => void }
  | { kind: "confirm"; title: string; onOk: () => void }
  | { kind: "settings" }
  | null;

export default function EditorPage({ id }: { id: string }) {
  const { t } = useI18n();
  const dark = useIsDark();

  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [active, setActive] = useState(DEFAULT_MAIN_FILE);
  const [main, setMain] = useState(DEFAULT_MAIN_FILE);
  const [engine, setEngine] = useState<"loading" | "ready" | "error">("loading");
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<{ compiling: boolean; ms?: number; failed?: boolean; error?: string }>({ compiling: false });
  const [diags, setDiags] = useState<Diagnostic[]>([]);
  const [missing, setMissing] = useState<MissingPackageInfo[]>([]);
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<PanelId | null>("files");
  const [layout, setLayout] = useState<Layout>("both");
  const [split, setSplit] = useState(0.5);
  const [zoom, setZoom] = useState(1);
  const [wrap, setWrap] = useState(true);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [rev, setRev] = useState(0);
  const [retry, setRetry] = useState(0);
  const [gen, setGen] = useState(0);

  const contents = useRef(new Map<string, FileData>());
  const dirty = useRef(new Set<string>());
  const editor = useRef<CodeEditorHandle>(null);
  const pageHost = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const ctrl = useRef<PreviewController | null>(null);
  const timers = useRef<{ compile?: number; save?: number }>({});
  const upload = useRef<HTMLInputElement>(null);
  const pendingJump = useRef<{ line: number; col: number } | null>(null);
  const activeRef = useRef(active); activeRef.current = active;
  const mainRef = useRef(main); mainRef.current = main;

  /* ---------- load project + start engine ---------- */
  useEffect(() => {
    let cancelled = false;
    setEngine("loading");
    (async () => {
      const p = await getProject(id);
      if (cancelled) return;
      if (!p) { setProject(null); return; }
      const list = await listFiles(id);
      const map = new Map<string, FileData>();
      for (const f of list) {
        const bytes = await readFile(id, f.path);
        map.set(f.path, isTextFile(f.path) ? dec.decode(bytes) : bytes);
      }
      if (cancelled) return;
      contents.current = map;
      const first = list.find((f) => f.path === DEFAULT_MAIN_FILE)?.path ?? list.find((f) => f.path.endsWith(".typ"))?.path ?? DEFAULT_MAIN_FILE;
      setFiles(list); setMain(first); setActive(first); setProject(p);

      const { client, ready } = getCompiler();
      client.onProgress = setProgress;
      await ready;
      await client.reset(Object.fromEntries(map));
      if (!cancelled) setEngine("ready");
    })().catch(() => { if (!cancelled) setEngine("error"); });
    return () => { cancelled = true; };
  }, [id, retry]);

  /* ---------- saving ---------- */
  const flush = useCallback(async () => {
    window.clearTimeout(timers.current.save);
    const paths = [...dirty.current];
    dirty.current.clear();
    for (const p of paths) {
      const d = contents.current.get(p);
      if (d !== undefined) await writeFile(id, p, d as Uint8Array | string);
    }
    if (paths.length) await touchProject(id);
  }, [id]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void flush(); };
    addEventListener("visibilitychange", onHide);
    addEventListener("beforeunload", flush);
    return () => { removeEventListener("visibilitychange", onHide); removeEventListener("beforeunload", flush); void flush(); };
  }, [flush]);

  /* ---------- compiling ---------- */
  const run = useCallback(async (full = false): Promise<void> => {
    const c = ctrl.current;
    const m = mainRef.current;
    if (!c || !contents.current.has(m)) return;
    setStatus((s) => ({ ...s, compiling: true }));
    try {
      const r = await getCompiler().client.compile(m, full || !c.mounted);
      if (r.superseded || ctrl.current !== c) return;
      setDiags(r.diagnostics);
      setMissing(r.missing);
      if (r.downloaded.length) setNotice(t("editor.status.downloaded", { count: r.downloaded.length }));
      if (r.delta && !(await c.apply(r.mode, r.delta))) return run(true);
      setStatus({ compiling: false, ms: r.ms, failed: r.hasError });
    } catch (e) {
      setStatus({ compiling: false, failed: true, error: e instanceof Error ? e.message : String(e) });
    }
  }, [t]);

  const scheduleCompile = useCallback(() => {
    window.clearTimeout(timers.current.compile);
    timers.current.compile = window.setTimeout(() => { setRev((r) => r + 1); void run(); }, 150);
  }, [run]);

  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  // (Re)create the preview when the engine or the main file changes, then do a full compile.
  useEffect(() => {
    if (engine !== "ready" || !pageHost.current) return;
    const c = new PreviewController(pageHost.current, zoomRef.current);
    ctrl.current = c;
    void run(true);
    return () => { c.dispose(); if (ctrl.current === c) ctrl.current = null; };
  }, [engine, main, run]);
  useEffect(() => { ctrl.current?.setZoom(zoom); }, [zoom]);

  /* ---------- file operations ---------- */
  const putFile = useCallback(async (path: string, data: FileData) => {
    contents.current.set(path, data);
    await writeFile(id, path, data as Uint8Array | string);
    setFiles((fs) => fs.some((f) => f.path === path) ? fs : [...fs, { path, size: 0 }].sort((a, b) => a.path.localeCompare(b.path)));
    void getCompiler().client.setFile(path, data);
  }, [id]);

  const onEdit = useCallback((text: string) => {
    const path = activeRef.current;
    contents.current.set(path, text);
    dirty.current.add(path);
    void getCompiler().client.setFile(path, text);
    scheduleCompile();
    window.clearTimeout(timers.current.save);
    timers.current.save = window.setTimeout(() => void flush(), 600);
  }, [flush, scheduleCompile]);

  const openFile = (path: string, line?: number, col = 0) => {
    pendingJump.current = line ? { line, col } : null;
    setActive(path);
    if (path === activeRef.current) applyJump();
  };
  const applyJump = () => {
    const j = pendingJump.current, v = editor.current?.view();
    if (j && v) { gotoLine(v, j.line, j.col); pendingJump.current = null; }
  };
  useEffect(applyJump, [active]);

  const newFile = (name: string) => {
    const path = name.trim().replace(/^\/+/, "");
    if (!path) return;
    if (contents.current.has(path)) { setNotice(t("editor.file.exists", { name: path })); return; }
    void putFile(path, isTextFile(path) ? "" : new Uint8Array()).then(() => setActive(path));
  };

  const doDelete = async (path: string) => {
    contents.current.delete(path);
    dirty.current.delete(path);
    await removeEntry(id, path);
    void getCompiler().client.removeFile(path);
    const rest = (await listFiles(id));
    setFiles(rest);
    const fallback = rest.find((f) => f.path.endsWith(".typ"))?.path ?? rest[0]?.path ?? DEFAULT_MAIN_FILE;
    if (activeRef.current === path) setActive(fallback);
    if (mainRef.current === path) setMain(fallback); else scheduleCompile();
  };

  const doRename = async (from: string, to: string) => {
    const next = to.trim().replace(/^\/+/, "");
    if (!next || next === from) return;
    if (await exists(id, next)) { setNotice(t("editor.file.exists", { name: next })); return; }
    await flush();
    await renameFile(id, from, next);
    const data = contents.current.get(from)!;
    contents.current.delete(from); contents.current.set(next, data);
    const { client } = getCompiler();
    void client.removeFile(from); void client.setFile(next, data);
    setFiles(await listFiles(id));
    if (activeRef.current === from) setActive(next);
    if (mainRef.current === from) setMain(next); else scheduleCompile();
  };

  const onUpload = async (list: FileList | null) => {
    for (const f of Array.from(list ?? [])) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      await putFile(f.name, isTextFile(f.name) ? dec.decode(bytes) : bytes);
    }
    scheduleCompile();
  };

  const replaceAll = (changes: [string, string][]) => {
    for (const [path, text] of changes) {
      contents.current.set(path, text);
      void putFile(path, text);
    }
    if (changes.some(([p]) => p === activeRef.current)) setGen((g) => g + 1); // reload editor text
    scheduleCompile();
  };

  /* ---------- export ---------- */
  const fail = (e: unknown) => setNotice(t("editor.status.exportFailed", { message: e instanceof Error ? e.message : String(e) }));
  const baseName = project?.name ?? "document";
  const exportPdf = async () => {
    try { await flush(); download(new Blob([(await getCompiler().client.pdf(main)) as BlobPart], { type: "application/pdf" }), `${baseName}.pdf`); } catch (e) { fail(e); }
  };
  const exportSvg = async () => {
    try { await flush(); download(new Blob([await artifactToSvg(await getCompiler().client.vector(main))], { type: "image/svg+xml" }), `${baseName}.svg`); } catch (e) { fail(e); }
  };
  const exportPng = async () => {
    try {
      await flush();
      const svg = await artifactToSvg(await getCompiler().client.vector(main));
      const head = /<svg[^>]*>/.exec(svg)?.[0] ?? "";
      const w = parseFloat(/\swidth="([\d.]+)/.exec(head)?.[1] ?? "0"), h = parseFloat(/\sheight="([\d.]+)/.exec(head)?.[1] ?? "0");
      if (!w || !h) throw new Error("empty document");
      // The invisible text layer (foreignObject) taints the canvas and the embedded script is not valid XML.
      let clean = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>|<script[\s\S]*?<\/script>/g, "");
      // A standalone image needs explicit namespaces; inline SVG does not.
      if (!/xmlns=/.test(head)) clean = clean.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
      if (!/xmlns:xlink=/.test(head)) clean = clean.replace("<svg", '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
      const url = URL.createObjectURL(new Blob([clean], { type: "image/svg+xml" }));
      const img = new Image();
      await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("render")); img.src = url; });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * 2); canvas.height = Math.round(h * 2);
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height); g.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => b && download(b, `${baseName}.png`), "image/png");
    } catch (e) { fail(e); }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (e.shiftKey) void exportPdf(); else void flush(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  /* ---------- derived ---------- */
  const activeData = contents.current.get(active);
  const activeText = typeof activeData === "string" ? activeData : "";
  const imageUrl = useMemo(
    () => (activeData instanceof Uint8Array && isImageFile(active) ? URL.createObjectURL(new Blob([activeData as BlobPart], { type: active.endsWith(".svg") ? "image/svg+xml" : undefined })) : null),
    [active, activeData],
  );
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);
  const myDiags = useMemo(() => diags.filter((d) => !d.package && d.path.replace(/^\//, "") === active), [diags, active]);
  const errorCount = diags.filter((d) => d.severity === "error").length;
  const warnCount = diags.filter((d) => d.severity === "warning").length;
  const texts = useCallback((): [string, string][] => [...contents.current].filter((e): e is [string, string] => typeof e[1] === "string"), []);
  const view = () => editor.current?.view() ?? null;

  /* ---------- menus ---------- */
  const menus: Menu[] = [
    { label: t("editor.menu.file"), items: [
      { label: t("editor.file.newFile"), shortcut: "Shift-Ctrl-N", onClick: () => setDlg({ kind: "prompt", title: t("editor.file.newFilePrompt"), initial: "", onSubmit: newFile }) },
      { label: t("editor.file.upload"), onClick: () => upload.current?.click() },
      { label: t("editor.file.rename"), onClick: () => setDlg({ kind: "prompt", title: t("editor.file.renamePrompt"), initial: active, onSubmit: (v) => void doRename(active, v) }) },
      { label: t("editor.file.delete"), onClick: () => setDlg({ kind: "confirm", title: t("editor.file.deleteConfirm", { name: active }), onOk: () => void doDelete(active) }) },
      "sep",
      { label: t("editor.file.exportPdf"), shortcut: "Shift-Ctrl-S", onClick: () => void exportPdf() },
      { label: t("editor.file.exportSvg"), onClick: () => void exportSvg() },
      { label: t("editor.file.exportPng"), onClick: () => void exportPng() },
    ] },
    { label: t("editor.menu.edit"), items: [
      { label: t("editor.edit.undo"), shortcut: "Ctrl-Z", onClick: () => { const v = view(); if (v) undo(v); } },
      { label: t("editor.edit.redo"), shortcut: "Shift-Ctrl-Z", onClick: () => { const v = view(); if (v) redo(v); } },
      "sep",
      { label: t("editor.edit.find"), shortcut: "Ctrl-F", onClick: () => { const v = view(); if (v) openSearchPanel(v); } },
      { label: t("editor.edit.findInProject"), onClick: () => setPanel("search") },
      { label: t("editor.edit.goToLine"), shortcut: "Ctrl-G", onClick: () => { const v = view(); if (v) cmGotoLine(v); } },
    ] },
    { label: t("editor.menu.view"), items: [
      { label: t("editor.view.filesPanel"), checked: panel === "files", onClick: () => setPanel(panel === "files" ? null : "files") },
      { label: t("editor.view.searchPanel"), checked: panel === "search", onClick: () => setPanel(panel === "search" ? null : "search") },
      { label: t("editor.view.outlinePanel"), checked: panel === "outline", onClick: () => setPanel(panel === "outline" ? null : "outline") },
      { label: t("editor.view.improvePanel"), checked: panel === "improve", onClick: () => setPanel(panel === "improve" ? null : "improve") },
      "sep",
      { label: t("editor.view.wrap"), checked: wrap, onClick: () => setWrap(!wrap) },
      "sep",
      { label: t("editor.view.editorOnly"), checked: layout === "editor", onClick: () => setLayout("editor") },
      { label: t("editor.view.previewOnly"), checked: layout === "preview", onClick: () => setLayout("preview") },
      { label: t("editor.view.both"), checked: layout === "both", onClick: () => setLayout("both") },
      "sep",
      { label: t("editor.view.zoomIn"), shortcut: "Ctrl-+", onClick: () => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2))) },
      { label: t("editor.view.zoomOut"), shortcut: "Ctrl--", onClick: () => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2))) },
    ] },
    { label: t("editor.menu.help"), items: [
      { label: t("editor.help.docs"), onClick: () => window.open("https://typst.app/docs", "_blank", "noopener") },
      { label: t("editor.help.about"), onClick: () => setDlg({ kind: "settings" }) },
    ] },
  ];
  const exportMenu: Menu = { label: t("editor.file.export"), items: menus[0].items.slice(5) as Menu["items"] };

  /* ---------- resizer ---------- */
  const startDrag = (e: React.PointerEvent) => {
    const el = body.current!, box = el.getBoundingClientRect();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setSplit(Math.min(0.8, Math.max(0.2, (ev.clientX - box.left) / box.width)));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); ctrl.current?.viewportChanged(); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  };

  /* ---------- render ---------- */
  if (project === null) {
    return (
      <main className="flex h-full flex-col items-center justify-center gap-3">
        <p>{t("project.notFound")}</p>
        <Button onClick={() => navigate("/")}><ArrowLeft size={16} /> {t("project.backToDashboard")}</Button>
      </main>
    );
  }

  const rail = (pid: PanelId, label: string, icon: React.ReactNode, badge?: number) => (
    <button title={label} aria-label={label} aria-pressed={panel === pid} onClick={() => setPanel(panel === pid ? null : pid)}
      className={`relative flex size-10 items-center justify-center rounded-md ${panel === pid ? "bg-sunken text-accent" : "text-muted hover:bg-sunken hover:text-fg"}`}>
      {icon}
      {!!badge && <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 text-white">{badge}</span>}
    </button>
  );
  const tool = (label: string, onClick: () => void, icon: React.ReactNode) => (
    <button key={label} title={label} aria-label={label} onClick={onClick} disabled={engine === "error" || typeof activeData !== "string"} className="rounded p-1.5 text-muted hover:bg-sunken hover:text-fg disabled:opacity-40">{icon}</button>
  );
  const showEditor = layout !== "preview", showPreview = layout !== "editor";

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-surface px-2">
        <button onClick={() => navigate("/")} title={t("editor.back")} aria-label={t("editor.back")} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-sunken"><Logo size={22} /><ArrowLeft size={14} className="text-muted" /></button>
        <MenuBar menus={menus} />
        <div className="min-w-0 flex-1 truncate text-center text-sm text-muted">{project?.name} <span className="mx-1">›</span> <span className="text-fg">{active}</span></div>
        <div className="text-xs text-muted" aria-live="polite">
          {status.compiling ? t("editor.status.compiling") : status.failed ? t("editor.status.failed") : status.ms !== undefined ? t("editor.status.compiled", { ms: status.ms }) : ""}
        </div>
        <MenuBar menus={[exportMenu]} />
      </header>

      <div className="flex min-h-0 flex-1">
        <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-surface py-2" aria-label="Panels">
          {rail("files", t("editor.panels.files"), <FolderTree size={19} />)}
          {rail("search", t("editor.panels.search"), <Search size={19} />)}
          {rail("outline", t("editor.panels.outline"), <ListTree size={19} />)}
          {rail("improve", t("editor.panels.improve"), <Sparkles size={19} />, errorCount + missing.length)}
          <div className="mt-auto flex flex-col gap-1">
            <button title={t("nav.settings")} aria-label={t("nav.settings")} onClick={() => setDlg({ kind: "settings" })} className="flex size-10 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-fg"><Settings size={19} /></button>
            <a title={t("nav.help")} aria-label={t("nav.help")} href="https://typst.app/docs" target="_blank" rel="noreferrer" className="flex size-10 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-fg"><HelpCircle size={19} /></a>
          </div>
        </nav>

        {panel && (
          <aside className="w-64 shrink-0 border-r border-line bg-surface">
            {panel === "files" && <FilesPanel files={files} active={active} main={main} onOpen={(p) => openFile(p)} onSetMain={setMain}
              onNew={() => setDlg({ kind: "prompt", title: t("editor.file.newFilePrompt"), initial: "", onSubmit: newFile })} onUpload={() => upload.current?.click()}
              onRename={(p) => setDlg({ kind: "prompt", title: t("editor.file.renamePrompt"), initial: p, onSubmit: (v) => void doRename(p, v) })}
              onDelete={(p) => setDlg({ kind: "confirm", title: t("editor.file.deleteConfirm", { name: p }), onOk: () => void doDelete(p) })} />}
            {panel === "search" && <SearchPanel texts={texts} rev={rev} onOpen={openFile} onReplaceAll={replaceAll} />}
            {panel === "outline" && <OutlinePanel text={activeText} onJump={(l) => openFile(active, l)} />}
            {panel === "improve" && <ProblemsPanel diagnostics={diags} missing={missing} onOpen={openFile} />}
          </aside>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-line bg-surface px-2" role="toolbar" aria-label="Formatting">
            {tool(t("editor.toolbar.bold"), () => view() && wrapSelection(view()!, "*"), <Bold size={16} />)}
            {tool(t("editor.toolbar.italic"), () => view() && wrapSelection(view()!, "_"), <Italic size={16} />)}
            {tool(t("editor.toolbar.underline"), () => view() && wrapSelection(view()!, "#underline[", "]"), <Underline size={16} />)}
            <span className="mx-1 h-5 w-px bg-line" />
            {tool(t("editor.toolbar.heading"), () => view() && toggleLinePrefix(view()!, "= "), <Heading size={16} />)}
            {tool(t("editor.toolbar.bullets"), () => view() && toggleLinePrefix(view()!, "- "), <List size={16} />)}
            {tool(t("editor.toolbar.numbers"), () => view() && toggleLinePrefix(view()!, "+ "), <ListOrdered size={16} />)}
            <span className="mx-1 h-5 w-px bg-line" />
            {tool(t("editor.toolbar.math"), () => view() && wrapSelection(view()!, "$"), <Sigma size={16} />)}
            {tool(t("editor.toolbar.code"), () => view() && wrapSelection(view()!, "`"), <Code size={16} />)}
            {tool(t("editor.toolbar.reference"), () => view() && insertAtCursor(view()!, "@"), <AtSign size={16} />)}
            <div className="ml-auto flex items-center gap-1 text-xs text-muted">
              {errorCount > 0 && <span className="text-danger">{t("editor.status.errors", { count: errorCount })}</span>}
              {warnCount > 0 && <span>{t("editor.status.warnings", { count: warnCount })}</span>}
              <button aria-label={t("editor.view.zoomOut")} title={t("editor.view.zoomOut")} onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} className="rounded p-1.5 hover:bg-sunken hover:text-fg"><Minus size={14} /></button>
              <span className="w-10 text-center" aria-label={t("editor.zoom")}>{Math.round(zoom * 100)}%</span>
              <button aria-label={t("editor.view.zoomIn")} title={t("editor.view.zoomIn")} onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))} className="rounded p-1.5 hover:bg-sunken hover:text-fg"><Plus size={14} /></button>
            </div>
          </div>

          {notice && (
            <div role="status" className="flex items-center justify-between gap-3 border-b border-line bg-sunken px-3 py-1.5 text-sm">
              <span>{notice}</span><button onClick={() => setNotice("")} className="text-muted hover:text-fg">{t("common.close")}</button>
            </div>
          )}

          <div ref={body} className="flex min-h-0 flex-1">
            <section aria-label="Source" className={`min-w-0 ${showEditor ? "" : "hidden"}`} style={{ width: showPreview ? `${split * 100}%` : "100%" }}>
              {imageUrl ? <div className="flex h-full items-center justify-center overflow-auto bg-sunken p-4"><img src={imageUrl} alt={active} className="max-h-full max-w-full" /></div>
                : typeof activeData === "string" ? <CodeEditor ref={editor} docKey={`${id}:${active}:${gen}`} initial={activeText} dark={dark} wrap={wrap} diagnostics={myDiags} onChange={onEdit} />
                : <p className="p-4 text-sm text-muted">{t("editor.status.binary")}</p>}
            </section>
            {showEditor && showPreview && (
              <div role="separator" aria-orientation="vertical" aria-label={t("editor.resize")} onPointerDown={startDrag} className="w-1.5 shrink-0 cursor-col-resize bg-line hover:bg-accent" />
            )}
            <section aria-label="Preview" className={`relative min-w-0 flex-1 ${showPreview ? "" : "hidden"}`}>
              <div className="h-full overflow-auto bg-sunken p-4" onScroll={() => ctrl.current?.viewportChanged()}>
                <div ref={pageHost} className="typst-preview" />
              </div>
              {!contents.current.has(main) && engine === "ready" && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">{t("editor.status.noMain")}</p>}
              {engine !== "ready" && (
                <div className="absolute inset-0 flex items-center justify-center bg-sunken/90 p-6 text-center">
                  {engine === "error" ? (
                    <div><p className="mb-3">{t("editor.status.engineFailed")}</p><Button onClick={() => setRetry((n) => n + 1)}>{t("editor.status.retry")}</Button></div>
                  ) : (
                    <div className="w-64"><p className="font-medium">{t("editor.status.loadingEngine")}</p>
                      <div className="mt-3 h-1.5 rounded-full bg-line"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
                      <p className="mt-3 text-xs text-muted">{t("editor.status.loadingHint")}</p></div>
                  )}
                </div>
              )}
              {status.error && <p role="alert" className="absolute inset-x-0 bottom-0 bg-danger px-3 py-1.5 text-sm text-white">{status.error}</p>}
            </section>
          </div>
        </main>
      </div>

      <input ref={upload} type="file" multiple hidden onChange={(e) => { void onUpload(e.target.files); e.target.value = ""; }} />

      {dlg?.kind === "settings" && <SettingsDialog onClose={() => setDlg(null)} />}
      {dlg?.kind === "confirm" && (
        <Dialog title={dlg.title} onClose={() => setDlg(null)} footer={<><Button variant="ghost" onClick={() => setDlg(null)}>{t("common.cancel")}</Button><Button variant="danger" onClick={() => { dlg.onOk(); setDlg(null); }}>{t("common.delete")}</Button></>}>
          <p className="text-sm text-muted">{t("project.deleteBody")}</p>
        </Dialog>
      )}
      {dlg?.kind === "prompt" && <PromptDialog {...dlg} onClose={() => setDlg(null)} />}
    </div>
  );
}

function PromptDialog({ title, initial, onSubmit, onClose }: { title: string; initial: string; onSubmit: (v: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [v, setV] = useState(initial);
  const go = () => { if (v.trim()) { onSubmit(v); onClose(); } };
  return (
    <Dialog title={title} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button><Button variant="primary" disabled={!v.trim()} onClick={go}>{t("common.save")}</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); go(); }}>
        <input autoFocus aria-label={title} value={v} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setV(e.target.value)} className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm" />
      </form>
    </Dialog>
  );
}
