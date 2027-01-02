import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, LayoutGrid, Rows3, Search } from "lucide-react";
import { useI18n } from "../../i18n";
import type { FontEntry, FontIndex } from "../../fonts/catalog";
import { NO_FILTERS, filterFonts, isVariable, sampleFor, type Sort } from "../../fonts/filter";
import type { LibraryFont } from "../../fonts/library";
import type { FontTarget } from "../../fonts/project";
import { Button } from "../ui";
import { AddButton, Chip, Combobox, DownloadButton, Specimen } from "./parts";
import { setFilters, setPrefs, usePrefs, type FontActions } from "./state";

const PAGE = 30;
export const CATEGORIES = ["SANS_SERIF", "SERIF", "DISPLAY", "HANDWRITING", "MONOSPACE"] as const;
export const categoryKey = (c: string) => `fonts.categories.${(CATEGORIES as readonly string[]).includes(c) ? (c as (typeof CATEGORIES)[number]) : "ALL"}` as const;
const TAG_GROUPS = ["Feeling", "Sans", "Serif", "Display", "Script"] as const;

function Group({ title, open: initially = true, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initially);
  return (
    <section className="border-t border-line py-2">
      <button aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-1 py-1.5 text-sm font-semibold">
        {title}<ChevronDown size={15} className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="space-y-2 px-1 pt-1">{children}</div>}
    </section>
  );
}

export function FilterPanel({ index }: { index: FontIndex }) {
  const { t } = useI18n();
  const { filters } = usePrefs();
  const options = useMemo(() => {
    const used = new Set(index.entries.flatMap((e) => e.scripts));
    return {
      scripts: index.scripts.filter((s) => used.has(s.id)).map((s) => ({ value: s.id, label: s.name })).sort((a, b) => a.label.localeCompare(b.label)),
      languages: [...index.languages].sort((a, b) => b.population - a.population)
        .map((l) => ({ value: l.id, label: l.name, hint: l.autonym !== l.name ? l.autonym : undefined })),
      tags: TAG_GROUPS.map((g) => [g, [...new Set(index.entries.flatMap((e) => e.tags).filter((x) => x.startsWith(`${g}/`)))].sort()] as const).filter(([, list]) => list.length),
    };
  }, [index]);
  const toggle = (key: "categories" | "tags", v: string) => setFilters({ [key]: filters[key].includes(v) ? filters[key].filter((x) => x !== v) : [...filters[key], v] });
  const chips = (list: readonly string[]) => (
    <div className="flex flex-wrap gap-1.5">{list.map((tag) => <Chip key={tag} on={filters.tags.includes(tag)} onClick={() => toggle("tags", tag)}>{tag.slice(tag.indexOf("/") + 1)}</Chip>)}</div>
  );
  return (
    <div>
      <Group title={t("fonts.filter.language")}>
        <Combobox label={t("fonts.filter.script")} options={options.scripts} value={filters.script} onChange={(script) => setFilters({ script })} />
        <Combobox label={t("fonts.filter.oneLanguage")} options={options.languages} value={filters.language} onChange={(language) => setFilters({ language })} />
      </Group>
      <Group title={t("fonts.category")}>
        <div className="flex flex-wrap gap-1.5">{CATEGORIES.map((c) => <Chip key={c} on={filters.categories.includes(c)} onClick={() => toggle("categories", c)}>{t(categoryKey(c))}</Chip>)}</div>
      </Group>
      {options.tags.map(([group, list]) => (
        <Group key={group} title={t(`fonts.filter.tags.${group}`)} open={group === "Feeling"}>{chips(list)}</Group>
      ))}
      <Group title={t("fonts.filter.technology")}>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={filters.variable} onChange={(e) => setFilters({ variable: e.target.checked })} />{t("fonts.filter.variable")}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={filters.italic} onChange={(e) => setFilters({ italic: e.target.checked })} />{t("fonts.filter.italic")}</label>
      </Group>
    </div>
  );
}

export const styleSummary = (t: ReturnType<typeof useI18n>["t"], e: FontEntry) =>
  isVariable(e) ? t("fonts.variableAxes", { count: new Set(e.files.flatMap((f) => f.axes.map((a) => a.tag))).size }) : t("fonts.styles", { count: e.files.length });

export function Browse({ index, library, target, actions, onOpen, mobileFilters }: {
  index: FontIndex; library: LibraryFont[]; target: FontTarget | null; actions: FontActions; onOpen: (family: string) => void; mobileFilters: ReactNode;
}) {
  const { t } = useI18n();
  const { filters, sort, layout, text, size } = usePrefs();
  const [limit, setLimit] = useState(PAGE);
  const results = useMemo(() => filterFonts(index, filters, sort), [index, filters, sort]);
  useEffect(() => setLimit(PAGE), [filters, sort]);
  const have = useMemo(() => new Set(library.map((f) => f.family)), [library]);
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const grid = layout === "grid";
  const field = "rounded-full border border-line bg-surface text-sm";

  return (
    <div>
      <div className="sticky top-0 z-20 -mx-1 space-y-2 bg-bg px-1 pb-3 pt-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-52 flex-1">
            <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input autoFocus type="search" value={filters.q} onChange={(e) => setFilters({ q: e.target.value })} placeholder={t("fonts.search")} aria-label={t("fonts.search")}
              className={`${field} w-full py-2.5 pl-11 pr-4 placeholder:text-muted`} />
          </div>
          <select aria-label={t("fonts.sort")} value={sort} onChange={(e) => setPrefs({ sort: e.target.value as Sort })} className={`${field} px-3 py-2.5`}>
            {(["featured", "name", "styles"] as const).map((s) => <option key={s} value={s}>{t(`fonts.sorts.${s}`)}</option>)}
          </select>
          <div role="radiogroup" aria-label={t("fonts.layout")} className={`${field} flex overflow-hidden`}>
            {([["rows", Rows3], ["grid", LayoutGrid]] as const).map(([v, Icon]) => (
              <button key={v} role="radio" aria-checked={layout === v} aria-label={t(`fonts.layouts.${v}`)} title={t(`fonts.layouts.${v}`)} onClick={() => setPrefs({ layout: v })}
                className={`px-3.5 ${layout === v ? "bg-accent text-accent-fg" : "text-muted hover:text-fg"}`}><Icon size={16} /></button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input value={text} onChange={(e) => setPrefs({ text: e.target.value })} placeholder={t("fonts.typeSomething")} aria-label={t("fonts.typeSomething")}
            className={`${field} min-w-52 flex-1 px-4 py-2 placeholder:text-muted`} />
          <label className="flex items-center gap-2 text-sm text-muted">
            <span className="w-11 text-right tabular-nums">{size}px</span>
            <input type="range" min={16} max={96} value={size} onChange={(e) => setPrefs({ size: +e.target.value })} aria-label={t("fonts.size")} className="w-32 accent-[var(--accent)]" />
          </label>
        </div>
      </div>
      {mobileFilters}
      <div className="flex min-h-7 items-center gap-3 text-sm text-muted" aria-live="polite">
        <span>{t("fonts.count", { count: results.length, total: index.entries.length })}</span>
        {filtered && <button className="text-accent hover:underline" onClick={() => setPrefs({ filters: NO_FILTERS })}>{t("fonts.reset")}</button>}
      </div>

      {results.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-line px-6 py-14 text-center text-sm text-muted">{t("fonts.noMatch")}</div>
      ) : (
        <ul className={grid ? "mt-3 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr))]" : "mt-1 divide-y divide-line"}>
          {results.slice(0, limit).map((e) => (
            <li key={e.family} className={`group relative ${grid ? "flex flex-col rounded-2xl border border-line bg-surface p-4 hover:border-accent" : "-mx-3 px-3 py-5 hover:bg-surface"}`}>
              <div className={`flex gap-x-3 gap-y-1 ${grid ? "order-2 mt-3 flex-col" : "mb-3 flex-wrap items-center"}`}>
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                  <h3 className="text-[15px] font-semibold">
                    <button onClick={() => onOpen(e.family)} className="text-left after:absolute after:inset-0 group-hover:text-accent">{e.family}</button>
                  </h3>
                  <span className="text-xs text-muted">{styleSummary(t, e)}</span>
                  <span className="truncate text-xs text-muted">{e.designer}</span>
                </div>
                <div className="relative z-10 flex items-center gap-2">
                  <DownloadButton family={e.family} have={have.has(e.family)} actions={actions} onDownload={() => void actions.download(index, e)} />
                  <AddButton family={e.family} target={target} actions={actions} onAdd={() => void actions.add(index, e)} />
                </div>
              </div>
              <Specimen index={index} entry={e} text={text || sampleFor(index, e, filters)} size={grid ? Math.min(size, 48) : size} clamp={grid ? 3 : 1} />
            </li>
          ))}
        </ul>
      )}
      {results.length > limit && <div className="my-6 text-center"><Button onClick={() => setLimit(limit + PAGE)}>{t("fonts.more", { count: results.length - limit })}</Button></div>}
    </div>
  );
}
