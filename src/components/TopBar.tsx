import type { ReactNode } from "react";
import { MenuBar, MobileMenu, type Menu } from "./MenuBar";
import { RAIL_WIDTH } from "./AppRail";
import { useI18n } from "../i18n";

/**
 * Application bar shown on every page except the setup wizard. Pages pass the menus that make sense for them.
 *
 * `leading` (brand mark / back button) is rendered inside a fixed-width slot centered on the panel
 * rail's invisible vertical extension into the top bar — pass the same width as the rail below
 * (`RAIL_WIDTH`, the same on every page). This keeps the brand mark centered on that
 * intersection (the same spot as the "<" back button in the editor) and makes the menu bar start
 * at the rail border line instead of overlapping it.
 */
export function TopBar({ menus, leading, center, right, compact, railWidth = RAIL_WIDTH }: { menus: Menu[]; leading?: ReactNode; center?: ReactNode; right?: ReactNode; compact?: boolean; railWidth?: string }) {
  const { t } = useI18n();
  return (
    <header className={`flex h-11 shrink-0 items-center border-b border-line bg-surface ${leading ? "pr-2" : "px-2"} ${compact ? "gap-1" : "gap-2"}`}>
      {leading && <div className={`flex h-full shrink-0 items-center justify-center ${railWidth}`}>{leading}</div>}
      {compact ? <MobileMenu menus={menus} label={t("mobile.menu")} /> : <MenuBar menus={menus} />}
      {/* Left-aligned next to the menus: its position cannot change when the status on the right does. */}
      <div className={`min-w-0 flex-1 truncate text-left text-sm text-muted ${compact ? "px-1" : "px-3"}`}>{center}</div>
      <div className={`flex shrink-0 items-center ${compact ? "gap-1" : "gap-2"}`}>{right}</div>
    </header>
  );
}
