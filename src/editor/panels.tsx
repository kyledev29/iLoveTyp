import { useMemo, useState, type HTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, CaseSensitive, Regex, WholeWord, XCircle } from "lucide-react";
import { useI18n } from "../i18n";
import type { Diagnostic, MissingPackageInfo } from "../compiler/protocol";

export function PanelShell({ title, actions, children, rootProps, bodyClass = "" }: {
  title: string; actions?: ReactNode; children: ReactNode;
  /** Extra props for the panel as a whole (title bar and the empty space below the content included): drag and drop handlers. */
  rootProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string>;
  bodyClass?: string;
}) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col" {...rootProps}>
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex gap-0.5">{actions}</div>
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto ${bodyClass}`}>{children}</div>
    </div>
  );
}
export const IconBtn = ({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) => (
  <button title={label} aria-label={label} onClick={onClick} className="rounded p-1.5 text-muted hover:bg-sunken hover:text-fg">{children}</button>
);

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
