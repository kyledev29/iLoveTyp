import type { ReactNode } from "react";
import { MenuBar, MobileMenu, type Menu } from "./MenuBar";
import { useI18n } from "../i18n";

/** Application bar shown on every page except the setup wizard. Pages pass the menus that make sense for them. */
export function TopBar({ menus, leading, center, right, compact }: { menus: Menu[]; leading?: ReactNode; center?: ReactNode; right?: ReactNode; compact?: boolean }) {
  const { t } = useI18n();
  return (
    <header className={`flex h-11 shrink-0 items-center border-b border-line bg-surface px-2 ${compact ? "gap-1" : "gap-2"}`}>
      <div className="ml-10 shrink-0 translate-x-1">
  {leading}
      </div>
      {compact ? <MobileMenu menus={menus} label={t("mobile.menu")} /> : <MenuBar menus={menus} />}
      <div className={`min-w-0 flex-1 truncate text-sm text-muted ${compact ? "px-1 text-left" : "text-center"}`}>{center}</div>
      <div className={`flex shrink-0 items-center ${compact ? "gap-1" : "gap-2"}`}>{right}</div>
    </header>
  );
}
