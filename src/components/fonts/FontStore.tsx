/** The font manager: the same frame as the package manager. The fonts page and the editor both show this. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { HardDrive, LayoutGrid, RefreshCw, SlidersHorizontal, Type, WifiOff, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { useIsMobile } from "../../storage/settings";
import { refreshFontCatalog, useFontCatalog } from "../../fonts/catalog";
import { useLibraryFonts } from "../../fonts/library";
import { fontGroup } from "../../fonts/paths";
import type { FontTarget } from "../../fonts/project";
import { AppRail } from "../AppRail";
import { SettingsDialog } from "../SettingsDialog";
import { TopBar } from "../TopBar";
import { Skeleton } from "../store/parts";
import { BrandNavigation, Button } from "../ui";
import { Browse, FilterPanel } from "./Browse";
import { Detail } from "./Detail";
import { Downloaded, InProject } from "./Shelves";
import { useFontActions, type FontView } from "./state";

export function FontStore({ target, view, onView, onBack, right }: { target: FontTarget | null; view: FontView; onView: (v: FontView) => void; onBack: () => void; right?: ReactNode }) {
  const { t } = useI18n();
  const mobile = useIsMobile();
  const catalog = useFontCatalog();
  const library = useLibraryFonts();
  const actions = useFontActions(target);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const detail = useRef<HTMLDivElement>(null);
  const index = catalog.index;
  const entry = view.page === "font" ? index?.entries.find((e) => e.family === view.family) : undefined;
  const page = view.page === "font" && index && !entry ? "browse" : view.page;
  useEffect(() => { detail.current?.scrollTo({ top: 0 }); }, [view]);
  const inProject = new Set(target?.files.map((f) => fontGroup(f.path))).size;

  const item = (v: "browse" | "downloaded" | "project", icon: ReactNode, count?: number) => {
    const active = page === v || (v === "browse" && page === "font");
    return (
      <button key={v} onClick={() => onView({ page: v })} aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-md px-3 py-2 text-left text-sm ${active ? "bg-sunken font-medium text-fg" : "text-muted hover:bg-sunken hover:text-fg"}`}>
        <span className={active ? "text-accent" : ""}>{icon}</span><span className="flex-1">{t(`fonts.nav.${v}`)}</span>
        {!!count && <span className="text-xs tabular-nums text-muted">{count}</span>}
      </button>
    );
  };
  const nav = [item("browse", <LayoutGrid size={18} />), item("downloaded", <HardDrive size={18} />, library.length), item("project", <Type size={18} />, inProject)];

  // Browse stays mounted behind the other pages, so coming back finds the same place in the list.
  const pane = (on: boolean) => `min-h-0 flex-1 overflow-y-auto ${on ? "" : "hidden"}`;
  const inner = `mx-auto max-w-5xl ${mobile ? "px-4" : "px-8"}`;
  return (
    <div className="flex h-full flex-col bg-bg">
      <TopBar compact={mobile} menus={[{ label: t("fonts.title"), items: [{ label: t("fonts.refresh"), onClick: () => void refreshFontCatalog() }, "sep", { label: t("store.menu.back"), onClick: onBack }] }]}
        leading={<BrandNavigation mode="back" label={t("store.menu.back")} onClick={onBack} />}
        center={mobile ? <span className="text-fg">{t("fonts.title")}</span> : <>{t("app.name")} <span className="mx-1">›</span> <span className="text-fg">{t("fonts.title")}</span></>}
        right={right} />
      <div className="flex min-h-0 flex-1">
        <AppRail current="fonts" onFonts={() => onView({ page: "browse" })} onSettings={() => setSettingsOpen(true)} />
        {!mobile && (
          <aside className="flex w-64 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line bg-surface p-3" aria-label={t("fonts.title")}>
            {nav}
            {page === "browse" && index && <div className="mt-3"><FilterPanel index={index} /></div>}
          </aside>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {mobile && <nav className="grid shrink-0 grid-cols-3 gap-1 border-b border-line bg-surface p-1.5 [&>button]:flex-col [&>button]:gap-1 [&>button]:px-1 [&>button]:text-center [&>button]:text-xs [&>button>span]:flex-none" aria-label={t("fonts.title")}>{nav}</nav>}
          {actions.status && (
            <div role={actions.status.error ? "alert" : "status"} className={`flex shrink-0 items-center justify-between gap-3 border-b border-line bg-sunken px-4 py-2 text-sm ${actions.status.error ? "text-danger" : ""}`}>
              <span className="min-w-0 break-words">{actions.status.text}</span>
              <button aria-label={t("common.close")} onClick={() => actions.setStatus(null)} className="text-muted hover:text-fg"><X size={15} /></button>
            </div>
          )}
          <main className={pane(page === "browse")}><div className={inner}>
            {index ? (
              <Browse index={index} library={library} target={target} actions={actions} onOpen={(family) => onView({ page: "font", family })}
                mobileFilters={mobile && (
                  <div className="mb-2">
                    <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={15} />{t("fonts.filters")}</Button>
                    {filtersOpen && <div className="mt-2"><FilterPanel index={index} /></div>}
                  </div>
                )} />
            ) : catalog.error ? (
              <div className="mx-auto mt-10 max-w-md rounded-xl border border-dashed border-line px-6 py-12 text-center">
                <WifiOff size={30} strokeWidth={1.4} className="mx-auto text-muted" />
                <p className="mt-3 text-sm text-muted">{t("fonts.catalogFailed", { message: catalog.error })}</p>
                <Button className="mx-auto mt-5 flex" variant="primary" onClick={() => void refreshFontCatalog()}><RefreshCw size={15} />{t("fonts.retry")}</Button>
              </div>
            ) : (
              <div className="space-y-4 pt-5" aria-busy="true"><Skeleton className="h-11 rounded-full" />{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}<p className="text-center text-sm text-muted">{t("fonts.catalogLoading")}</p></div>
            )}
          </div></main>
          {page !== "browse" && (
            <main ref={detail} className={pane(true)}><div className={inner}>
              {page === "font" && (index && entry
                ? <Detail key={entry.family} index={index} entry={entry} library={library} target={target} actions={actions} onBack={() => onView({ page: "browse" })} />
                : <Skeleton className="mt-6 h-64" />)}
              {page === "downloaded" && <Downloaded library={library} target={target} actions={actions} onOpen={index ? (family) => onView({ page: "font", family }) : undefined} />}
              {page === "project" && <InProject target={target} actions={actions} />}
            </div></main>
          )}
        </div>
      </div>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
