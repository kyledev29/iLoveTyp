/** Font, size, colour and clearing on the toolbar, like a word processor. */
import { useEffect, useLayoutEffect, useRef, useState, useCallback, type ReactNode } from "react";
import { Baseline, Check, ChevronDown, Plus, RemoveFormatting } from "lucide-react";
import { useI18n } from "../i18n";
import { useDismiss } from "../components/MenuBar";
import { addFace } from "../fonts/faces";
import type { StylePatch } from "./textStyle";

export interface EditorFont { name: string; group: "installed" | "project" | "builtin"; key: string; load: () => Promise<Uint8Array> }

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
const COLORS = ["#000000", "#5f6368", "#c00000", "#e06c00", "#b58900", "#188038", "#0e7c86", "#1a5fb4", "#6a3fb5", "#b0287a", "#ffffff"];

function Popover({ trigger, label, disabled, className, children }: { trigger: ReactNode; label: string; disabled?: boolean; className: string; children: (close: () => void) => ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setAt(null), []);
  useDismiss(!!at, close, root);
  useLayoutEffect(() => {
    const r = panel.current?.getBoundingClientRect();
    if (at && r && r.right > innerWidth - 4) setAt({ x: Math.max(4, innerWidth - r.width - 4), y: at.y });
  }, [at]);
  return (
    <div ref={root} className="relative shrink-0">
      {/* mousedown is cancelled so the editor keeps showing the selection that is about to change */}
      <button type="button" title={label} aria-label={label} aria-haspopup="true" aria-expanded={!!at} disabled={disabled} onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(at ? null : { x: b.left, y: b.bottom + 4 }); }}
        className={`flex items-center gap-1 rounded text-muted hover:bg-sunken hover:text-fg disabled:opacity-40 ${className}`}>{trigger}</button>
      {at && <div ref={panel} style={{ left: at.x, top: at.y }} className="fixed z-40 rounded-lg border border-line bg-surface p-1 shadow-xl">{children(close)}</div>}
    </div>
  );
}

function FontRow({ font, on, onPick }: { font: EditorFont; on: boolean; onPick: () => void }) {
  const [face, setFace] = useState("");
  useEffect(() => {
    let live = true;
    addFace(font.key, font.load).then((f) => { if (live) setFace(f); }, () => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [font.key]);
  return (
    <button type="button" role="option" aria-selected={on} onMouseDown={(e) => e.preventDefault()} onClick={onPick}
      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-sunken">
      <Check size={14} className={`shrink-0 text-accent ${on ? "" : "invisible"}`} />
      <span className="truncate text-base" style={{ fontFamily: face ? `"${face}"` : undefined }}>{font.name}</span>
    </button>
  );
}

export function FontControls({ fonts, font, size, disabled, onApply, onMore }: {
  fonts: EditorFont[];
  /** What applies where the caret is. */
  font: string; size: number; disabled?: boolean;
  onApply: (patch: StylePatch, wholeDocument: boolean) => void;
  onMore: () => void;
}) {
  const { t } = useI18n();
  const [whole, setWhole] = useState(false);
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState(String(size));
  useEffect(() => setTyped(String(size)), [size]);
  const applySize = (n: number) => { if (n >= 4 && n <= 400) onApply({ size: `${n}pt` }, whole); else setTyped(String(size)); };
  const shown = fonts.filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      <Popover label={`${t("editor.font.family")}: ${font}`} disabled={disabled} className="w-40 justify-between border border-line px-2 py-1 text-sm !text-fg"
        trigger={<><span className="truncate">{font}</span><ChevronDown size={13} className="shrink-0" /></>}>
        {(close) => (
          <div className="w-64">
            <div role="radiogroup" aria-label={t("editor.font.scope")} className="mb-1 grid grid-cols-2 gap-1 rounded-md bg-sunken p-0.5 text-xs">
              {[false, true].map((v) => (
                <button key={String(v)} type="button" role="radio" aria-checked={whole === v} onMouseDown={(e) => e.preventDefault()} onClick={() => setWhole(v)}
                  className={`rounded px-2 py-1 ${whole === v ? "bg-surface font-medium shadow-sm" : "text-muted"}`}>{t(v ? "editor.font.document" : "editor.font.selection")}</button>
              ))}
            </div>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("editor.font.search")} aria-label={t("editor.font.search")}
              className="w-full rounded-md border border-line bg-bg px-2 py-1.5 text-sm" />
            <div role="listbox" aria-label={t("editor.font.family")} className="mt-1 max-h-72 overflow-y-auto">
              {(["installed", "project", "builtin"] as const).map((g) => {
                const list = shown.filter((f) => f.group === g);
                return !!list.length && (
                  <div key={g}>
                    <p className="px-2 pb-0.5 pt-2 text-xs text-muted">{t(`editor.font.groups.${g}`)}</p>
                    {list.map((f) => <FontRow key={f.key} font={f} on={f.name.toLowerCase() === font.toLowerCase()} onPick={() => { onApply({ font: JSON.stringify(f.name) }, whole); setQ(""); close(); }} />)}
                  </div>
                );
              })}
              {!shown.length && <p className="px-2 py-3 text-sm text-muted">{t("editor.font.none")}</p>}
            </div>
            <button type="button" onClick={() => { close(); onMore(); }} className="mt-1 flex w-full items-center gap-2 border-t border-line px-2 py-2 text-sm text-accent hover:bg-sunken"><Plus size={14} />{t("editor.font.more")}</button>
          </div>
        )}
      </Popover>
      <div className="flex shrink-0 items-center rounded border border-line">
        <input aria-label={t("editor.font.size")} title={t("editor.font.size")} inputMode="decimal" value={typed} disabled={disabled}
          onChange={(e) => setTyped(e.target.value)} // Applying moves focus to the editor: without preventDefault this Enter would land there and replace the selection.
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applySize(parseFloat(typed)); } }} onBlur={() => setTyped(String(size))}
          className="w-9 bg-transparent py-1 text-center text-sm disabled:opacity-40" />
        <Popover label={t("editor.font.sizes")} disabled={disabled} className="px-0.5 py-1.5" trigger={<ChevronDown size={13} />}>
          {(close) => <div className="max-h-72 w-20 overflow-y-auto">{SIZES.map((n) => <button key={n} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { applySize(n); close(); }} className={`block w-full rounded px-3 py-1 text-left text-sm hover:bg-sunken ${n === size ? "text-accent" : ""}`}>{n}</button>)}</div>}
        </Popover>
      </div>
      <Popover label={t("editor.font.color")} disabled={disabled} className="p-1.5" trigger={<Baseline size={16} />}>
        {(close) => (
          <div className="w-44 p-1">
            <div className="grid grid-cols-6 gap-1.5">{COLORS.map((c) => <button key={c} type="button" aria-label={c} title={c} onMouseDown={(e) => e.preventDefault()} onClick={() => { onApply({ fill: `rgb("${c}")` }, whole); close(); }} style={{ background: c }} className="size-5 rounded-full border border-line" />)}</div>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onApply({ fill: null }, whole); close(); }} className="mt-2 w-full rounded px-2 py-1 text-left text-sm hover:bg-sunken">{t("editor.font.autoColor")}</button>
          </div>
        )}
      </Popover>
      <button type="button" title={t("editor.font.clear")} aria-label={t("editor.font.clear")} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => onApply({ font: null, size: null, fill: null }, whole)}
        className="shrink-0 rounded p-1.5 text-muted hover:bg-sunken hover:text-fg disabled:opacity-40"><RemoveFormatting size={16} /></button>
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />
    </>
  );
}
