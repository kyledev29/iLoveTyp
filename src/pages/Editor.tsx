import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { undo, redo } from "@codemirror/commands";
import { gotoLine as cmGotoLine, openSearchPanel } from "@codemirror/search";
import { ArrowLeft, Bug, Download, Eye, FolderTree, ListTree, Minus, Pencil, Pin, Play, Plus, Search, X } from "lucide-react";
import { useI18n } from "../i18n";
import { APP } from "../app-info";
import { updateSettings, useIsDark, useIsMobile, useSettings, type LayoutMode } from "../storage/settings";
import { openSync, type SyncMessage } from "../project/sync";
import { getProject, onLibraryChanged, touchProject, type Project } from "../storage/db";
import { DEFAULT_MAIN_FILE, pinStorageKey, createDir, decodeFile, isImageFile, isTextFile, listTree, moveEntry, readFile, removeEntry, replaceDir, writeFile, type FileEntry } from "../project/fs";
import { getCompiler } from "../compiler/client";
import type { Diagnostic, FileData, MissingPackageInfo } from "../compiler/protocol";
import { PreviewController } from "../preview/controller";
import { Presenter } from "../preview/Presenter";
import { classifyLink, linkHref } from "../preview/links";
import { CodeEditor, type CodeEditorHandle } from "../editor/CodeEditor";
import { SvgPreview } from "../editor/SvgPreview";
import type { MarkdownPreviewHandle } from "../editor/MarkdownPreview";
import { cycleHeading, gotoLine, headingLevelAt, insertAtCursor, insertBlock, setHeading, toggleFormat, toggleLinePrefix, wrapSelection } from "../editor/commands";
import { HeadingControl } from "../editor/HeadingControl";
import { ASSETS_DIR, assetDir, assetName, convertToPng, isInsertableImage, relativePath, snippetFor, uniqueName } from "../editor/paste";
import { codeBlockMarkup, imageMarkup, linkMarkup, ruleMarkup, tableMarkup, type ImageOpts } from "../editor/insert";
import { TOOL_GROUPS, hiddenToolSet, type ToolInfo } from "../editor/toolbarConfig";
import { TablePicker } from "../editor/TablePicker";
import { ToolbarMenu } from "../editor/ToolbarMenu";
import { ImageDialog, LinkDialog, SymbolsDialog, type ImageSource, type ImageTab, type LinkTarget } from "../editor/InsertDialogs";
import { FileTree } from "../editor/FileTree";
import { OutlinePanel, type OutlineMemory } from "../editor/OutlinePanel";
import { ProblemsPanel, SearchPanel } from "../editor/panels";
import { DropdownButton, MenuList, type Menu } from "../components/MenuBar";
import { TopBar } from "../components/TopBar";
import { AppRail } from "../components/AppRail";
import { Dialog } from "../components/Dialog";
import { ConflictDialog } from "../components/ConflictDialog";
import type { FontView } from "../components/fonts/state";
import { PROJECT_FONTS, fontRule, fontSlug, isFontFile, isProjectFont } from "../fonts/paths";
import { useLibraryFonts } from "../fonts/library";
import { usedFonts } from "../fonts/vendor";
import { addFace } from "../fonts/faces";
import { BUNDLED_FONTS } from "../compiler/fonts";
import { FontControls, type EditorFont } from "../editor/FontControls";
import { argValue, computeDocumentStyle, computeStyle, familyName, styleAt, textSpans, type StylePatch } from "../editor/textStyle";
import { resolveConflicts, type Ask, type Conflict, type Incoming } from "../project/conflicts";
import { ExportDialog } from "../components/ExportDialog";
import { downloadBlob as download } from "../lib/download";
import { MAX_BYTES, MAX_FILES, hasDirectory, pickedFromInput, planImport, readDrop, type Picked } from "../lib/folderImport";
import { exportPdf as exportPdfFile } from "../project/exporter";
import { SettingsDialog } from "../components/SettingsDialog";
import { Button, BrandNavigation } from "../components/ui";
import { navigate, setLeaveGuard } from "../router";

// Markdown rendering and the PDF viewer are only fetched when such a file is opened.
const MarkdownPreview = lazy(() => import("../editor/MarkdownPreview").then((m) => ({ default: m.MarkdownPreview })));
/** What Typst sets text in when a document says nothing. */
const DEFAULT_FONT = "Libertinus Serif";
const BUILTIN_FONTS: EditorFont[] = [[DEFAULT_FONT, "LibertinusSerif-Regular.otf"], ["New Computer Modern", "NewCM10-Regular.otf"], ["DejaVu Sans Mono", "DejaVuSansMono.ttf"]]
  .filter(([, file]) => BUNDLED_FONTS.includes(file))
  .map(([name, file]) => ({ name, group: "builtin", key: `builtin:${file}`, load: async () => new Uint8Array(await (await fetch(`${import.meta.env.BASE_URL}fonts/${file}`)).arrayBuffer()) }));
const PdfViewer = lazy(() => import("../editor/PdfViewer"));
const FontStore = lazy(() => import("../components/fonts/FontStore").then((m) => ({ default: m.FontStore })));

type PanelId = "files" | "search" | "outline" | "improve";
type Layout = "both" | "editor" | "preview";
/** Mobile shows exactly one of these at a time. */
type MobileView = "editor" | "preview" | "sidebar";

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const under = (path: string, root: string) => path === root || path.startsWith(root + "/");

type Dlg =
  | { kind: "prompt"; title: string; initial: string; onSubmit: (v: string) => void }
  | { kind: "confirm"; title: string; body: string; onOk: () => void }
  | { kind: "settings" }
  | { kind: "export"; pages: number; current: number }
  | { kind: "image"; tab: ImageTab }
  | { kind: "link"; selected: string }
  | { kind: "symbols" }
  | { kind: "fonts" }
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
  const [engineError, setEngineError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<{ compiling: boolean; ms?: number; failed?: boolean; error?: string }>({ compiling: false });
  const [diags, setDiags] = useState<Diagnostic[]>([]);
  const [missing, setMissing] = useState<MissingPackageInfo[]>([]);
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<PanelId | null>("files");
  const [layout, setLayout] = useState<Layout>("both");
  const [split, setSplit] = useState(0.5);
  const [zoom, setZoom] = useState(settings.defaultZoom);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [fontView, setFontView] = useState<FontView>({ page: "browse" });
  const [textStyle, setTextStyle] = useState({ font: DEFAULT_FONT, size: 11 });
  const [projectFamilies, setProjectFamilies] = useState<EditorFont[]>([]);
  const [fontFaces, setFontFaces] = useState<Record<string, string>>({});
  const [rev, setRev] = useState(0);
  const [retry, setRetry] = useState(0);
  const [gen, setGen] = useState(0);
  const [headingLevel, setHeadingLevel] = useState(0);
  const mobile = useIsMobile();
  const [mview, setMview] = useState<MobileView>("editor");
  const lastMain = useRef<"editor" | "preview">("editor");
  const [presenting, setPresenting] = useState<{ svg: SVGSVGElement; start: number } | null>(null);

  // The preview always shows the file you are editing; pinning fixes it to one entry file instead.
  const previewMain = pinned ?? lastTyp;

  const contents = useRef(new Map<string, FileData>());
  const dirty = useRef(new Set<string>());
  const saving = useRef<Promise<void>>(Promise.resolve());
  const channel = useRef<BroadcastChannel | null>(null);
  const loaded = useRef(false);
  const inbox = useRef<SyncMessage[]>([]);
  const post = useCallback((m: SyncMessage) => channel.current?.postMessage(m), []);
  const [saveError, setSaveError] = useState("");
  const [unsaved, setUnsaved] = useState(false);
  const editor = useRef<CodeEditorHandle>(null);
  const mdPreview = useRef<MarkdownPreviewHandle>(null);
  const pageHost = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const ctrl = useRef<PreviewController | null>(null);
  const timers = useRef<{ compile?: number; save?: number; rev?: number }>({});
  const uploadInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);
  const uploadDir = useRef("");
  const pendingJump = useRef<{ line: number; col: number } | null>(null);
  const outlineMemory = useRef<OutlineMemory>(new Map());
  const activeRef = useRef(active); activeRef.current = active;
  const mainRef = useRef(previewMain); mainRef.current = previewMain;
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const mobileRef = useRef(mobile); mobileRef.current = mobile;
  useEffect(() => { if (mview !== "sidebar") lastMain.current = mview; }, [mview]);
  const pinKey = pinStorageKey(id);

  const refreshTree = useCallback(async () => {
    const tree = await listTree(id);
    setFiles(tree.files); setDirs(tree.dirs);
    return tree;
  }, [id]);

  /* ---------- load project + start engine ---------- */
  useEffect(() => {
    let cancelled = false;
    loaded.current = false;
    setEngine("loading");
    setEngineError(null);
    (async () => {
      const p = await getProject(id);
      if (cancelled) return;
      if (!p) { setProject(null); return; }
      const tree = await listTree(id);
      const map = new Map<string, FileData>();
      for (const f of tree.files) {
        const bytes = await readFile(id, f.path);
        map.set(f.path, decodeFile(f.path, bytes));
      }
      if (cancelled) return;
      contents.current = map;
      loaded.current = true;
      // What other tabs sent while the files were being read is newer than the disk.
      const early = inbox.current.splice(0);
      early.forEach((m) => receiveRef.current(m));
      let pin: string | null = null;
      try { const v = localStorage.getItem(pinKey); if (v && map.has(v)) pin = v; } catch { /* ignore */ }
      // A pinned entry file (a template whose entrypoint is not main.typ) opens first.
      const first = pin ?? tree.files.find((f) => f.path === DEFAULT_MAIN_FILE)?.path ?? tree.files.find((f) => f.path.endsWith(".typ"))?.path ?? "";
      setFiles(tree.files); setDirs(tree.dirs); setPinned(pin);
      setLastTyp(first); setTabs(first ? [first] : []); setActive(first); setProject(p);

      const { client, ready } = getCompiler();
      client.onProgress = setProgress;
      await ready;
      await client.reset(Object.fromEntries(map));
      if (!cancelled) setEngine("ready");
    })().catch((e) => {
      if (!cancelled) {
        console.error("Typst engine failed to start:", e);
        setEngineError(e instanceof Error ? e.message : String(e));
        setEngine("error");
      }
    });
    return () => { cancelled = true; };
  }, [id, retry, pinKey]);

  useEffect(() => { if (active.endsWith(".typ")) setLastTyp(active); }, [active]);

  /* ---------- saving ---------- */
  /** Saves run one after another. A file stays in `dirty` until it is really on disk. */
  const flush = useCallback((only?: string[]) => {
    if (!only) window.clearTimeout(timers.current.save);
    const job = saving.current.catch(() => undefined).then(async () => {
      const paths = only ? only.filter((p) => dirty.current.has(p)) : [...dirty.current];
      if (!paths.length) return;
      try {
        for (const p of paths) {
          const d = contents.current.get(p);
          dirty.current.delete(p);
          try { if (d !== undefined) await writeFile(id, p, d as Uint8Array | string); }
          catch (e) { dirty.current.add(p); throw e; }
        }
        await touchProject(id);
        setUnsaved(dirty.current.size > 0);
        setSaveError("");
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : String(e));
        throw e;
      }
    });
    saving.current = job;
    return job;
  }, [id]);
  /** For autosave and other callers with nothing to stop: the failure is already on screen. */
  const autosave = useCallback(() => { void flush().catch(() => undefined); }, [flush]);

  useEffect(() => {
    const auto = () => settingsRef.current.autoSave;
    const onHide = () => { if (document.visibilityState === "hidden" && auto()) autosave(); };
    // Ask before leaving while something could not be saved yet.
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty.current.size) e.preventDefault(); if (auto()) autosave(); };
    addEventListener("visibilitychange", onHide);
    addEventListener("beforeunload", onUnload);
    return () => { removeEventListener("visibilitychange", onHide); removeEventListener("beforeunload", onUnload); autosave(); };
  }, [autosave]);

  // Manual mode: ask before leaving the project with unsaved changes. The unmount save above then has nothing to do.
  useEffect(() => setLeaveGuard(() => {
    if (settingsRef.current.autoSave || !dirty.current.size) return true;
    const discard = window.confirm(t("editor.status.leaveUnsaved"));
    if (discard) dirty.current.clear();
    return discard;
  }), [t]);
  useEffect(() => { if (settings.autoSave) autosave(); }, [settings.autoSave, autosave]);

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

  /* ---------- name conflicts ---------- */
  type Answer = Awaited<ReturnType<Ask>>;
  const [conflict, setConflict] = useState<(Conflict & { key: number; done: (a: Answer) => void }) | null>(null);
  const asking = useRef<Promise<unknown>>(Promise.resolve());
  const askCount = useRef(0);
  const pendingAnswer = useRef<((a: Answer) => void) | null>(null);
  /** One question at a time: a second operation waits for the first to be answered. */
  const askConflict: Ask = (c) => {
    const next = asking.current.then(() => new Promise<Answer>((resolve) => {
      const done = (a: Answer) => { pendingAnswer.current = null; setConflict(null); resolve(a); };
      pendingAnswer.current = done;
      setConflict({ ...c, key: ++askCount.current, done });
    }));
    asking.current = next;
    return next;
  };
  useEffect(() => () => pendingAnswer.current?.(null), []); // leaving the editor cancels
  /** Where each item may be written, after asking about taken names; null when cancelled. */
  const resolveTargets = async (items: Incoming[], newDirs: string[] = []) => {
    const tree = await listTree(id);
    return resolveConflicts(items, new Set(tree.files.map((f) => f.path)), new Set([...tree.dirs, ...newDirs]), askConflict);
  };

  /* ---------- file operations ---------- */
  const putFile = useCallback(async (path: string, data: FileData) => {
    contents.current.set(path, data);
    dirty.current.add(path);
    void getCompiler().client.setFile(path, data);
    try { await flush(settingsRef.current.autoSave ? undefined : [path]); } finally { post({ type: "file", path, data }); }
  }, [flush, post]);

  /** putFile for content that may replace an existing file: an open editor has to load the new text. */
  const replaceFile = async (path: string, data: FileData) => {
    const open = path === activeRef.current && contents.current.has(path);
    const saved = putFile(path, data);
    if (open) setGen((g) => g + 1);
    await saved;
  };

  const onEdit = useCallback((text: string) => {
    const path = activeRef.current;
    if (!path) return;
    contents.current.set(path, text);
    dirty.current.add(path);
    setUnsaved(true);
    void getCompiler().client.setFile(path, text);
    post({ type: "file", path, data: text });
    if (settingsRef.current.compileMode === "typing") scheduleCompile();
    scheduleRev();
    window.clearTimeout(timers.current.save);
    if (settingsRef.current.autoSave) timers.current.save = window.setTimeout(autosave, settingsRef.current.autosaveDelay);
  }, [autosave, post, scheduleCompile]);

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

  /** Clicks on links inside the rendered document: project files open in the editor instead of being fetched from the site. */
  const onPreviewClick = (e: React.MouseEvent) => {
    const href = linkHref(e.target);
    if (href === null) return;
    e.preventDefault(); // never let the browser resolve a project path against the app's URL
    const target = classifyLink(href, mainRef.current, (p) => contents.current.has(p));
    if (target.kind === "file") openFile(target.path);
    else if (target.kind === "external") window.open(target.url, "_blank", "noopener,noreferrer");
    else if (target.kind === "page") {
      const c = ctrl.current, svg = c?.svgElement, box = scroller.current, r = c?.pages[target.page - 1];
      if (!c || !svg || !box || !r) return;
      const vb = svg.viewBox.baseVal, rect = svg.getBoundingClientRect();
      if (!vb.width) return;
      const k = rect.width / vb.width;
      box.scrollTo({ top: box.scrollTop + (rect.top - box.getBoundingClientRect().top) + (r.y + target.y) * k - 24, behavior: "smooth" });
    } else if (href.trim() && !href.trim().startsWith("#")) setNotice(t("editor.status.linkMissing", { target: href.trim() }));
  };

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

  const createEntry = async (kind: "file" | "dir", wanted: string) => {
    const path = (await resolveTargets([{ path: wanted, kind }]))?.[0];
    if (!path) return;
    if (kind === "dir") { await createDir(id, path); post({ type: "tree" }); await refreshTree(); return; }
    await replaceFile(path, isTextFile(path) ? "" : new Uint8Array());
    await refreshTree();
    openFile(path);
  };

  const move = async (from: string, wanted: string) => {
    if (from === wanted) return;
    let to = wanted, replacedDir = false;
    try {
      const tree = await listTree(id);
      const kind = tree.dirs.includes(from) ? "dir" : "file";
      if (!under(wanted, from)) { // into itself: moveEntry refuses, nothing to ask about
        const dest = (await resolveTargets([{ path: wanted, kind, replaceable: !under(from, wanted) }]))?.[0];
        if (!dest) return;
        to = dest;
      }
      replacedDir = kind === "dir" && tree.dirs.includes(to);
      await flush();
      if (replacedDir) await replaceDir(id, from, to);
      else await moveEntry(id, from, to);
    } catch (e) { setNotice(t("editor.tree.moveFailed", { message: e instanceof Error ? e.message : String(e) })); await refreshTree(); return; }
    if (replacedDir) { post({ type: "remove", path: to }); applyRemove(to); }
    post({ type: "move", from, to });
    applyMove(from, to);
    await refreshTree();
    scheduleCompile();
  };

  const applyMove = (from: string, to: string) => {
    const { client } = getCompiler();
    const re = (p: string) => (under(p, from) ? to + p.slice(from.length) : p);
    // The open file is being replaced by the moved one: its editor has to load the new text.
    if (contents.current.has(activeRef.current) && under(activeRef.current, to)) setGen((g) => g + 1);
    for (const key of [...contents.current.keys()].filter((k) => under(k, from))) {
      const data = contents.current.get(key)!;
      contents.current.delete(key);
      contents.current.set(re(key), data);
      if (dirty.current.delete(key)) dirty.current.add(re(key));
      void client.removeFile(key);
      void client.setFile(re(key), data);
    }
    setTabs((ts) => [...new Set(ts.map(re))]);
    setActive(re);
    setPinned((p) => {
      if (!p || !under(p, from)) return p;
      try { localStorage.setItem(pinKey, re(p)); } catch { /* ignore */ }
      return re(p);
    });
    setLastTyp(re);
  };

  const applyRemove = (path: string) => {
    const { client } = getCompiler();
    for (const key of [...contents.current.keys()].filter((k) => under(k, path))) {
      contents.current.delete(key);
      dirty.current.delete(key);
      void client.removeFile(key);
    }
    setTabs((ts) => {
      const next = ts.filter((x) => !under(x, path));
      setActive((a) => (under(a, path) ? next.at(-1) ?? "" : a));
      return next;
    });
    setPinned((p) => (p && under(p, path) ? null : p));
    setLastTyp((l) => (under(l, path) ? [...contents.current.keys()].find((k) => k.endsWith(".typ")) ?? "" : l));
  };

  const remove = async (path: string) => {
    await flush().catch(() => undefined); // deleting must still work when the disk is full
    await removeEntry(id, path);
    post({ type: "remove", path });
    applyRemove(path);
    await refreshTree();
    scheduleCompile();
  };

  /* ---------- installed fonts ---------- */
  // Fonts are installed for every project. The ones this project's sources ask for are copied into compiler/fonts,
  // where the compiler picks them up and from where they travel with exports. Nothing there is ever overwritten.
  const installedFonts = useLibraryFonts();
  const copyingFonts = useRef(Promise.resolve());
  const copyUsedFonts = async () => {
    const paths = [...contents.current.keys()];
    const sources = paths.filter((p) => p.endsWith(".typ")).map((p) => contents.current.get(p)).filter((d): d is string => typeof d === "string");
    const copied: string[] = [];
    for (const font of usedFonts(sources, installedFonts)) {
      const folder = `${PROJECT_FONTS}/${fontSlug(font.family)}`;
      if (paths.some((p) => p.startsWith(`${folder}/`) && isFontFile(p))) continue;
      for (const f of font.files) if (!contents.current.has(`${folder}/${f.name}`)) await putFile(`${folder}/${f.name}`, decodeFile(f.name, f.data));
      copied.push(font.family);
    }
    if (!copied.length) return;
    await refreshTree();
    setNotice(t("editor.status.fontsCopied", { names: copied.join(", ") }));
    scheduleCompile();
  };
  useEffect(() => {
    if (!files.length || !installedFonts.length) return;
    const timer = window.setTimeout(() => {
      copyingFonts.current = copyingFonts.current.then(copyUsedFonts).catch((e) => setNotice(t("editor.status.pasteFailed", { message: e instanceof Error ? e.message : String(e) })));
    }, 600);
    return () => window.clearTimeout(timer);
    // Runs after edits (rev), tree changes and installs; it reads the latest contents when it does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, files, installedFonts]);
  /* ---------- fonts offered on the toolbar ---------- */
  const projectFontKey = files.filter((f) => isProjectFont(f.path)).map((f) => `${f.path}:${f.size}`).join("|");
  useEffect(() => {
    let live = true;
    void (async () => {
      const { client, ready } = getCompiler();
      await ready;
      const found: EditorFont[] = [];
      for (const path of [...contents.current.keys()].filter(isProjectFont)) {
        const data = contents.current.get(path) as Uint8Array;
        for (const name of await client.fontFamilies(data)) {
          if (!found.some((f) => f.name === name) || !/italic|bold/i.test(path)) {
            const at = found.findIndex((f) => f.name === name);
            found.splice(at < 0 ? found.length : at, at < 0 ? 0 : 1, { name, group: "project", key: `project:${id}:${path}:${data.length}`, load: async () => data });
          }
        }
      }
      if (live) setProjectFamilies(found);
    })().catch(() => undefined);
    return () => { live = false; };
  }, [projectFontKey, id]);
  const editorFonts = useMemo(() => {
    const installed = installedFonts.flatMap((font) => {
      const usable = font.files.filter((f) => isFontFile(f.name));
      const file = usable.find((f) => /regular/i.test(f.name) && !/italic/i.test(f.name)) ?? usable.find((f) => !/italic/i.test(f.name)) ?? usable[0];
      return file ? (font.names ?? [font.family]).map((name): EditorFont => ({ name, group: "installed", key: `installed:${name}:${file.data.length}`, load: async () => file.data })) : [];
    });
    const seen = new Set(installed.map((f) => f.name));
    return [...installed, ...[...projectFamilies, ...BUILTIN_FONTS].filter((f) => !seen.has(f.name))];
  }, [installedFonts, projectFamilies]);
  // Load the fonts the open file names, so the editor can show that text in them.
  useEffect(() => {
    let live = true;
    const source = contents.current.get(activeRef.current);
    if (typeof source !== "string") return;
    const wanted = new Set(textSpans(source).map((s) => familyName(argValue(s.args, "font"))?.toLowerCase()));
    for (const font of editorFonts) {
      const name = font.name.toLowerCase();
      if (wanted.has(name) && !fontFaces[name]) addFace(font.key, font.load).then((face) => { if (live) setFontFaces((old) => ({ ...old, [name]: face })); }, () => undefined);
    }
    return () => { live = false; };
  }, [rev, active, files, editorFonts]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- sync with other tabs ---------- */
  const receive = (m: SyncMessage) => {
    if (m.type === "hello") {
      for (const path of dirty.current) post({ type: "file", path, data: contents.current.get(path)! });
      return;
    }
    if (!loaded.current) { inbox.current.push(m); return; }
    if (m.type === "file") {
      const isNew = !contents.current.has(m.path);
      contents.current.set(m.path, m.data);
      dirty.current.delete(m.path); // the tab that made the change saves it
      void getCompiler().client.setFile(m.path, m.data);
      if (m.path === activeRef.current && typeof m.data === "string") editor.current?.applyRemote(m.data);
      if (isNew) void refreshTree();
    } else {
      if (m.type === "move") applyMove(m.from, m.to);
      if (m.type === "remove") applyRemove(m.path);
      void refreshTree();
    }
    scheduleRev();
    if (settingsRef.current.compileMode === "typing") scheduleCompile();
  };
  const receiveRef = useRef(receive); receiveRef.current = receive;

  useEffect(() => {
    const c = openSync(id);
    channel.current = c;
    if (c) c.onmessage = (e: MessageEvent<SyncMessage>) => receiveRef.current(e.data);
    c?.postMessage({ type: "hello" } satisfies SyncMessage);
    const offLibrary = onLibraryChanged(() => {
      void getProject(id).then((p) => {
        if (!p) dirty.current.clear(); // deleted elsewhere: saving would bring its files back
        setProject(p ?? null);
      });
    });
    const onStorage = (e: StorageEvent) => { if (e.key === pinKey) setPinned(e.newValue); };
    addEventListener("storage", onStorage);
    // Closed last, after the unmount save above has been queued.
    return () => { offLibrary(); removeEventListener("storage", onStorage); c?.close(); channel.current = null; };
  }, [id, pinKey]);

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
    if (!list.length) return;
    try {
      const targets = await resolveTargets(list.map((f) => ({ path: join(dir, f.name), kind: "file" as const })));
      if (!targets) return;
      for (const [i, f] of list.entries()) {
        const dest = targets[i];
        if (dest) await replaceFile(dest, decodeFile(dest, new Uint8Array(await f.arrayBuffer())));
      }
    } catch (e) { setNotice(t("editor.status.pasteFailed", { message: e instanceof Error ? e.message : String(e) })); }
    await refreshTree();
    scheduleCompile();
  };
  /**
   * Imports what was picked or dropped (folders included) under `dir`. A folder never overwrites or merges into one that
   * already exists: it gets the next free name. Empty folders are created too.
   */
  const importPicked = async (picked: Picked, dir: string) => {
    if (picked.tooMany) { setNotice(t("editor.status.uploadTooMany", { files: MAX_FILES, mb: Math.round(MAX_BYTES / 1048576) })); return; }
    if (!picked.files.length && !picked.dirs.length) return;
    try {
      const tree = await listTree(id);
      const plan = planImport(picked, dir, new Set([...tree.files.map((f) => f.path), ...tree.dirs]));
      // Only loose files can meet a taken name (folders already got a free one). Ask before anything is written.
      const targets = await resolveTargets(plan.files.map((f) => ({ path: f.dest, kind: "file" as const })), plan.dirs);
      if (!targets) return;
      for (const d of plan.dirs) await createDir(id, d);
      if (plan.dirs.length) post({ type: "tree" });
      const queue = plan.files.flatMap(({ file }, i) => (targets[i] ? [{ file, dest: targets[i]! }] : []));
      const count = queue.length;
      await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) await replaceFile(f.dest, decodeFile(f.dest, new Uint8Array(await f.file.arrayBuffer())));
      }));
      setNotice(plan.folders.length
        ? t("editor.status.uploadedFolder", { count, name: plan.folders.length === 1 ? plan.folders[0] : `${plan.folders.length}` })
        : t("editor.status.uploadedFiles", { count }));
    } catch (e) { setNotice(t("editor.status.pasteFailed", { message: e instanceof Error ? e.message : String(e) })); }
    await refreshTree();
    scheduleCompile();
  };
  /** The drop is read here, synchronously, and imported when the walk of the folders is done. */
  const importDrop = (dt: DataTransfer, dir: string) => { void readDrop(dt).then((picked) => importPicked(picked, dir)); };
  /**
   * Files pasted or dropped into the editor: stored in /assets/<kind> (created on demand, names kept unique) and inserted
   * at the cursor as an image, or as a link for anything that is not an image, on a line of their own.
   */
  /** Every file and folder path in the project. */
  const takenPaths = async () => { const tree = await listTree(id); return new Set([...tree.files.map((f) => f.path), ...tree.dirs]); };
  /** Stores one file under a name that is not taken yet; returns its path in the project. */
  const storeFile = async (file: File, taken: Set<string>): Promise<string> => {
    if (file.type.startsWith("image/") && !isInsertableImage(assetName(file.name, file.type))) file = (await convertToPng(file)) ?? file;
    const name = assetName(file.name, file.type), folder = assetDir(name, file.type);
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Nothing is awaited between picking the name and claiming it, so two pastes at once cannot get the same one.
    const dest = `${folder}/${uniqueName(name, (n) => taken.has(`${folder}/${n}`) || contents.current.has(`${folder}/${n}`))}`;
    taken.add(dest);
    await putFile(dest, decodeFile(dest, bytes));
    return dest;
  };
  /** Tells the person the name(s) a document has to use for fonts they just pasted or dropped. */
  const announceFonts = async (paths: string[]) => {
    const { client, ready } = getCompiler();
    await ready;
    const found = new Set<string>();
    for (const p of paths) for (const n of await client.fontFamilies(contents.current.get(p) as Uint8Array)) found.add(n);
    if (found.size) setNotice(t("editor.status.fontsAdded", { rules: [...found].map(fontRule).join("  ") }));
    scheduleCompile();
  };
  const pasteFiles = async (list: File[], at: number | null) => {
    const path = activeRef.current;
    if (!path || !(isTyp || isMd)) return;
    const lang = isMd ? "markdown" : "typst";
    const blocks: string[] = [], fonts: string[] = [];
    try {
      const taken = await takenPaths();
      for (const file of list) {
        const dest = await storeFile(file, taken);
        if (isProjectFont(dest)) fonts.push(dest); // a font is not something a document links to
        else blocks.push(snippetFor(lang, relativePath(path, dest), isInsertableImage(dest)));
      }
    } catch (e) { setNotice(t("editor.status.pasteFailed", { message: e instanceof Error ? e.message : String(e) })); }
    await refreshTree();
    if (fonts.length) await announceFonts(fonts);
    const v = view();
    if (blocks.length && v && activeRef.current === path) insertBlock(v, lang, blocks.join(lang === "markdown" ? "\n\n" : "\n"), at ?? undefined);
  };
  /**
   * Pictures found in pasted rich text: each is stored in /assets. The result has, per file, the path it was stored at,
   * or null when it could not be stored (the pasted markup then keeps a link or the alt text for it).
   */
  const storeImages = async (list: File[]): Promise<(string | null)[]> => {
    const out: (string | null)[] = [];
    try {
      const taken = await takenPaths();
      for (const file of list) {
        try {
          const dest = await storeFile(file, taken);
          out.push(isInsertableImage(dest) ? dest : null);
        } catch { out.push(null); }
      }
      await refreshTree();
    } catch { return list.map(() => null); }
    return out;
  };
  const requestUpload = (dir: string) => { uploadDir.current = dir; uploadInput.current?.click(); };
  const requestUploadFolder = (dir: string) => { uploadDir.current = dir; folderInput.current?.click(); };

  const replaceAll = (changes: [string, string][]) => {
    for (const [path, text] of changes) void putFile(path, text).catch(() => undefined);
    if (changes.some(([p]) => p === activeRef.current)) setGen((g) => g + 1); // reload editor text
    scheduleCompile();
  };

  /* ---------- export + present ---------- */
  const fail = (e: unknown) => setNotice(t("editor.status.exportFailed", { message: e instanceof Error ? e.message : String(e) }));
  const baseName = project?.name ?? "document";
  /** Ctrl+Shift+S: straight to PDF. The Export dialog offers every format. */
  const exportPdf = async () => {
    try { await flush(); await exportPdfFile(previewMain, baseName); } catch (e) { fail(e); }
  };
  const openExport = () => {
    const c = ctrl.current;
    setDlg({ kind: "export", pages: c?.pages.length ?? 0, current: c && scroller.current ? c.currentPage(scroller.current) : 0 });
  };

  const present = (from: "current" | "start") => {
    const c = ctrl.current, svg = c?.svgElement;
    if (!c || !svg || c.pages.length === 0) { setNotice(t("present.none")); return; }
    setPresenting({ svg, start: from === "start" ? 0 : c.currentPage(scroller.current!) });
  };

  const saveNow = async () => { try { await flush(); } catch { return; } if (settingsRef.current.compileMode === "save") void run(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (e.shiftKey) void exportPdf(); else void saveNow(); }
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k" && !e.defaultPrevented && !dlg && !toolsOff) { e.preventDefault(); openLink(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  /* ---------- derived ---------- */
  const activeData = active ? contents.current.get(active) : undefined;
  const activeText = typeof activeData === "string" ? activeData : "";
  /** An open SVG shows its own live drawing over the Typst preview, which keeps compiling underneath. */
  const isSvg = typeof activeData === "string" && /\.svg$/i.test(active);
  /** Markdown files get a live rendered preview next to the source, like Typst files do. */
  const isMd = typeof activeData === "string" && /\.(md|markdown)$/i.test(active);
  /** PDFs are shown read-only and take the whole work area. */
  const isPdf = activeData instanceof Uint8Array && /\.pdf$/i.test(active);
  const isTyp = typeof activeData === "string" && active.endsWith(".typ");
  // The same toolbar edits Typst and Markdown; each button inserts the syntax of the open file's language.
  const toolsOff = (isTyp && engine === "error") || !(isTyp || isMd);
  /** The project's pictures, for the image picker. Stable between renders so the picker's thumbnails are not rebuilt on every keystroke. */
  const projectImages = useMemo(() => files.filter((f) => isInsertableImage(f.path)), [files]);
  const getData = useCallback((p: string) => contents.current.get(p), []);
  const imageUrl = useMemo(
    () => (activeData instanceof Uint8Array && isImageFile(active) ? URL.createObjectURL(new Blob([activeData as BlobPart], { type: active.endsWith(".svg") ? "image/svg+xml" : undefined })) : null),
    [active, activeData],
  );
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);
  // Keep the Markdown preview aligned with the line at the top of the editor.
  useEffect(() => {
    if (!isMd) return;
    const v = editor.current?.view();
    if (!v) return;
    const el = v.scrollDOM;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const block = v.lineBlockAtHeight(el.scrollTop);
        const frac = block.height ? Math.min(1, Math.max(0, (el.scrollTop - block.top) / block.height)) : 0;
        mdPreview.current?.scrollToLine(v.state.doc.lineAt(block.from).number + frac);
      });
    };
    el.addEventListener("scroll", sync, { passive: true });
    return () => { cancelAnimationFrame(frame); el.removeEventListener("scroll", sync); };
  }, [isMd, active, gen]);
  const myDiags = useMemo(() => diags.filter((d) => !d.package && d.path.replace(/^\//, "") === active), [diags, active]);
  const errorCount = diags.filter((d) => d.severity === "error").length;
  const warnCount = diags.filter((d) => d.severity === "warning").length;
  const texts = useCallback((): [string, string][] => [...contents.current].filter((e): e is [string, string] => typeof e[1] === "string"), []);
  const view = () => editor.current?.view() ?? null;

  /**
   * Files dropped anywhere that has no drop behaviour of its own (toolbar, tabs, preview, the margins …) go to the end of
   * the open Typst / Markdown file; with no such file open (a PDF, an image, nothing) they are only stored in /assets. The editor itself drops at the pointer and the file tree uploads to a folder; both
   * handle their own events (see `handledByAnArea`), so those never reach here.
   */
  const [dropHint, setDropHint] = useState(false);
  const carriesFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  const handledByAnArea = (e: React.DragEvent) => !!(e.target as Element).closest?.('.cm-editor, [data-file-tree]');
  const canDrop = !dlg && !conflict;
  const saveToAssets = async (list: File[]) => {
    try {
      const taken = await takenPaths();
      const folders = new Set<string>();
      const fonts: string[] = [];
      for (const file of list) {
        const dest = await storeFile(file, taken);
        folders.add(dest.slice(0, dest.lastIndexOf("/")));
        if (isProjectFont(dest)) fonts.push(dest);
      }
      setNotice(t("editor.status.droppedToAssets", { count: list.length, dir: [...folders].join(", ") }));
      if (fonts.length) await announceFonts(fonts);
    } catch (e) { setNotice(t("editor.status.pasteFailed", { message: e instanceof Error ? e.message : String(e) })); }
    await refreshTree();
  };
  const dropAtEnd = async (list: File[]) => {
    const v = view();
    if (v && (isTyp || isMd)) await pasteFiles(list, v.state.doc.length);
    else await saveToAssets(list);
  };
  const dropProps = {
    // Capture phase: the tree stops the events it handles, so the hint is decided before they can be stopped.
    onDragOverCapture: (e: React.DragEvent) => { if (carriesFiles(e)) setDropHint(canDrop && !handledByAnArea(e)); },
    onDragOver: (e: React.DragEvent) => {
      if (!carriesFiles(e) || handledByAnArea(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = canDrop ? "copy" : "none";
    },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropHint(false); },
    onDrop: (e: React.DragEvent) => {
      setDropHint(false);
      if (!carriesFiles(e) || handledByAnArea(e)) return;
      e.preventDefault();
      if (!canDrop) return;
      if (hasDirectory(e.dataTransfer)) { importDrop(e.dataTransfer, ""); return; } // a folder can only be imported, as in a file manager
      const list = Array.from(e.dataTransfer.files);
      if (list.length) void dropAtEnd(list);
    },
  };
  // A file or link dropped on a page the app does not handle would make the browser open it and leave the editor.
  useEffect(() => {
    const stop = (e: DragEvent) => {
      const types = e.dataTransfer?.types ?? [];
      if (e.defaultPrevented || !(types.includes("Files") || types.includes("text/uri-list"))) return;
      if ((e.target as Element | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
      e.preventDefault();
    };
    window.addEventListener("dragover", stop); window.addEventListener("drop", stop);
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop); };
  }, []);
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
  const layoutItems: Menu["items"] = (["auto", "desktop", "mobile"] as LayoutMode[]).map((v) => ({ label: t(`settings.layouts.${v}`), checked: settings.layoutMode === v, onClick: () => updateSettings({ layoutMode: v }) }));

  /* ---------- insert ---------- */
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  const insertLang = isMd ? "markdown" : "typst";
  const insertImage = (src: ImageSource, opts: ImageOpts) => {
    const v = view(), path = activeRef.current;
    if (!v || !path || !(isTyp || isMd)) return;
    insertBlock(v, insertLang, imageMarkup(insertLang, "path" in src ? relativePath(path, src.path) : src.url, opts));
  };
  /** Downloads a picture from the web into /assets (Typst cannot load addresses). Fails when the site forbids other pages to read it. */
  const fetchImage = async (url: string): Promise<string> => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    let name = "image";
    try { name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "image"); } catch { /* keep the default */ }
    if (!blob.type.startsWith("image/") && !isInsertableImage(name)) throw new Error(t("editor.insert.notImage"));
    const dest = await storeFile(new File([blob], name, { type: blob.type }), await takenPaths());
    await refreshTree();
    return dest;
  };
  const insertTable = (rows: number, cols: number, header: boolean) => {
    const v = view();
    if (v && (isTyp || isMd)) insertBlock(v, insertLang, tableMarkup(insertLang, rows, cols, header));
  };
  const openLink = () => {
    const v = view();
    if (!v || !(isTyp || isMd)) return;
    const { from, to } = v.state.selection.main;
    setDlg({ kind: "link", selected: v.state.sliceDoc(from, to) });
  };
  const insertLink = (target: LinkTarget, text: string) => {
    const v = view(), path = activeRef.current;
    if (v && path) insertAtCursor(v, linkMarkup(insertLang, "path" in target ? relativePath(path, target.path) : target.url, text));
  };
  /** Typst: `//` in front of the line(s) (an empty line gets an empty comment to type into). Markdown: `<!-- … -->` around the selection. */
  const insertComment = () => {
    const v = view();
    if (!v) return;
    if (isMd) { wrapSelection(v, "<!-- ", " -->"); return; }
    const sel = v.state.selection.main;
    if (sel.empty && !v.state.doc.lineAt(sel.from).text.trim()) insertAtCursor(v, "// ");
    else toggleLinePrefix(v, "// ");
  };
  /** Without focusing the editor, so the Symbols window keeps the keyboard. */
  const insertSymbol = (c: string) => { const v = view(); if (v) v.dispatch(v.state.replaceSelection(c)); };
  const insertCodeBlock = () => {
    const v = view();
    if (!v) return;
    const { from, to } = v.state.selection.main;
    insertBlock(v, insertLang, codeBlockMarkup(v.state.sliceDoc(from, to)));
  };
  const imageItems: Menu["items"] = [
    { label: t("editor.insert.imageUpload"), disabled: toolsOff, onClick: () => imageInput.current?.click() },
    { label: t("editor.insert.imageFiles"), disabled: toolsOff, onClick: () => setDlg({ kind: "image", tab: "files" }) },
    { label: t("editor.insert.imageUrl"), disabled: toolsOff, onClick: () => setDlg({ kind: "image", tab: "url" }) },
  ];

  /* ---------- menus ---------- */
  const presentItems: Menu["items"] = [
    { label: t("present.fromCurrent"), onClick: () => present("current") },
    { label: t("present.fromStart"), onClick: () => present("start") },
  ];
  const menus: Menu[] = [
    { label: t("editor.menu.file"), items: [
      { label: t("editor.file.newFile"), onClick: () => askPrompt(t("editor.file.newFilePrompt"), "", (v) => void createEntry("file", v.trim().replace(/^\/+/, ""))) },
      { label: t("editor.tree.newFolder"), onClick: () => askPrompt(t("editor.tree.newFolder"), "", (v) => void createEntry("dir", v.trim().replace(/^\/+/, ""))) },
      { label: t("editor.file.upload"), onClick: () => requestUpload("") },
      { label: t("editor.file.uploadFolder"), onClick: () => requestUploadFolder("") },
      { label: t("editor.file.rename"), disabled: !active, onClick: () => askPrompt(t("editor.file.renamePrompt"), active, (v) => void move(active, v.trim().replace(/^\/+/, ""))) },
      { label: t("editor.file.delete"), disabled: !active, onClick: () => askDelete(active, "file") },
      "sep", { label: t("editor.file.save"), shortcut: "Ctrl-S", onClick: () => void saveNow() }, "sep",
      { label: t("editor.file.exportMenu"), onClick: openExport },
    ] },
    { label: t("editor.menu.edit"), items: [
      { label: t("editor.edit.undo"), shortcut: "Ctrl-Z", onClick: () => { const v = view(); if (v) undo(v); } },
      { label: t("editor.edit.redo"), shortcut: "Shift-Ctrl-Z", onClick: () => { const v = view(); if (v) redo(v); } },
      "sep",
      { label: t("editor.edit.find"), shortcut: "Ctrl-F", onClick: () => { const v = view(); if (v) openSearchPanel(v); } },
      { label: t("editor.edit.findInProject"), onClick: () => setPanel("search") },
      { label: t("editor.edit.goToLine"), shortcut: "Ctrl-G", onClick: () => { const v = view(); if (v) cmGotoLine(v); } },
    ] },
    { label: t("editor.menu.insert"), items: [
      { label: t("editor.insert.image"), items: imageItems },
      { label: t("editor.insert.table"), panel: (done) => <TablePicker onPick={(r, c, h) => { insertTable(r, c, h); done(); }} /> },
      { label: t("editor.insert.link"), shortcut: `${mod}K`, disabled: toolsOff, onClick: openLink },
      { label: t("editor.insert.comment"), disabled: toolsOff, onClick: insertComment },
      { label: t("editor.insert.symbols"), disabled: toolsOff, onClick: () => setDlg({ kind: "symbols" }) },
      "sep",
      { label: t("editor.insert.rule"), disabled: toolsOff, onClick: () => { const v = view(); if (v) insertBlock(v, insertLang, ruleMarkup(insertLang)); } },
      { label: t("editor.insert.codeBlock"), disabled: toolsOff, onClick: insertCodeBlock },
      ...(isMd ? [] : [
        { label: t("editor.insert.equation"), disabled: toolsOff, onClick: () => { const v = view(); if (v) wrapSelection(v, "$ ", " $"); } },
        { label: t("editor.insert.footnote"), disabled: toolsOff, onClick: () => { const v = view(); if (v) wrapSelection(v, "#footnote[", "]"); } },
        { label: t("editor.insert.pageBreak"), disabled: toolsOff, onClick: () => { const v = view(); if (v) insertBlock(v, "typst", "#pagebreak()"); } },
      ] as Menu["items"]),
    ] },
    { label: t("editor.menu.view"), items: [
      { label: t("editor.view.panels"), items: [
        { label: t("editor.view.filesPanel"), checked: panel === "files", onClick: () => togglePanel("files") },
        { label: t("editor.view.searchPanel"), checked: panel === "search", onClick: () => togglePanel("search") },
        { label: t("editor.view.outlinePanel"), checked: panel === "outline", onClick: () => togglePanel("outline") },
        { label: t("editor.view.improvePanel"), checked: panel === "improve", onClick: () => togglePanel("improve") },
      ] },
      "sep",
      ...(mobile ? [
        { label: t("mobile.showEditor"), checked: mview === "editor", onClick: () => setMview("editor") },
        { label: t("mobile.showPreview"), checked: mview === "preview", onClick: () => setMview("preview") },
      ] as Menu["items"] : [
        { label: t("editor.view.editorOnly"), checked: layout === "editor", onClick: () => setLayout("editor") },
        { label: t("editor.view.previewOnly"), checked: layout === "preview", onClick: () => setLayout("preview") },
        { label: t("editor.view.both"), checked: layout === "both", onClick: () => setLayout("both") },
      ] as Menu["items"]),
      "sep",
      { label: t("settings.layout"), hint: t(`settings.layouts.${settings.layoutMode}`), items: layoutItems },
      "sep",
      { label: t("editor.view.zoomIn"), onClick: () => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2))) },
      { label: t("editor.view.zoomOut"), onClick: () => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2))) },
      "sep",
      { label: t("present.button"), items: presentItems },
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
    <button key={label} title={label} aria-label={label} onClick={onClick} disabled={toolsOff} className="shrink-0 rounded p-1.5 text-muted hover:bg-sunken hover:text-fg disabled:opacity-40">{icon}</button>
  );
  const fmt = isMd
    ? { bold: () => toggleFormat(view()!, "bold", "markdown"), italic: () => toggleFormat(view()!, "italic", "markdown"), underline: () => toggleFormat(view()!, "underline", "markdown"), strike: () => wrapSelection(view()!, "~~"), bullets: () => toggleLinePrefix(view()!, "- "), numbers: () => toggleLinePrefix(view()!, "1. "), quote: () => toggleLinePrefix(view()!, "> ") }
    : { bold: () => toggleFormat(view()!, "bold", "typst"), italic: () => toggleFormat(view()!, "italic", "typst"), underline: () => toggleFormat(view()!, "underline", "typst"), strike: () => wrapSelection(view()!, "#strike[", "]"), bullets: () => toggleLinePrefix(view()!, "- "), numbers: () => toggleLinePrefix(view()!, "+ "), quote: () => wrapSelection(view()!, "#quote(block: true)[", "]") };
  const lang = isMd ? "markdown" : "typst";
  const heading = (size: number) => (
    <HeadingControl size={size} level={headingLevel} disabled={toolsOff} cycleLabel={t("editor.toolbar.headingCycle")} menuLabel={t("editor.toolbar.headingMenu")}
      normalLabel={t("editor.toolbar.normalText")} levelLabel={(level) => t("editor.toolbar.headingLevel", { level })}
      onCycle={() => view() && cycleHeading(view()!, lang)} onPick={(level) => view() && setHeading(view()!, lang, level)} />
  );
  const syncHeading = () => {
    const v = view();
    setHeadingLevel(v && (isTyp || isMd) ? headingLevelAt(v.state, lang) : 0);
    if (!v || !isTyp) return;
    const { from, to } = v.state.selection.main;
    const at = styleAt(v.state.doc.toString(), from, to);
    const next = { font: familyName(at.font) ?? DEFAULT_FONT, size: parseFloat(at.size ?? "") || 11 };
    setTextStyle((old) => (old.font === next.font && old.size === next.size ? old : next));
  };
  /** The toolbar's font, size and colour: rewrites the selection (or the document's `#set text` rule). */
  const applyStyle = (patch: StylePatch, wholeDocument: boolean) => {
    const v = view();
    if (!v) return;
    const source = v.state.doc.toString(), { from, to } = v.state.selection.main;
    if (wholeDocument) {
      const r = computeDocumentStyle(source, patch);
      if (r) v.dispatch({ changes: r, userEvent: "input.format" });
    } else {
      const r = computeStyle(source, from, to, patch);
      if (!r) { if (from !== to || Object.values(patch).some(Boolean)) setNotice(t("editor.font.cannot")); return; }
      v.dispatch({ changes: { from: r.from, to: r.to, insert: r.insert }, selection: { anchor: r.selFrom, head: r.selTo }, userEvent: "input.format" });
    }
    v.focus();
    syncHeading();
  };
  const run1 = (f: () => void) => () => { if (view()) f(); };
  /** One button of the main toolbar. Which ones appear is decided in Settings (toolbarHidden). */
  const renderTool = (x: ToolInfo, size: number) => {
    const Icon = x.icon, icon = <Icon size={size} />, name = t(`editor.toolbar.${x.id}`);
    switch (x.id) {
      case "bold": return tool(`${name} (${mod}B)`, run1(fmt.bold), icon);
      case "italic": return tool(`${name} (${mod}I)`, run1(fmt.italic), icon);
      case "underline": return tool(`${name} (${mod}U)`, run1(fmt.underline), icon);
      case "strike": return tool(name, run1(fmt.strike), icon);
      case "heading": return <Fragment key={x.id}>{heading(size)}</Fragment>;
      case "bullets": return tool(name, run1(fmt.bullets), icon);
      case "numbers": return tool(name, run1(fmt.numbers), icon);
      case "quote": return tool(name, run1(fmt.quote), icon);
      case "math": return tool(name, () => view() && wrapSelection(view()!, "$"), icon);
      case "code": return tool(name, () => view() && wrapSelection(view()!, "`"), icon);
      case "reference": return tool(name, () => view() && insertAtCursor(view()!, "@"), icon);
      case "image": return <ToolbarMenu key={x.id} label={name} icon={icon} disabled={toolsOff}>{(close) => <MenuList items={imageItems} onPick={close} />}</ToolbarMenu>;
      case "table": return <ToolbarMenu key={x.id} label={name} icon={icon} disabled={toolsOff}>{(close) => <TablePicker onPick={(r, c, h) => { insertTable(r, c, h); close(); }} />}</ToolbarMenu>;
      case "link": return tool(`${name} (${mod}K)`, openLink, icon);
      case "comment": return tool(name, insertComment, icon);
      case "symbols": return tool(name, () => setDlg({ kind: "symbols" }), icon);
      case "rule": return tool(name, () => { const v = view(); if (v) insertBlock(v, insertLang, ruleMarkup(insertLang)); }, icon);
    }
  };
  /** The visible buttons, with a thin separator between two groups that both have something to show. */
  const toolbarItems = (size: number) => {
    const hidden = hiddenToolSet(settings.toolbarHidden);
    // Math and references exist only in Typst, so they are left out for Markdown.
    const groups = TOOL_GROUPS.map((g) => g.tools.filter((x) => !hidden.has(x.id) && !(x.typstOnly && isMd)).map((x) => renderTool(x, size))).filter((g) => g.length);
    return groups.flatMap((g, i) => [...(i ? [<span key={`sep-${i}`} aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />] : []), ...g]);
  };
  // Fonts exist only in Typst. They lead the toolbar, as in a word processor.
  const fontControls = isTyp ? <FontControls key="font" fonts={editorFonts} font={textStyle.font} size={textStyle.size} disabled={toolsOff} onApply={applyStyle} onMore={() => { setFontView({ page: "browse" }); setDlg({ kind: "fonts" }); }} /> : null;
  const withFonts = (items: React.ReactNode[]) => (fontControls ? [fontControls, ...items] : items);
  const mobileTools = withFonts(toolbarItems(18)), desktopTools = withFonts(toolbarItems(16));
  // A PDF has no source to show beside it: it fills the work area and the Typst preview steps aside.
  const showEditor = isPdf || (mobile ? mview === "editor" : layout !== "preview"), showPreview = !isPdf && (mobile ? mview === "preview" : layout !== "editor");
  const sidebarOpen = mobile ? mview === "sidebar" && !!panel : !!panel;
  const previewLabel = pinned ? t("editor.status.previewingPinned", { name: previewMain }) : t("editor.status.previewing", { name: previewMain });

  return (
    <div className="flex h-full flex-col" {...dropProps}>
      {dropHint && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-50 m-2 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent/10">
          <span className="max-w-[80%] truncate rounded-md bg-surface px-4 py-2 text-sm font-medium shadow-lg">{isTyp || isMd ? t("editor.status.dropHint", { name: base(active) }) : t("editor.status.dropHintAssets", { dir: ASSETS_DIR })}</span>
        </div>
      )}
      <TopBar
        compact={mobile}
        menus={menus}
        leading={<BrandNavigation mode="back" onClick={() => navigate("/")} label={t("editor.back")} />}
        center={mobile ? <span className="text-fg">{project?.name}</span> : <>{project?.name} <span className="mx-1">›</span> <span className="text-fg">{active || "—"}</span></>}
        right={<>
          {!settings.autoSave && (
            <button onClick={() => void saveNow()} disabled={!unsaved} title="Ctrl + S"
              className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-accent-fg disabled:bg-sunken disabled:text-muted">
              {unsaved ? t("editor.file.save") : t("editor.status.saved")}
            </button>
          )}
          <span className="hidden min-w-36 text-right text-xs tabular-nums text-muted lg:inline-block" aria-live="polite">
            {status.compiling ? t("editor.status.compiling") : status.failed ? t("editor.status.failed") : status.ms !== undefined ? t("editor.status.compiled", { ms: status.ms }) : ""}
          </span>
          <DropdownButton compact={mobile} label={t("present.button")} icon={<Play size={14} />} items={presentItems} onMain={() => present("current")} mainLabel={t("present.fromCurrent")} />
          <button onClick={openExport} aria-label={t("editor.file.export")} title={t("editor.file.exportMenu")}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm font-medium hover:bg-sunken">
            <Download size={14} />{!mobile && <span>{t("editor.file.export")}</span>}
          </button>
        </>}
      />

      <div className="flex min-h-0 flex-1">
        <AppRail current="editor" onFonts={() => setDlg({ kind: "fonts" })} onSettings={() => setDlg({ kind: "settings" })} tools={<>
          {rail("files", t("editor.panels.files"), <FolderTree size={19} />)}
          {rail("search", t("editor.panels.search"), <Search size={19} />)}
          {rail("outline", t("editor.panels.outline"), <ListTree size={19} />)}
          {rail("improve", t("editor.panels.improve"), <Bug size={19} />, errorCount + missing.length)}
        </>} />

        {sidebarOpen && (
          <aside aria-label="Sidebar" className={`flex flex-col border-line bg-surface ${mobile ? "min-w-0 flex-1" : "w-64 shrink-0 border-r"}`}>
            {mobile && (
              <button onClick={() => setMview(lastMain.current)} className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2.5 text-left text-sm text-muted hover:text-fg">
                <ArrowLeft size={16} /> {t("mobile.back")}
              </button>
            )}
            <div className="flex min-h-0 flex-1 flex-col">
            {panel === "files" && <FileTree files={files} dirs={dirs} active={active} pinned={pinned}
              onOpen={(p) => openFile(p)} onCreate={(k, p) => void createEntry(k, p)} onMove={(a, b) => void move(a, b)} onDelete={askDelete}
              onDuplicate={(p) => void duplicate(p)} onDownload={downloadFile} onUploadRequest={requestUpload} onUploadFolderRequest={requestUploadFolder} onUploadDrop={importDrop} onPin={pin} onMoveTo={moveTo} touch={mobile} />}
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
                  <>{mobileTools}</>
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
          {!mobile && settings.showToolbar && desktopTools.length > 0 && (
            <div className="flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line bg-surface px-2" role="toolbar" aria-label="Formatting">
              {desktopTools}
            </div>
          )}

          {saveError && (
            <p role="alert" className="shrink-0 bg-danger px-3 py-1.5 text-sm text-white">
              {t("editor.status.saveFailed", { message: saveError })}{" "}
              <button className="underline" onClick={autosave}>{t("editor.status.retry")}</button>
            </p>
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
                  : isPdf ? <Suspense fallback={null}><PdfViewer data={activeData as Uint8Array} name={base(active)} /></Suspense>
                  : typeof activeData === "string" ? <CodeEditor ref={editor} docKey={`${id}:${active}:${gen}`} path={active} initial={activeText} dark={dark} opts={editorOpts} diagnostics={myDiags} onChange={onEdit} onSelection={syncHeading} fontFaces={fontFaces} onFiles={isTyp || isMd ? (f, at) => void pasteFiles(f, at) : undefined} onImages={isTyp || isMd ? storeImages : undefined} onDropFolders={(dt) => importDrop(dt, "")} />
                  : <p className="p-4 text-sm text-muted">{active ? t("editor.status.binary") : t("editor.status.noFile")}</p>}
              </div>
            </section>
            {showEditor && showPreview && !mobile && (
              <div role="separator" aria-orientation="vertical" aria-label={t("editor.resize")} onPointerDown={startDrag} className="w-1.5 shrink-0 cursor-col-resize bg-line hover:bg-accent" />
            )}
            <section aria-label="Preview" className={`relative flex min-w-0 flex-1 flex-col ${showPreview ? "" : "hidden"}`}>
              <div className={`h-8 shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-3 text-xs text-muted ${mobile ? "hidden" : "flex"}`}>
                <span className="flex min-w-0 items-center gap-1.5 truncate">{pinned && <Pin size={12} className="shrink-0 text-accent" />}<span className="truncate">{isSvg ? t("editor.svg.label", { name: base(active) }) : isMd ? t("editor.md.label", { name: base(active) }) : previewMain ? previewLabel : ""}</span></span>
                <span className="flex shrink-0 items-center gap-1">
                  {!isSvg && !isMd && errorCount > 0 && <span className="text-danger">{t("editor.status.errors", { count: errorCount })}</span>}
                  {!isSvg && !isMd && warnCount > 0 && <span>{t("editor.status.warnings", { count: warnCount })}</span>}
                  <button aria-label={t("editor.view.zoomOut")} title={t("editor.view.zoomOut")} onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} className="rounded p-1 hover:bg-sunken hover:text-fg"><Minus size={14} /></button>
                  <span className="w-10 text-center" aria-label={t("editor.zoom")}>{Math.round(zoom * 100)}%</span>
                  <button aria-label={t("editor.view.zoomIn")} title={t("editor.view.zoomIn")} onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))} className="rounded p-1 hover:bg-sunken hover:text-fg"><Plus size={14} /></button>
                </span>
              </div>
              <div ref={scroller} className={`min-h-0 flex-1 overflow-auto bg-sunken ${mobile ? "p-2" : "p-4"}`}>
                <div ref={pageHost} onClick={onPreviewClick} className={`typst-preview ${settings.invertPreview ? "night" : ""}`} />
              </div>
              {!previewMain && engine === "ready" && <p className="absolute inset-0 top-0 flex items-center justify-center p-6 text-center text-sm text-muted">{t("editor.status.noMain")}</p>}
              {engine !== "ready" && (
                <div className={`absolute inset-0 flex items-center justify-center bg-sunken/90 p-6 text-center ${mobile ? "" : "top-8"}`}>
                  {engine === "error" ? (
                    <div><p className="mb-1">{t("editor.status.engineFailed")}</p>
                      {engineError && <p className="mb-3 max-w-md font-mono text-xs text-muted break-words">{engineError}</p>}
                      <Button onClick={() => setRetry((n) => n + 1)}>{t("editor.status.retry")}</Button></div>
                  ) : (
                    <div className="w-64"><p className="font-medium">{t("editor.status.loadingEngine")}</p>
                      <div className="mt-3 h-1.5 rounded-full bg-line"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
                      <p className="mt-3 text-xs text-muted">{t("editor.status.loadingHint")}</p></div>
                  )}
                </div>
              )}
              {status.error && <p role="alert" className="absolute inset-x-0 bottom-0 bg-danger px-3 py-1.5 text-sm text-white">{status.error}</p>}
              {isSvg && <div className={`absolute inset-x-0 bottom-0 z-10 bg-sunken ${mobile ? "top-0" : "top-8"}`}><SvgPreview source={activeText} zoom={zoom} /></div>}
              {isMd && (
                <div className={`absolute inset-x-0 bottom-0 z-10 bg-sunken ${mobile ? "top-0" : "top-8"}`}>
                  <Suspense fallback={null}>
                    <MarkdownPreview ref={mdPreview} source={activeText} path={active} zoom={zoom} getFile={(p) => contents.current.get(p)} onOpenFile={(p) => openFile(p)} />
                  </Suspense>
                </div>
              )}
            </section>
          </div>
        </main>
      </div>

      <input ref={uploadInput} type="file" multiple hidden onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? []), uploadDir.current); e.target.value = ""; }} />
      <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={(e) => { void pasteFiles(Array.from(e.target.files ?? []), null); e.target.value = ""; }} />
      <input ref={(el) => { folderInput.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden onChange={(e) => { void importPicked(pickedFromInput(Array.from(e.target.files ?? [])), uploadDir.current); e.target.value = ""; }} />

      {presenting && <Presenter svg={presenting.svg} pages={ctrl.current?.pages ?? []} start={presenting.start} onClose={() => setPresenting(null)} />}
      {/* Over the editor rather than a page change: the editor keeps its state, and what is added compiles at once. */}
      {dlg?.kind === "fonts" && (
        <div role="dialog" aria-modal="true" aria-label={t("fonts.title")} className="fixed inset-0 z-40">
          <Suspense fallback={<div className="h-full bg-bg" />}>
            <FontStore view={fontView} onView={setFontView} onBack={() => setDlg(null)} />
          </Suspense>
        </div>
      )}
      {dlg?.kind === "settings" && <SettingsDialog onClose={() => setDlg(null)} />}
      {dlg?.kind === "confirm" && (
        <Dialog title={dlg.title} onClose={() => setDlg(null)} footer={<><Button variant="ghost" onClick={() => setDlg(null)}>{t("common.cancel")}</Button><Button variant="danger" onClick={() => { dlg.onOk(); setDlg(null); }}>{t("common.delete")}</Button></>}>
          <p className="text-sm text-muted">{dlg.body}</p>
        </Dialog>
      )}
      {dlg?.kind === "export" && (
        <ExportDialog projectId={id} baseName={baseName} main={previewMain} pageCount={dlg.pages} currentPage={dlg.current} flush={flush} onClose={() => setDlg(null)} />
      )}
      {dlg?.kind === "image" && (
        <ImageDialog lang={insertLang} images={projectImages} getData={getData} tab={dlg.tab} onUpload={() => imageInput.current?.click()}
          onInsert={insertImage} onFetch={fetchImage} onClose={() => setDlg(null)} />
      )}
      {dlg?.kind === "link" && <LinkDialog selected={dlg.selected} files={files} onInsert={insertLink} onClose={() => setDlg(null)} />}
      {dlg?.kind === "symbols" && <SymbolsDialog onInsert={insertSymbol} onClose={() => setDlg(null)} />}
      {dlg?.kind === "prompt" && <PromptDialog {...dlg} onClose={() => setDlg(null)} />}
      {conflict && <ConflictDialog key={conflict.key} conflict={conflict} onAnswer={conflict.done} />}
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
