import { resumeConversions, useConversions } from "../project/conversion";
import { ProgressRing } from "./ProgressRing";
import { Copy, Download, FolderClosed, Pencil, Play, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import type { Folder, Project } from "../storage/db";
import { useSettings } from "../storage/settings";

/** Stable per-project colour id (0-1) derived from the project id. It never changes for a project. */
function colorSeed(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (h % 55) / 55;
}

function accentHsl(hex: string): [number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? "0e7c86";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return [0, 0];
  const l = (max + min) / 2;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return [h, s];
}

/** Final colours = accent colour + the project's fixed seed, so switching the accent away and back restores the exact same icon. */
function projectHue(id: string, accent: string) {
  const [ah, as] = accentHsl(accent);
  const hue = (ah + (colorSeed(id) - 0.5) * 55 + 360) % 360;
  const k = Math.min(1, as / 0.7); // grey accents give muted icons
  return { hue, k };
}

interface Actions {
  onOpen: () => void;
  onDownload: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onDelete: () => void;
}

function Tool({ label, onClick, disabled, children }: { label: string; onClick?: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      className="rounded p-1.5 text-white/90 hover:bg-white/20 disabled:opacity-40 disabled:pointer-events-none"
    >
      {children}
    </button>
  );
}

export function ProjectCard({ project, view, compact, ...a }: { project: Project; view: "grid" | "list"; compact?: boolean } & Actions) {
  const { t, formatDate } = useI18n();
  const { accent } = useSettings();
  const { hue: h, k } = projectHue(project.id, accent);
  const job = useConversions().jobs[project.id];
  const busy = !!project.conversion;
  const failed = busy && !!job?.failed;
  const open = failed ? () => void resumeConversions() : busy ? undefined : a.onOpen;
  const label = !busy ? "" : failed ? t("project.retryConvert") : project.conversion!.stage === "copying" ? t("project.copying") : t("project.converting");
  const ring = busy && <ProgressRing value={job?.progress ?? null} failed={failed} label={label} small={view === "list"} />;
  const tools = (
    <>
      <Tool label={t("project.open")} onClick={a.onOpen} disabled={busy}><Play size={16} /></Tool>
      <Tool label={t("project.download")} onClick={a.onDownload} disabled={busy}><Download size={16} /></Tool>
      <Tool label={t("project.duplicate")} onClick={a.onDuplicate} disabled={busy}><Copy size={16} /></Tool>
      <Tool label={t("common.rename")} onClick={a.onRename} disabled={busy}><Pencil size={16} /></Tool>
      <Tool label={t("common.delete")} onClick={a.onDelete}><Trash2 size={16} /></Tool>
    </>
  );

  if (view === "list") {
    return (
      <div className="group flex items-center gap-4 border-b border-line px-3 py-2.5 hover:bg-sunken">
        <button onClick={open} aria-disabled={busy} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {ring || <span className="h-8 w-6 shrink-0 rounded-sm" style={{ background: `linear-gradient(hsl(${h} ${75 * k}% 70%), hsl(${(h + 20) % 360} ${85 * k}% 42%))` }} />}
          <span className="truncate text-sm font-medium">{project.name}</span>
          {busy && <span role="status" className="shrink-0 text-xs text-muted">{label}</span>}
        </button>
        <span className="hidden text-xs text-muted sm:block">{t("dashboard.modified", { date: formatDate(project.updatedAt) })}</span>
        <div className={`flex rounded-md bg-neutral-900/90 p-0.5 transition-opacity focus-within:opacity-100 group-hover:opacity-100 ${compact ? "" : "opacity-0"}`}>{tools}</div>
      </div>
    );
  }

  return (
    <div className={compact ? "w-full min-w-0" : "w-40"}>
      {/* A miniature of the document: its title as a Typst heading above placeholder text. */}
      <div
        className={`sheet group relative flex ${busy && !failed ? "cursor-progress" : "cursor-pointer"} flex-col overflow-hidden rounded-lg border border-line bg-surface ${compact ? "aspect-[160/230] w-full" : "h-[230px] w-40"}`}
        onClick={open}
        aria-busy={busy && !failed}
      >
        {busy && <div className="absolute inset-0 flex items-center justify-center bg-surface/80">{ring}</div>}
        <div className="h-1 shrink-0" style={{ background: `hsl(${h} ${75 * k}% 50%)` }} />
        <div className="p-3">
          <div className="line-clamp-3 break-words font-mono text-sm font-semibold leading-snug">
            <span style={{ color: `hsl(${h} ${75 * k}% 50%)` }}>= </span>{project.name}
          </div>
          <div className="mt-3 space-y-2" aria-hidden="true">
            {[100, 92, 97, 60, 0, 88, 95, 45].map((w, i) => <div key={i} className="h-1 rounded-full bg-line" style={{ width: `${w}%` }} />)}
          </div>
        </div>
        <div className={`absolute inset-x-2 bottom-2 flex justify-between rounded-md bg-neutral-900/90 px-1 py-0.5 transition-opacity focus-within:opacity-100 group-hover:opacity-100 ${compact ? "" : "opacity-0"}`}>
          {tools}
        </div>
      </div>
      <div className="mt-2 truncate text-sm" title={project.name}>{project.name}</div>
      <div role={busy ? "status" : undefined} className="truncate text-xs text-muted">{busy ? label : formatDate(project.updatedAt)}</div>
    </div>
  );
}

export function FolderCard({ folder, count, view, onOpen, compact }: { folder: Folder; count: number; view: "grid" | "list"; onOpen: () => void; compact?: boolean }) {
  const { t } = useI18n();
  if (view === "list") {
    return (
      <button onClick={onOpen} className="flex w-full items-center gap-3 border-b border-line px-3 py-2.5 text-left hover:bg-sunken">
        <FolderClosed size={22} className="text-accent" />
        <span className="flex-1 truncate text-sm font-medium">{folder.name}</span>
        <span className="text-xs text-muted">{t("dashboard.folderItems", { count })}</span>
      </button>
    );
  }
  return (
    <button onClick={onOpen} className={`text-left ${compact ? "w-full min-w-0" : "w-40"}`}>
      <div className={`flex items-center justify-center ${compact ? "aspect-[160/230] w-full" : "h-[230px] w-40"} rounded-lg border border-line bg-sunken sheet`}>
        <FolderClosed size={56} strokeWidth={1.25} className="text-accent" />
      </div>
      <div className="mt-2 truncate text-sm">{folder.name}</div>
      <div className="text-xs text-muted">{t("dashboard.folderItems", { count })}</div>
    </button>
  );
}
