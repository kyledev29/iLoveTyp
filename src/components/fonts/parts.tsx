import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Check, ChevronDown, Download, Loader2, Trash2, X } from "lucide-react";
import { useI18n } from "../../i18n";
import type { FontEntry, FontIndex } from "../../fonts/catalog";
import { AUTO_PREVIEW_LIMIT, fileFace, regularFile } from "../../fonts/faces";
import type { LibraryFont } from "../../fonts/library";
import { formatBytes } from "../../storage/persistence";
import { Dialog } from "../Dialog";
import { Button } from "../ui";
import type { FontActions } from "./state";

/** True once the element has come near the screen. */
export function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) setSeen(true); }, { rootMargin: "300px" });
    o.observe(el);
    return () => o.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

/** The CSS family for a loader, once it has run. */
export function useFace(load: (() => Promise<string>) | null, key: string) {
  const [state, setState] = useState<{ key: string; face?: string; failed?: boolean }>({ key });
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then((face) => { if (live) setState({ key, face }); }, () => { if (live) setState({ key, failed: true }); });
    return () => { live = false; };
    // `key` says which font this is; the loader is a new function every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !!load]);
  return state.key === key ? state : { key };
}

/** A family shown in its own letters. The font is fetched only when the row is about to be seen. */
export function Specimen({ index, entry, text, size, clamp = 1 }: { index: FontIndex; entry: FontEntry; text: string; size: number; clamp?: number }) {
  const { t } = useI18n();
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [asked, setAsked] = useState(false);
  const file = regularFile(entry.files);
  const wanted = seen && (asked || file.size <= AUTO_PREVIEW_LIMIT);
  const { face, failed } = useFace(wanted ? () => fileFace(index, entry.family, file) : null, file.path);
  const height = size * 1.45 * clamp;
  return (
    <div ref={ref} style={{ height }} className="overflow-hidden">
      {face ? (
        <p dir="auto" style={{ fontFamily: `"${face}"`, fontSize: size, lineHeight: 1.45 }}
          className={clamp === 1 ? "whitespace-nowrap [mask-image:linear-gradient(to_right,#000_85%,transparent)]" : "break-words"}>{text}</p>
      ) : failed ? <p className="text-sm text-muted">{t("fonts.previewFailed")}</p>
        : seen && !wanted ? <Button className="relative z-10" onClick={() => setAsked(true)}>{t("fonts.loadPreview", { size: formatBytes(file.size) })}</Button>
        : <div className="h-1/2 w-2/3 animate-pulse rounded bg-sunken" />}
    </div>
  );
}

/** Makes a whole row or card open its page. Its own buttons and links, and selecting text, keep working. */
export const openOnClick = (open?: () => void) => (e: MouseEvent) => {
  const row = e.currentTarget, target = e.target as Element;
  // Only controls inside the row count: the manager itself can sit in a dialog.
  const control = target.closest("button, a, input, code, [role=dialog]");
  if (!open || !row.contains(target) || (control && row.contains(control)) || window.getSelection()?.toString()) return;
  open();
};

export function InstallButton({ family, installed, actions, onInstall, large }: { family: string; installed: boolean; actions: FontActions; onInstall: () => void; /** The page of one family: its main action. In lists the buttons stay quiet so the specimens lead. */ large?: boolean }) {
  const { t } = useI18n();
  const pad = large ? "!px-5 !py-2.5" : "";
  const busy = actions.busy[family];
  if (busy !== undefined) return <Button disabled className={pad} aria-live="polite"><Loader2 size={15} className="animate-spin" />{Math.round(busy * 100)}%</Button>;
  if (installed) return <span className="inline-flex items-center gap-1.5 px-2 text-sm font-medium text-accent"><Check size={16} />{t("fonts.isInstalled")}</span>;
  return <Button variant={large ? "primary" : "secondary"} className={pad} aria-label={`${t("fonts.install")}: ${family}`} onClick={onInstall}><Download size={15} />{t("fonts.install")}</Button>;
}

export function UninstallButton({ font, actions }: { font: LibraryFont; actions: FontActions }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const remove = () => { setAsking(false); void actions.uninstall(font.family); };
  return (
    <>
      {/* A font from this device may have no other copy, so that one is asked about. */}
      <Button aria-label={`${t("fonts.uninstall")}: ${font.family}`} onClick={() => (font.local ? setAsking(true) : remove())}><Trash2 size={15} />{t("fonts.uninstall")}</Button>
      {asking && (
        <Dialog title={t("fonts.uninstall")} onClose={() => setAsking(false)} footer={<>
          <Button variant="ghost" onClick={() => setAsking(false)}>{t("common.cancel")}</Button>
          <Button variant="danger" onClick={remove}>{t("fonts.uninstall")}</Button>
        </>}>
          <p className="break-words text-sm text-muted">{t("fonts.uninstallBody", { name: font.family })}</p>
        </Dialog>
      )}
    </>
  );
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`rounded-full border px-3 py-1 text-sm transition-colors ${on ? "border-accent bg-accent text-accent-fg" : "border-line hover:border-accent"}`}>{children}</button>
  );
}

export interface Option { value: string; label: string; hint?: string }
/** A list that can be typed into: for the hundreds of writing systems and languages. */
export function Combobox({ label, options, value, onChange }: { label: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const needle = q.trim().toLowerCase();
  const matches = options.filter((o) => !needle || `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(needle)).slice(0, 60);
  const current = options.find((o) => o.value === value);
  const pick = (v: string) => { onChange(v); setOpen(false); setQ(""); };
  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { setOpen(false); setQ(""); } }}>
      <input role="combobox" aria-expanded={open} aria-label={label} placeholder={current?.label ?? label} value={open ? q : current?.label ?? ""}
        onFocus={() => { setOpen(true); setAt(0); }} onClick={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(at + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
          else if (e.key === "Enter" && matches[at]) pick(matches[at].value);
          else if (e.key === "Escape") setOpen(false);
        }}
        className="w-full truncate rounded-lg border border-line bg-bg py-2 pl-3 pr-9 text-sm placeholder:text-muted" />
      {value
        ? <button type="button" aria-label={`${t("fonts.clear")}: ${label}`} onClick={() => pick("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-fg"><X size={14} /></button>
        : <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />}
      {open && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-xl">
          {matches.map((o, i) => (
            <li key={o.value} role="option" aria-selected={o.value === value} tabIndex={-1}
              onMouseDown={(e) => { e.preventDefault(); pick(o.value); }} onMouseEnter={() => setAt(i)}
              className={`cursor-pointer px-3 py-1.5 text-sm ${i === at ? "bg-sunken" : ""}`}>
              {o.label}{o.hint && <span className="ml-2 text-xs text-muted">{o.hint}</span>}
            </li>
          ))}
          {!matches.length && <li className="px-3 py-2 text-sm text-muted">{t("fonts.noMatch")}</li>}
        </ul>
      )}
    </div>
  );
}
