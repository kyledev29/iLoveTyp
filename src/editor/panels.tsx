import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, CaseSensitive, Eye, EyeOff, FilePlus2, FileText, Folder, Image as ImageIcon, Pencil, Regex, Trash2, Upload, WholeWord, XCircle } from "lucide-react";
import { useI18n } from "../i18n";
import type { FileEntry } from "../project/fs";
import { isImageFile } from "../project/fs";
import type { Diagnostic, MissingPackageInfo } from "../compiler/protocol";

export function PanelShell({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex gap-0.5">{actions}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}
export const IconBtn = ({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) => (
  <button title={label} aria-label={label} onClick={onClick} className="rounded p-1.5 text-muted hover:bg-sunken hover:text-fg">{children}</button>
);

/* ------------------------------- Files ------------------------------- */
interface Node { name: string; path: string; children?: Node[] }
function buildTree(files: FileEntry[]): Node[] {
  const root: Node = { name: "", path: "", children: [] };
  for (const f of files) {
    let cur = root;
    const parts = f.path.split("/");
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (i === parts.length - 1) cur.children!.push({ name: part, path });
      else {
        let d = cur.children!.find((c) => c.children && c.name === part);
        if (!d) cur.children!.push((d = { name: part, path, children: [] }));
        cur = d;
      }
    });
  }
  const sort = (n: Node) => { n.children?.sort((a, b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name)); n.children?.forEach(sort); };
  sort(root);
  return root.children!;
}

export function FilesPanel(p: {
  files: FileEntry[]; active: string; main: string;
  onOpen: (path: string) => void; onSetMain: (path: string) => void;
  onNew: () => void; onUpload: () => void; onRename: (path: string) => void; onDelete: (path: string) => void;
}) {
  const { t } = useI18n();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildTree(p.files), [p.files]);

  const row = (n: Node, depth: number): ReactNode => {
    const pad = { paddingLeft: 8 + depth * 14 };
    if (n.children) {
      const isClosed = closed.has(n.path);
      return (
        <div key={n.path}>
          <button style={pad} className="flex w-full items-center gap-1.5 py-1.5 pr-2 text-left text-sm hover:bg-sunken"
            onClick={() => setClosed((s) => { const x = new Set(s); isClosed ? x.delete(n.path) : x.add(n.path); return x; })}>
            {isClosed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}<Folder size={15} className="text-accent" />{n.name}
          </button>
          {!isClosed && n.children.map((c) => row(c, depth + 1))}
        </div>
      );
    }
    const isTyp = n.path.endsWith(".typ");
    const Icon = isImageFile(n.path) ? ImageIcon : FileText;
    return (
      <div key={n.path} style={pad} className={`group flex items-center gap-1.5 pr-1 ${p.active === n.path ? "bg-sunken font-medium" : "hover:bg-sunken"}`}>
        <button className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left text-sm" onClick={() => p.onOpen(n.path)}>
          <Icon size={15} className="shrink-0 text-muted" /><span className="truncate">{n.name}</span>
        </button>
        <span className="flex opacity-0 focus-within:opacity-100 group-hover:opacity-100">
          <IconBtn label={t("common.rename")} onClick={() => p.onRename(n.path)}><Pencil size={13} /></IconBtn>
          <IconBtn label={t("common.delete")} onClick={() => p.onDelete(n.path)}><Trash2 size={13} /></IconBtn>
        </span>
        {isTyp && (
          <button title={t("editor.files.setMain")} aria-label={t("editor.files.setMain")} aria-pressed={p.main === n.path}
            onClick={() => p.onSetMain(n.path)} className={`rounded p-1.5 ${p.main === n.path ? "text-accent" : "text-muted opacity-0 hover:text-fg group-hover:opacity-100"}`}>
            {p.main === n.path ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
        )}
      </div>
    );
  };

  return (
    <PanelShell title={t("editor.panels.files")} actions={<>
      <IconBtn label={t("editor.file.newFile")} onClick={p.onNew}><FilePlus2 size={16} /></IconBtn>
      <IconBtn label={t("editor.file.upload")} onClick={p.onUpload}><Upload size={16} /></IconBtn>
    </>}>
      <div className="py-1">{tree.map((n) => row(n, 0))}</div>
    </PanelShell>
  );
}

/* ------------------------------- Search ------------------------------- */
export interface Hit { path: string; line: number; col: number; text: string }
export function SearchPanel(p: {
  texts: () => [string, string][]; rev: number;
  onOpen: (path: string, line: number, col: number) => void;
  onReplaceAll: (changes: [string, string][]) => void;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState(""); const [rep, setRep] = useState("");
  const [cs, setCs] = useState(false); const [rx, setRx] = useState(false); const [ww, setWw] = useState(false);

  const re = useMemo(() => {
    if (!q) return null;
    try {
      let src = rx ? q : q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (ww) src = `\\b(?:${src})\\b`;
      return new RegExp(src, cs ? "g" : "gi");
    } catch { return "invalid" as const; }
  }, [q, cs, rx, ww]);

  const hits = useMemo(() => {
    if (!re || re === "invalid") return [] as Hit[];
    const out: Hit[] = [];
    for (const [path, text] of p.texts()) {
      text.split("\n").forEach((line, i) => {
        for (const m of line.matchAll(re)) {
          if (m[0] === "") continue;
          if (out.length < 500) out.push({ path, line: i + 1, col: m.index ?? 0, text: line.trim().slice(0, 140) });
        }
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [re, p.rev]);

  const replaceAll = () => {
    if (!re || re === "invalid") return;
    const changes: [string, string][] = [];
    for (const [path, text] of p.texts()) { const next = text.replace(re, rep); if (next !== text) changes.push([path, next]); }
    if (changes.length) p.onReplaceAll(changes);
  };
  const tog = (on: boolean, set: (v: boolean) => void, label: string, icon: ReactNode) => (
    <button title={label} aria-label={label} aria-pressed={on} onClick={() => set(!on)} className={`rounded p-1 ${on ? "bg-accent text-accent-fg" : "text-muted hover:text-fg"}`}>{icon}</button>
  );
  const grouped = useMemo(() => { const m = new Map<string, Hit[]>(); hits.forEach((h) => m.set(h.path, [...(m.get(h.path) ?? []), h])); return [...m]; }, [hits]);

  return (
    <PanelShell title={t("editor.panels.search")}>
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex items-center gap-1 rounded-md border border-line bg-bg px-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("editor.search.find")} aria-label={t("editor.search.find")} className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none" />
          {tog(cs, setCs, t("editor.search.case"), <CaseSensitive size={15} />)}
          {tog(ww, setWw, t("editor.search.word"), <WholeWord size={15} />)}
          {tog(rx, setRx, t("editor.search.regex"), <Regex size={15} />)}
        </div>
        <div className="flex gap-2">
          <input value={rep} onChange={(e) => setRep(e.target.value)} placeholder={t("editor.search.replace")} aria-label={t("editor.search.replace")} className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5 text-sm" />
          <button onClick={replaceAll} disabled={!hits.length} className="rounded-md border border-line px-2 text-sm hover:bg-sunken disabled:opacity-40">{t("editor.search.replaceAll")}</button>
        </div>
        {re === "invalid" && <p role="alert" className="text-xs text-danger">{t("editor.search.invalid")}</p>}
        {q && re !== "invalid" && <p className="text-xs text-muted" aria-live="polite">{t("editor.search.count", { count: hits.length })}</p>}
      </div>
      {grouped.map(([path, hs]) => (
        <div key={path}>
          <div className="bg-sunken px-3 py-1 text-xs font-medium text-muted">{path}</div>
          {hs.map((h, i) => (
            <button key={i} onClick={() => p.onOpen(h.path, h.line, h.col)} className="block w-full truncate px-3 py-1 text-left font-mono text-xs hover:bg-sunken">
              <span className="mr-2 text-muted">{h.line}</span>{h.text}
            </button>
          ))}
        </div>
      ))}
    </PanelShell>
  );
}

/* ------------------------------- Outline ------------------------------- */
export function OutlinePanel({ text, onJump }: { text: string; onJump: (line: number) => void }) {
  const { t } = useI18n();
  const items = useMemo(() => {
    const out: { level: number; title: string; line: number }[] = [];
    let fence = false;
    text.split("\n").forEach((l, i) => {
      if (l.trimStart().startsWith("```")) fence = !fence;
      const m = !fence && /^(={1,6})\s+(.+?)\s*$/.exec(l);
      if (m) out.push({ level: m[1].length, title: m[2], line: i + 1 });
    });
    return out;
  }, [text]);
  return (
    <PanelShell title={t("editor.panels.outline")}>
      {items.length === 0 && <p className="p-3 text-sm text-muted">{t("editor.outline.empty")}</p>}
      {items.map((h, i) => (
        <button key={i} onClick={() => onJump(h.line)} style={{ paddingLeft: 12 + (h.level - 1) * 14 }} className="block w-full truncate py-1.5 pr-3 text-left text-sm hover:bg-sunken">{h.title}</button>
      ))}
    </PanelShell>
  );
}

/* ------------------------------- Problems ------------------------------- */
export function ProblemsPanel(p: { diagnostics: Diagnostic[]; missing: MissingPackageInfo[]; onOpen: (path: string, line: number, col: number) => void }) {
  const { t } = useI18n();
  const mine = p.diagnostics.filter((d) => !d.package);
  return (
    <PanelShell title={t("editor.panels.improve")}>
      {p.missing.map((m) => (
        <div key={m.spec} className="flex gap-2 border-b border-line p-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
          <div><div className="font-mono text-xs">{m.spec}</div><div className="text-muted">{t(`editor.problems.${m.reason}`)}</div></div>
        </div>
      ))}
      {mine.length === 0 && p.missing.length === 0 && <p className="p-3 text-sm text-muted">{t("editor.problems.none")}</p>}
      {mine.map((d, i) => (
        <button key={i} onClick={() => p.onOpen(d.path.replace(/^\//, ""), d.from.line + 1, d.from.col)} className="flex w-full gap-2 border-b border-line p-3 text-left text-sm hover:bg-sunken">
          {d.severity === "warning" ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-500" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-danger" />}
          <div className="min-w-0"><div>{d.message}</div><div className="text-xs text-muted">{d.path.replace(/^\//, "")}:{d.from.line + 1}</div></div>
        </button>
      ))}
    </PanelShell>
  );
}
