import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

export type MenuItem =
  | "sep"
  | { label: string; shortcut?: string; checked?: boolean; disabled?: boolean; onClick: () => void };
export interface Menu { label: string; items: MenuItem[] }

export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open === null) return;
    const down = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    addEventListener("mousedown", down);
    addEventListener("keydown", key);
    return () => { removeEventListener("mousedown", down); removeEventListener("keydown", key); };
  }, [open]);

  return (
    <div ref={root} className="flex items-center text-sm" role="menubar">
      {menus.map((m, i) => (
        <div key={m.label} className="relative">
          <button
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => open !== null && setOpen(i)}
            className={`rounded px-2.5 py-1.5 ${open === i ? "bg-sunken text-fg" : "text-muted hover:text-fg"}`}
          >
            {m.label}
          </button>
          {open === i && (
            <div role="menu" className="absolute left-0 top-full z-40 mt-1 min-w-56 rounded-md border border-line bg-surface py-1 shadow-lg">
              {m.items.map((it, j) =>
                it === "sep" ? (
                  <div key={j} className="my-1 border-t border-line" />
                ) : (
                  <button
                    key={j}
                    role="menuitem"
                    disabled={it.disabled}
                    onClick={() => { setOpen(null); it.onClick(); }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-sunken disabled:pointer-events-none disabled:opacity-40"
                  >
                    <span className="w-4">{it.checked && <Check size={14} />}</span>
                    <span className="flex-1">{it.label}</span>
                    {it.shortcut && <span className="text-xs text-muted">{it.shortcut}</span>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
