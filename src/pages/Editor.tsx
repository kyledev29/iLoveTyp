import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { undo, redo } from "@codemirror/commands";
import { gotoLine as cmGotoLine, openSearchPanel } from "@codemirror/search";
import { AtSign, ArrowLeft, Bold, Bug, Code, Download, Eye, FolderTree, HelpCircle, Heading, Italic, List, ListOrdered, ListTree, Minus, Monitor, Pencil, Pin, Play, Plus, Search, Settings, Sigma, Smartphone, Underline, X } from "lucide-react";
import { useI18n } from "../i18n";
import { APP } from "../app-info";
import { updateSettings, useIsDark, useIsMobile, useSettings, type LayoutMode } from "../storage/settings";
import { getProject, touchProject, type Project } from "../storage/db";
import { DEFAULT_MAIN_FILE, createDir, isImageFile, isTextFile, listTree, moveEntry, readFile, removeEntry, writeFile, type FileEntry } from "../project/fs";
import { getCompiler } from "../compiler/client";
import type { Diagnostic, FileData, MissingPackageInfo } from "../compiler/protocol";
import { artifactToSvg, PreviewController } from "../preview/controller";
import { Presenter } from "../preview/Presenter";
import { CodeEditor, type CodeEditorHandle } from "../editor/CodeEditor";
import { gotoLine, insertAtCursor, toggleLinePrefix, wrapSelection } from "../editor/commands";
import { FileTree } from "../editor/FileTree";
import { OutlinePanel, type OutlineMemory } from "../editor/OutlinePanel";
import { ProblemsPanel, SearchPanel } from "../editor/panels";
import { DropdownButton, type Menu } from "../components/MenuBar";
import { TopBar } from "../components/TopBar";
import { Dialog } from "../components/Dialog";
import { SettingsDialog } from "../components/SettingsDialog";
import { Button, Logo } from "../components/ui";
import { navigate } from "../router";
import { cacheHealth, offlineSupported, useOfflineStatus, type CacheHealth } from "../offline/assets";

const dec = new TextDecoder();
type PanelId = "files" | "search" | "outline" | "improve";
type Layout = "both" | "editor" | "preview";
/** Mobile shows exactly one of these at a time. */
type MobileView = "editor" | "preview" | "sidebar";

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const under = (path: string, root: string) => path === root || path.startsWith(root + "/");

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

type Dlg =
  | { kind: "prompt"; title: string; initial: string; onSubmit: (v: string) => void }
  | { kind: "confirm"; title: string; body: string; onOk: () => void }
  | { kind: "settings" }
  | null;

export default function EditorPage({ id }: { id: string }) {
  const { t } = useI18n();
  const dark = useIsDark();
  const settings = useSettings();

  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [dirs, setDirs] = useState<string[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState("");
  const [pinned, setPinned] = useState<string | null>(null);
  const [lastTyp, setLastTyp] = useState(DEFAULT_MAIN_FILE);
  const [engine, setEngine] = useState<"loading" | "ready" | "error">("loading");
  const [progress, setProgress] = useState(0);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [engineHealth, setEngineHealth] = useState<CacheHealth | null>(null);
  const [status, setStatus] = useState<{ compiling: boolean; ms?: number; failed?: boolean; error?: string }>({ compiling: false });
  const [diags, setDiags] = useState<Diagnostic[]>([]);
  const [missing, setMissing] = useState<MissingPackageInfo[]>([]);
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<PanelId | null>("files");
  const [layout, setLayout] = useState<Layout>("both");
  const [split, setSplit] = useState(0.5);
  const [zoom, setZoom] = useState(settings.defaultZoom);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [rev, setRev] = useState(0);
  const [retry, setRetry] = useState(0);
  const [gen, setGen] = useState(0);
  const mobile = useIsMobile();
  const [mview, setMview] = useState<MobileView>("editor");
  const lastMain = useRef<"editor" | "preview">("editor");
  const [presenting, setPresenting] = useState<{ svg: SVGSVGElement; start: number } | null>(null);

  // The preview always shows the file you are editing; pinning fixes it to one entry file instead.
  const previewMain = pinned ?? lastTyp;

  const contents = useRef(new Map<string, FileData>());
  const dirty = useRef(new Set<string>());
  const editor = useRef<CodeEditorHandle>(null);
  const pageHost = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const ctrl = useRef<PreviewController | null>(null);
  const timers = useRef<{ compile?: number; save?: number; rev?: number }>({});
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadDir = useRef("");
  const pendingJump = useRef<{ line: number; col: number } | null>(null);
  const outlineMemory = useRef<OutlineMemory>(new Map());
  const activeRef = useRef(active); activeRef.current = active;
  const mainRef = useRef(previewMain); mainRef.current = previewMain;
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const mobileRef = useRef(mobile); mobileRef.current = mobile;
  useEffect(() => { if (mview !== "sidebar") lastMain.current = mview; }, [mview]);
  const pinKey = `ilovetyp.pin.${id}`;

  const refreshTree = useCallback(async () => {
    const tree = await listTree(id);
    setFiles(tree.files); setDirs(tree.dirs);
    return tree;
  }, [id]);

  /* ---------- load project + start engine ---------- */
  useEffect(() => {
    let cancelled = false;
    setEngine("loading");
    (async () => {
      const p = await getProject(id);
      if (cancelled) return;
      if (!p) { setProject(null); return; }
      const tree = await listTree(id);
      const map = new Map<string, FileData>();
      for (const f of tree.files) {
        const bytes = await readFile(id, f.path);
        map.set(f.path, isTextFile(f.path) ? dec.decode(bytes) : bytes);
      }
      if (cancelled) return;
      contents.current = map;
      const first = tree.files.find((f) => f.path === DEFAULT_MAIN_FILE)?.path ?? tree.files.find((f) => f.path.endsWith(".typ"))?.path ?? "";
      let pin: string | null = null;
      try { const v = localStorage.getItem(pinKey); if (v && map.has(v)) pin = v; } catch { /* ignore */ }
      setFiles(tree.files); setDirs(tree.dirs); setPinned(pin);
      setLastTyp(first); setTabs(first ? [first] : []); setActive(first); setProject(p);

      const { client, ready } = getCompiler();
      client.onProgress = setProgress;
      await ready;
      await client.reset(Object.fromEntries(map));
      if (!cancelled) { setEngineError(null); setEngine("ready"); }
    })().catch(async (e) => {
      if (cancelled) return;
      setEngineError(e instanceof Error ? e.message : String(e));
      // Distinguish "browser could not fetch the engine" from an incomplete offline cache,
      // so the user gets an actionable hint instead of a dead end.
      setEngineHealth(offlineSupported() ? await cacheHealth() : null);
      setEngine("error");
    });
    return () => { cancelled = true; };
  }, [id, retry, pinKey]);

  // When the offline download finishes while the engine is stuck in the error state,
  // start it once more automatically (this is how a repair after an interrupted download looks).
  const off = useOfflineStatus();
  const prevPhase = useRef(off.phase);
  useEffect(() => {
    if (off.phase === "ready" && prevPhase.current !== "ready" && engine === "error") setRetry((n) => n + 1);
    prevPhase.current = off.phase;
  }, [off.phase, engine]);

  useEffect(() => { if (active.endsWith(".typ")) setLastTyp(active); }, [active]);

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
    if (!c || !m || !contents.current.has(m)) return;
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
    timers.current.compile = window.setTimeout(() => void run(), settingsRef.current.compileDelay);
  }, [run]);

  const scheduleRev = () => {
    window.clearTimeout(timers.current.rev);
    timers.current.rev = window.setTimeout(() => setRev((r) => r + 1), 250);
  };

  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  // (Re)create the preview when the engine or the previewed file changes, then do a full compile.
  useEffect(() => {
    if (engine !== "ready" || !pageHost.current || !previewMain) return;
    const c = new PreviewController(pageHost.current, zoomRef.current);
    ctrl.current = c;
    void run(true);
    return () => { c.dispose(); if (ctrl.current === c) ctrl.current = null; };
  }, [engine, previewMain, run]);
  useEffect(() => { ctrl.current?.setZoom(zoom); }, [zoom]);

  /* ---------- file operations ---------- */
  const putFile = useCallback(async (path: string, data: FileData) => {
    contents.current.set(path, data);
    await writeFile(id, path, data as Uint8Array | string);
    void getCompiler().client.setFile(path, data);
  }, [id]);

  const onEdit = useCallback((text: string) => {
    const path = activeRef.current;
    if (!path) return;
    contents.current.set(path, text);
    dirty.current.add(path);
    void getCompiler().client.setFile(path, text);
    if (settingsRef.current.compileMode === "typing") scheduleCompile();
    scheduleRev();
    window.clearTimeout(timers.current.save);
    timers.current.save = window.setTimeout(() => void flush(), settingsRef.current.autosaveDelay);
  }, [flush, scheduleCompile]);

  const applyJump = () => {
    const j = pendingJump.current, v = editor.current?.view();
    if (j && v) { gotoLine(v, j.line, j.col); pendingJump.current = null; }
  };
  const openFile = (path: string, line?: number, col = 0) => {
    pendingJump.current = line ? { line, col } : null;
    setTabs((ts) => (ts.includes(path) ? ts : [...ts, path]));
    setActive(path);
    if (mobileRef.current) setMview("editor"); // picking something in the Sidebar returns to the editor
    if (path === activeRef.current) applyJump();
  };
  useEffect(applyJump, [active]);

  const closeTab = (path: string) => {
    setTabs((ts) => {
      const next = ts.filter((x) => x !== path);
      if (path === activeRef.current) setActive(next[Math.max(0, ts.indexOf(path) - 1)] ?? "");
      return next;
    });
  };

  const pin = (path: string | null) => {
    setPinned(path);
    try { path ? localStorage.setItem(pinKey, path) : localStorage.removeItem(pinKey); } catch { /* ignore */ }
  };

  const createEntry = async (kind: "file" | "dir", path: string) => {
    if (kind === "dir") { await createDir(id, path); await refreshTree(); return; }
    await putFile(path, isTextFile(path) ? "" : new Uint8Array());
    await refreshTree();
    openFile(path);
  };

  const move = async (from: string, to: string) => {
    try {
      await flush();
      await moveEntry(id, from, to);
    } catch (e) { setNotice(t("editor.tree.moveFailed", { message: e instanceof Error ? e.message : String(e) })); return; }
    const { client } = getCompiler();
    const re = (p: string) => (under(p, from) ? to + p.slice(from.length) : p);
    for (const key of [...contents.current.keys()].filter((k) => under(k, from))) {
      const data = contents.current.get(key)!;
      contents.current.delete(key);
      contents.current.set(re(key), data);
      void client.removeFile(key);
      void client.setFile(re(key), data);
    }
    setTabs((ts) => ts.map(re));
    if (under(activeRef.current, from)) setActive(re(activeRef.current));
    if (pinned && under(pinned, from)) pin(re(pinned));
    if (under(lastTyp, from)) setLastTyp(re(lastTyp));
    await refreshTree();
    scheduleCompile();
  };

  const remove = async (path: string) => {
    await flush();
    await removeEntry(id, path);
    const { client } = getCompiler();
    for (const key of [...contents.current.keys()].filter((k) => under(k, path))) {
      contents.current.delete(key);
      dirty.current.delete(key);
      void client.removeFile(key);
    }
    const nextTabs = tabs.filter((x) => !under(x, path));
    setTabs(nextTabs);
    if (under(activeRef.current, path)) setActive(nextTabs.at(-1) ?? "");
    if (pinned && under(pinned, path)) pin(null);
    if (under(lastTyp, path)) setLastTyp([...contents.current.keys()].find((k) => k.endsWith(".typ")) ?? "");
    await refreshTree();
    scheduleCompile();
  };

  const askDelete = (path: string, kind: "file" | "dir") =>
    setDlg({ kind: "confirm", title: t("editor.file.deleteTitle", { name: base(path) }), body: kind === "dir" ? t("editor.tree.deleteFolder", { name: base(path) }) : t("project.deleteBody"), onOk: () => void remove(path) });

  const duplicate = async (path: string) => {
    const dot = path.lastIndexOf(".");
    const stem = dot > path.lastIndexOf("/") ? path.slice(0, dot) : path, ext = dot > path.lastIndexOf("/") ? path.slice(dot) : "";
    let n = 1, to = `${stem} copy${ext}`;
    while (contents.current.has(to)) to = `${stem} copy ${++n}${ext}`;
    await putFile(to, contents.current.get(path)!);
    await refreshTree();
    openFile(to);
  };

  const downloadFile = (path: string) => {
    const d = contents.current.get(path);
    if (d !== undefined) download(new Blob([d as BlobPart]), base(path));
  };

  const uploadFiles = async (list: File[], dir: string) => {
    for (const f of list) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      await putFile(join(dir, f.name), isTextFile(f.name) ? dec.decode(bytes) : bytes);
    }
    await refreshTree();
    scheduleCompile();
  };
  const requestUpload = (dir: string) => { uploadDir.current = dir; uploadInput.current?.click(); };

  const replaceAll = (changes: [string, string][]) => {
    for (const [path, text] of changes) void putFile(path, text);
    if (changes.some(([p]) => p === activeRef.current)) setGen((g) => g + 1); // reload editor text
    scheduleCompile();
  };

  /* ---------- export + present ---------- */
  const fail = (e: unknown) => setNotice(t("editor.status.exportFailed", { message: e instanceof Error ? e.message : String(e) }));
  const baseName = project?.name ?? "document";
  const exportPdf = async () => {
    try { await flush(); download(new Blob([(await getCompiler().client.pdf(previewMain)) as BlobPart], { type: "application/pdf" }), `${baseName}.pdf`); } catch (e) { fail(e); }
  };
  const exportSvg = async () => {
    try { await flush(); download(new Blob([await artifactToSvg(await getCompiler().client.vector(previewMain))], { type: "image/svg+xml" }), `${baseName}.svg`); } catch (e) { fail(e); }
  };
  const exportPng = async () => {
    try {
      await flush();
      const svg = await artifactToSvg(await getCompiler().client.vector(previewMain));
      const head = /<svg[^>]*>/.exec(svg)?.[0] ?? "";
      const w = parseFloat(/\swidth="([\d.]+)/.exec(head)?.[1] ?? "0"), h = parseFloat(/\sheight="([\d.]+)/.exec(head)?.[1] ?? "0");
      if (!w || !h) throw new Error("empty document");
      // The invisible text layer (foreignObject) taints the canvas and the embedded script is not valid XML.
      let clean = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>|<script[\s\S]*?<\/script>/g, "");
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

  const present = (from: "current" | "start") => {
    const c = ctrl.current, svg = c?.svgElement;
    if (!c || !svg || c.pages.length === 0) { setNotice(t("present.none")); return; }
    setPresenting({ svg, start: from === "start" ? 0 : c.currentPage(scroller.current!) });
  };

  const saveNow = async () => { await flush(); if (settingsRef.current.compileMode === "save") void run(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (e.shiftKey) void exportPdf(); else void saveNow(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  /* ---------- derived ---------- */
  const activeData = active ? contents.current.get(active) : undefined;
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
  const askPrompt = (title: string, initial: string, onSubmit: (v: string) => void) => setDlg({ kind: "prompt", title, initial, onSubmit });
  const moveTo = (path: string) => askPrompt(t("editor.tree.movePrompt", { name: base(path) }), path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "", (v) => {
    const dir = v.trim().replace(/^\/+|\/+$/g, "");
    void move(path, join(dir, base(path)));
  });
  const editorOpts = { fontSize: mobile ? Math.max(settings.fontSize, 16) : settings.fontSize, tabSize: settings.tabSize, wrap: settings.wrap, lineNumbers: settings.lineNumbers, highlightLine: settings.highlightLine, autoClose: settings.autoClose, autocomplete: settings.autocomplete };
  const togglePanel = (p: PanelId) => {
    if (mobile) {
      // The Sidebar takes over the whole screen; tapping the same icon again goes back.
      if (mview === "sidebar" && panel === p) setMview(lastMain.current);
      else { setPanel(p); setMview("sidebar"); }
      return;
    }
    setPanel(panel === p ? null : p);
  };
  const layoutItems: Menu["items"] = (["auto", "desktop", "mobile"] as LayoutMode[]).map((v) => ({ label: `${t("settings.layout")}: ${t(`settings.layouts.${v}`)}`, checked: settings.layoutMode === v, onClick: () => updateSettings({ layoutMode: v }) }));

  /* ---------- menus ---------- */
  const exportItems: Menu["items"] = [
    { label: t("editor.file.exportPdf"), shortcut: "Shift-Ctrl-S", onClick: () => void exportPdf() },
    { label: t("editor.file.exportSvg"), onClick: () => void exportSvg() },
    { label: t("editor.file.exportPng"), onClick: () => void exportPng() },
  ];
  const presentItems: Menu["items"] = [
    { label: t("present.fromCurrent"), onClick: () => present("current") },
    { label: t("present.fromStart"), onClick: () => present("start") },
  ];
  const menus: Menu[] = [
    { label: t("editor.menu.file"), items: [
      { label: t("editor.file.newFile"), onClick: () => askPrompt(t("editor.file.newFilePrompt"), "", (v) => void createEntry("file", v.trim().replace(/^\/+/, ""))) },
      { label: t("editor.tree.newFolder"), onClick: () => askPrompt(t("editor.tree.newFolder"), "", (v) => void createEntry("dir", v.trim().replace(/^\/+/, ""))) },
      { label: t("editor.file.upload"), onClick: () => requestUpload("") },
      { label: t("editor.file.rename"), disabled: !active, onClick: () => askPrompt(t("editor.file.renamePrompt"), active, (v) => void move(active, v.trim().replace(/^\/+/, ""))) },
      { label: t("editor.file.delete"), disabled: !active, onClick: () => askDelete(active, "file") },
      "sep", { label: t("editor.file.save"), shortcut: "Ctrl-S", onClick: () => void saveNow() }, "sep", ...exportItems,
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
      { label: t("editor.view.filesPanel"), checked: panel === "files", onClick: () => togglePanel("files") },
      { label: t("editor.view.searchPanel"), checked: panel === "search", onClick: () => togglePanel("search") },
      { label: t("editor.view.outlinePanel"), checked: panel === "outline", onClick: () => togglePanel("outline") },
      { label: t("editor.view.improvePanel"), checked: panel === "improve", onClick: () => togglePanel("improve") },
      "sep",
      ...(mobile ? [
        { label: t("mobile.showEditor"), checked: mview === "editor", onClick: () => setMview("editor") },
        { label: t("mobile.showPreview"), checked: mview === "preview", onClick: () => setMview("preview") },
      ] as Menu["items"] : [
        { label: t("editor.view.editorOnly"), checked: layout === "editor", onClick: () => setLayout("editor") },
        { label: t("editor.view.previewOnly"), checked: layout === "preview", onClick: () => setLayout("preview") },
        { label: t("editor.view.both"), checked: layout === "both", onClick: () => setLayout("both") },
      ] as Menu["items"]),
      "sep", ...layoutItems, "sep",
      { label: t("editor.view.zoomIn"), onClick: () => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2))) },
      { label: t("editor.view.zoomOut"), onClick: () => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2))) },
      "sep", ...presentItems,
    ] },
    { label: t("editor.menu.help"), items: [
      { label: t("editor.help.docs"), onClick: () => window.open(APP.typstDocs, "_blank", "noopener") },
      { label: t("settings.reportIssue"), onClick: () => window.open(APP.issues, "_blank", "noopener") },
      "sep", { label: t("nav.settings"), onClick: () => setDlg({ kind: "settings" }) },
    ] },
  ];

  /* ---------- resizer ---------- */
  const startDrag = (e: React.PointerEvent) => {
    const box = body.current!.getBoundingClientRect();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setSplit(Math.min(0.8, Math.max(0.2, (ev.clientX - box.left) / box.width)));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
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
    <button title={label} aria-label={label} aria-pressed={panel === pid && (!mobile || mview === "sidebar")} onClick={() => togglePanel(pid)}
      className={`relative flex size-10 items-center justify-center rounded-md ${panel === pid && (!mobile || mview === "sidebar") ? "bg-sunken text-accent" : "text-muted hover:bg-sunken hover:text-fg"}`}>
      {icon}
      {!!badge && <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 text-white">{badge}</span>}
    </button>
  );
  const tool = (label: string, onClick: () => void, icon: React.ReactNode) => (
    <button key={label} title={label} aria-label={label} onClick={onClick} disabled={engine === "error" || typeof activeData !== "string"} className="rounded p-1.5 text-muted hover:bg-sunken hover:text-fg disabled:opacity-40">{icon}</button>
  );
  const showEditor = mobile ? mview === "editor" : layout !== "preview", showPreview = mobile ? mview === "preview" : layout !== "editor";
  const sidebarOpen = mobile ? mview === "sidebar" && !!panel : !!panel;
  const previewLabel = pinned ? t("editor.status.previewingPinned", { name: previewMain }) : t("editor.status.previewing", { name: previewMain });

  return (
    <div className="flex h-full flex-col">
      <TopBar
        compact={mobile}
        menus={menus}
        leading={<button onClick={() => navigate("/")} title={t("editor.back")} aria-label={t("editor.back")} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-sunken"><Logo size={22} /><ArrowLeft size={14} className="text-muted" /></button>}
        center={mobile ? <span className="text-fg">{project?.name}</span> : <>{project?.name} <span className="mx-1">›</span> <span className="text-fg">{active || "—"}</span></>}
        right={<>
          <span className="hidden text-xs text-muted lg:inline" aria-live="polite">
            {status.compiling ? t("editor.status.compiling") : status.failed ? t("editor.status.failed") : status.ms !== undefined ? t("editor.status.compiled", { ms: status.ms }) : ""}
          </span>
          <DropdownButton compact={mobile} label={t("present.button")} icon={<Play size={14} />} items={presentItems} onMain={() => present("current")} mainLabel={t("present.fromCurrent")} />
          <DropdownButton compact={mobile} label={t("editor.file.export")} icon={<Download size={14} />} items={exportItems} />
        </>}
      />

      <div className="flex min-h-0 flex-1">
        <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-surface py-2" aria-label="Panels">
          {rail("files", t("editor.panels.files"), <FolderTree size={19} />)}
          {rail("search", t("editor.panels.search"), <Search size={19} />)}
          {rail("outline", t("editor.panels.outline"), <ListTree size={19} />)}
          {rail("improve", t("editor.panels.improve"), <Bug size={19} />, errorCount + missing.length)}
          <div className="mt-auto flex flex-col gap-1">
            <button title={t("nav.settings")} aria-label={t("nav.settings")} onClick={() => setDlg({ kind: "settings" })} className="flex size-10 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-fg"><Settings size={19} /></button>
            <a title={t("nav.help")} aria-label={t("nav.help")} href={APP.typstDocs} target="_blank" rel="noreferrer" className="flex size-10 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-fg"><HelpCircle size={19} /></a>
          </div>
        </nav>

        {sidebarOpen && (
          <aside aria-label="Sidebar" className={`border-line bg-surface ${mobile ? "flex min-w-0 flex-1 flex-col" : "w-64 shrink-0 border-r"}`}>
            {mobile && (
              <button onClick={() => setMview(lastMain.current)} className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2.5 text-left text-sm text-muted hover:text-fg">
                <ArrowLeft size={16} /> {t("mobile.back")}
              </button>
            )}
            <div className="min-h-0 flex-1">
            {panel === "files" && <FileTree files={files} dirs={dirs} active={active} pinned={pinned}
              onOpen={(p) => openFile(p)} onCreate={(k, p) => void createEntry(k, p)} onMove={(a, b) => void move(a, b)} onDelete={askDelete}
              onDuplicate={(p) => void duplicate(p)} onDownload={downloadFile} onUploadRequest={requestUpload} onUploadFiles={(f, d) => void uploadFiles(f, d)} onPin={pin} onMoveTo={moveTo} touch={mobile} />}
            {panel === "search" && <SearchPanel texts={texts} rev={rev} onOpen={openFile} onReplaceAll={replaceAll} />}
            {panel === "outline" && <OutlinePanel file={active} text={activeText} cursorLine={editor.current?.cursorLine() ?? 1} memory={outlineMemory.current} onJump={(l) => openFile(active, l)} />}
            {panel === "improve" && <ProblemsPanel diagnostics={diags} missing={missing} onOpen={openFile} />}
            </div>
          </aside>
        )}

        <main className={`min-w-0 flex-1 flex-col ${mobile && mview === "sidebar" ? "hidden" : "flex"}`}>
          {mobile && (
            <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-surface pl-2 pr-1" role="toolbar" aria-label="Toolbar">
              <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
                {mview === "editor" ? (
                  <>
                    {tool(t("editor.toolbar.bold"), () => view() && wrapSelection(view()!, "*"), <Bold size={18} />)}
                    {tool(t("editor.toolbar.italic"), () => view() && wrapSelection(view()!, "_"), <Italic size={18} />)}
                    {tool(t("editor.toolbar.underline"), () => view() && wrapSelection(view()!, "#underline[", "]"), <Underline size={18} />)}
                    {tool(t("editor.toolbar.heading"), () => view() && toggleLinePrefix(view()!, "= "), <Heading size={18} />)}
                    {tool(t("editor.toolbar.bullets"), () => view() && toggleLinePrefix(view()!, "- "), <List size={18} />)}
                    {tool(t("editor.toolbar.numbers"), () => view() && toggleLinePrefix(view()!, "+ "), <ListOrdered size={18} />)}
                    {tool(t("editor.toolbar.math"), () => view() && wrapSelection(view()!, "$"), <Sigma size={18} />)}
                    {tool(t("editor.toolbar.code"), () => view() && wrapSelection(view()!, "`"), <Code size={18} />)}
                    {tool(t("editor.toolbar.reference"), () => view() && insertAtCursor(view()!, "@"), <AtSign size={18} />)}
                  </>
                ) : (
                  <>
                    <button aria-label={t("editor.view.zoomOut")} onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} className="rounded p-2 text-muted"><Minus size={18} /></button>
                    <span className="w-12 text-center text-sm text-muted" aria-label={t("editor.zoom")}>{Math.round(zoom * 100)}%</span>
                    <button aria-label={t("editor.view.zoomIn")} onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))} className="rounded p-2 text-muted"><Plus size={18} /></button>
                    {errorCount > 0 && <span className="ml-2 whitespace-nowrap text-xs text-danger">{t("editor.status.errors", { count: errorCount })}</span>}
                  </>
                )}
              </div>
              <div role="group" aria-label={t("mobile.switchView")} className="flex shrink-0 rounded-md border border-line bg-sunken p-0.5">
                {([["editor", t("mobile.editor"), <Pencil key="e" size={15} />], ["preview", t("mobile.preview"), <Eye key="p" size={15} />]] as const).map(([v, label, icon]) => (
                  <button key={v} aria-pressed={mview === v} aria-label={label} title={label} onClick={() => setMview(v)}
                    className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-sm ${mview === v ? "bg-surface font-medium text-accent shadow-sm" : "text-muted"}`}>{icon}<span className="hidden min-[430px]:inline">{label}</span></button>
                ))}
              </div>
            </div>
          )}
          {!mobile && settings.showToolbar && (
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
              <div className="ml-auto"><DropdownButton compact label={t("settings.layout")} icon={settings.layoutMode === "mobile" ? <Smartphone size={15} /> : <Monitor size={15} />} items={layoutItems} /></div>
            </div>
          )}

          {notice && (
            <div role="status" className="flex items-center justify-between gap-3 border-b border-line bg-sunken px-3 py-1.5 text-sm">
              <span>{notice}</span><button onClick={() => setNotice("")} className="text-muted hover:text-fg">{t("common.close")}</button>
            </div>
          )}

          <div ref={body} className="flex min-h-0 flex-1">
            <section aria-label="Source" className={`flex min-w-0 flex-col ${showEditor ? "" : "hidden"}`} style={{ width: showPreview && !mobile ? `${split * 100}%` : "100%" }}>
              {tabs.length > 0 && (
                <div role="tablist" aria-label="Open files" className="flex shrink-0 overflow-x-auto border-b border-line bg-sunken">
                  {tabs.map((p) => (
                    <div key={p} role="tab" aria-selected={p === active} title={p}
                      onAuxClick={(e) => { if (e.button === 1) closeTab(p); }}
                      className={`group flex shrink-0 items-center gap-1.5 border-r border-line py-1.5 pl-3 pr-1.5 text-sm ${p === active ? "bg-surface font-medium text-fg" : "text-muted hover:text-fg"}`}>
                      <button onClick={() => setActive(p)} className="max-w-40 truncate">{base(p)}</button>
                      <button aria-label={t("editor.tabs.close", { name: base(p) })} onClick={() => closeTab(p)} className="rounded p-0.5 opacity-60 hover:bg-line hover:opacity-100"><X size={13} /></button>
                    </div>
                  ))}
                </div>
              )}
              <div className="min-h-0 flex-1">
                {imageUrl ? <div className="flex h-full items-center justify-center overflow-auto bg-sunken p-4"><img src={imageUrl} alt={active} className="max-h-full max-w-full" /></div>
                  : typeof activeData === "string" ? <CodeEditor ref={editor} docKey={`${id}:${active}:${gen}`} initial={activeText} dark={dark} opts={editorOpts} diagnostics={myDiags} onChange={onEdit} />
                  : <p className="p-4 text-sm text-muted">{active ? t("editor.status.binary") : t("editor.status.noFile")}</p>}
              </div>
            </section>
            {showEditor && showPreview && !mobile && (
              <div role="separator" aria-orientation="vertical" aria-label={t("editor.resize")} onPointerDown={startDrag} className="w-1.5 shrink-0 cursor-col-resize bg-line hover:bg-accent" />
            )}
            <section aria-label="Preview" className={`relative flex min-w-0 flex-1 flex-col ${showPreview ? "" : "hidden"}`}>
              <div className={`h-8 shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-3 text-xs text-muted ${mobile ? "hidden" : "flex"}`}>
                <span className="flex min-w-0 items-center gap-1.5 truncate">{pinned && <Pin size={12} className="shrink-0 text-accent" />}<span className="truncate">{previewMain ? previewLabel : ""}</span></span>
                <span className="flex shrink-0 items-center gap-1">
                  {errorCount > 0 && <span className="text-danger">{t("editor.status.errors", { count: errorCount })}</span>}
                  {warnCount > 0 && <span>{t("editor.status.warnings", { count: warnCount })}</span>}
                  <button aria-label={t("editor.view.zoomOut")} title={t("editor.view.zoomOut")} onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} className="rounded p-1 hover:bg-sunken hover:text-fg"><Minus size={14} /></button>
                  <span className="w-10 text-center" aria-label={t("editor.zoom")}>{Math.round(zoom * 100)}%</span>
                  <button aria-label={t("editor.view.zoomIn")} title={t("editor.view.zoomIn")} onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))} className="rounded p-1 hover:bg-sunken hover:text-fg"><Plus size={14} /></button>
                </span>
              </div>
              <div ref={scroller} className={`min-h-0 flex-1 overflow-auto bg-sunken ${mobile ? "p-2" : "p-4"}`}>
                <div ref={pageHost} className={`typst-preview ${settings.invertPreview ? "invert" : ""}`} />
              </div>
              {!previewMain && engine === "ready" && <p className="absolute inset-0 top-0 flex items-center justify-center p-6 text-center text-sm text-muted">{t("editor.status.noMain")}</p>}
              {engine !== "ready" && (
                <div className={`absolute inset-0 flex items-center justify-center bg-sunken/90 p-6 text-center ${mobile ? "" : "top-8"}`}>
                  {engine === "error" ? (
                    <div className="max-w-md">
                      <p className="mb-2">{t("editor.status.engineFailed")}</p>
                      {engineError && <p className="mb-3 break-words font-mono text-xs text-muted">{engineError}</p>}
                      {engineHealth?.known && !engineHealth.complete && (
                        <div role="note" className="mb-3 rounded-md border border-line bg-surface p-3 text-left text-sm text-muted">
                          <p className="text-danger">{t("editor.status.engineCacheBroken", { missing: engineHealth.missing.length, total: engineHealth.total })}</p>
                          <p className="mt-1">{t("editor.status.engineCacheFix")}</p>
                        </div>
                      )}
                      <Button onClick={() => setRetry((n) => n + 1)}>{t("editor.status.retry")}</Button>
                    </div>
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

      <input ref={uploadInput} type="file" multiple hidden onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? []), uploadDir.current); e.target.value = ""; }} />

      {presenting && <Presenter svg={presenting.svg} pages={ctrl.current?.pages ?? []} start={presenting.start} onClose={() => setPresenting(null)} />}
      {dlg?.kind === "settings" && <SettingsDialog onClose={() => setDlg(null)} />}
      {dlg?.kind === "confirm" && (
        <Dialog title={dlg.title} onClose={() => setDlg(null)} footer={<><Button variant="ghost" onClick={() => setDlg(null)}>{t("common.cancel")}</Button><Button variant="danger" onClick={() => { dlg.onOk(); setDlg(null); }}>{t("common.delete")}</Button></>}>
          <p className="text-sm text-muted">{dlg.body}</p>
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
