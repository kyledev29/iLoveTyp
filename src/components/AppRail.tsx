import type { ReactNode } from "react";
import { HelpCircle, LayoutDashboard, Package, Settings, Type } from "lucide-react";
import { useI18n } from "../i18n";
import { navigate } from "../router";
import { APP } from "../app-info";

/** The one width of the left rail on every page. TopBar's brand slot uses the same value. */
export const RAIL_WIDTH = "w-12";

const btn = "relative flex size-10 items-center justify-center rounded-md";
const idle = "text-muted hover:bg-sunken hover:text-fg";
const on = "bg-sunken text-accent before:absolute before:-left-1 before:h-5 before:w-0.5 before:rounded-full before:bg-accent";

export function RailButton({ label, active, badge, onClick, children }: { label: string; active?: boolean; badge?: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active} onClick={onClick} className={`${btn} ${active ? on : idle}`}>
      {children}
      {!!badge && <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 text-white">{badge}</span>}
    </button>
  );
}

/**
 * Left rail shared by the dashboard, the editor and the package manager (shown on phones too, so every page can reach the others): Projects and Packages are pinned at the top on every page,
 * the current page's own tools come right below them, and Settings and Help are pinned at the bottom.
 */
export function AppRail({ current, tools, onSettings, onFonts }: { current: "projects" | "packages" | "fonts" | "editor"; tools?: ReactNode; onSettings: () => void; /** The editor opens the font manager over itself instead of leaving the project. */ onFonts?: () => void }) {
  const { t } = useI18n();
  return (
    <nav className={`flex ${RAIL_WIDTH} shrink-0 flex-col items-center gap-1 border-r border-line bg-surface py-2`} aria-label="Main">
      <RailButton label={t("nav.home")} active={current === "projects"} onClick={() => navigate("/")}><LayoutDashboard size={19} /></RailButton>
      <RailButton label={t("nav.packages")} active={current === "packages"} onClick={() => navigate("/packages")}><Package size={19} /></RailButton>
      <RailButton label={t("nav.fonts")} active={current === "fonts"} onClick={onFonts ?? (() => navigate("/fonts"))}><Type size={19} /></RailButton>
      {tools && <div className="my-1 h-px w-6 bg-line" role="separator" />}
      {tools}
      <div className="mt-auto flex flex-col gap-1">
        <RailButton label={t("nav.settings")} onClick={onSettings}><Settings size={19} /></RailButton>
        <a title={t("nav.help")} aria-label={t("nav.help")} href={APP.typstDocs} target="_blank" rel="noreferrer" className={`${btn} ${idle}`}><HelpCircle size={19} /></a>
      </div>
    </nav>
  );
}
