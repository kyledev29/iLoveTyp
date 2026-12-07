import type { ReactNode } from "react";
import { MenuBar, type Menu } from "./MenuBar";

/** Application bar shown on every page except the setup wizard. Pages pass the menus that make sense for them. */
export function TopBar({ menus, leading, center, right }: { menus: Menu[]; leading?: ReactNode; center?: ReactNode; right?: ReactNode }) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-surface px-2">
      {leading}
      <MenuBar menus={menus} />
      <div className="min-w-0 flex-1 truncate text-center text-sm text-muted">{center}</div>
      <div className="flex shrink-0 items-center gap-2">{right}</div>
    </header>
  );
}
