/** Shared building blocks for the Package Center: tiles, cards, install controls. */
import { useEffect, useState, type ReactNode } from "react";
import { Box, Check, Download, FilePlus2, Loader2 } from "lucide-react";
import { useI18n } from "../i18n";
import { navigate } from "../router";
import { Button } from "../components/ui";
import { Dialog } from "../components/Dialog";
import { listPackageMeta, backfillMeta, type PkgMeta } from "../packages/store";
import { installPackage, pkgGradient, templateProjectName, uniqueByName, type RegistryEntry } from "./registry";
import { createTemplateProject, type TemplateProgress } from "./template";

/* ---------- installed packages hook ---------- */

const listeners = new Set<() => void>();
let installedState: PkgMeta[] | null = null;

function notify() { listeners.forEach((l) => l()); }

async function reloadInstalled() {
  try {
    await backfillMeta();
    installedState = await listPackageMeta();
  } catch { installedState = []; }
  notify();
}

/** Shared list of installed packages (metadata only). Call `reload()` after changes. */
export function useInstalled() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    if (installedState === null) void reloadInstalled();
    return () => { listeners.delete(l); };
  }, []);
  const meta = installedState ?? [];
  const byKey = new Map(meta.map((m) => [`${m.spec.name}:${m.spec.version}`, m]));
  /** Latest installed version of a package name. */
  const latestOf = (name: string): PkgMeta | undefined =>
    meta.filter((m) => m.spec.name === name).sort((a, b) => b.spec.version.localeCompare(a.spec.version, undefined, { numeric: true }))[0];
  return { meta, byKey, latestOf, reload: reloadInstalled };
}

/* ---------- visuals ---------- */

export function PkgTile({ name, size = 48, radius = "rounded-lg" }: { name: string; size?: number; radius?: string }) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center text-white ${radius}`}
      style={{ width: size, height: size, background: pkgGradient(name) }}
      aria-hidden="true"
    >
      <Box size={Math.round(size * 0.5)} strokeWidth={1.6} />
    </div>
  );
}

export function VersionChip({ children }: { children: ReactNode }) {
  return <span className="rounded-full border border-line bg-sunken px-2 py-0.5 font-mono text-xs text-muted">{children}</span>;
}

/* ---------- install / uninstall controls ---------- */

export function InstallButton({
  entry,
  installedVersion,
  compact = false,
  onDone,
}: {
  entry: RegistryEntry;
  installedVersion: string | undefined;
  compact?: boolean;
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  if (installedVersion === entry.version) {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-md bg-sunken px-2.5 py-1.5 text-sm text-muted ${compact ? "" : "font-medium"}`}>
        <Check size={14} className="text-accent" /> {t("packages.card.installed")}
      </span>
    );
  }

  if (busy) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-muted" title={t("packages.install.installing", { percent: pct })}>
        <Loader2 size={14} className="animate-spin" />
        {compact ? "" : t("packages.install.installing", { percent: pct })}
      </span>
    );
  }

  const update = !!installedVersion;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await installPackage(entry.name, entry.version, (p) => setPct(p.pct));
      await reloadInstalled();
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <button
        onClick={(e) => { e.stopPropagation(); void run(); }}
        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${update ? "border border-accent text-accent hover:bg-accent hover:text-accent-fg" : "bg-accent text-accent-fg hover:brightness-110"}`}
      >
        <Download size={14} /> {update ? t("packages.card.update") : t("packages.card.install")}
      </button>
      {error && <span className="max-w-56 text-xs text-danger">{t("packages.install.failed", { message: error })}</span>}
    </span>
  );
}

/** Names of the packages that would be featured on the home page (present in the index). */
export function pick(entries: RegistryEntry[], names: string[]): RegistryEntry[] {
  return uniqueByName(entries).filter((e) => names.includes(e.name));
}

/* ---------- create project from a package template ---------- */

/** Button + dialog that starts a new project from the package's bundled template.
 *  Renders nothing when the package has no template. */
export function CreateProjectButton({ entry, onDark = false, compact = false }: { entry: RegistryEntry; onDark?: boolean; compact?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!entry.template) return null;

  return (
    <>
      <button
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
          onDark
            ? "border border-white/30 text-white hover:bg-white/15"
            : compact
              ? "border border-line bg-surface text-muted hover:border-accent hover:text-accent"
              : "border border-accent text-accent hover:bg-accent/10"
        }`}
        title={t("packages.template.create")}
      >
        <FilePlus2 size={14} /> {!compact && t("packages.template.create")}
      </button>
      {open && <CreateProjectDialog entry={entry} onClose={() => setOpen(false)} />}
    </>
  );
}

function CreateProjectDialog({ entry, onClose }: { entry: RegistryEntry; onClose: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(templateProjectName(entry.name));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<TemplateProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const id = await createTemplateProject(entry, name.trim(), setProgress);
      onClose();
      navigate(`/project/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const status = !busy
    ? t("packages.template.hint")
    : progress === null || progress.phase === "listing"
      ? t("packages.template.preparing")
      : t("packages.template.progress", { done: progress.done, total: progress.total });

  return (
    <Dialog
      title={t("packages.template.dialogTitle", { name: entry.name })}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
          <Button variant="primary" onClick={() => void run()} disabled={busy || !name.trim()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <FilePlus2 size={14} />}
            {t("packages.template.create")}
          </Button>
        </>
      }
    >
      <label className="block text-sm">
        <span className="font-medium">{t("packages.template.nameLabel")}</span>
        <input
          type="text"
          value={name}
          autoFocus
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void run(); }}
          className="mt-1.5 w-full rounded-md border border-line bg-sunken px-3 py-2 text-sm focus:border-accent disabled:opacity-60"
        />
      </label>
      <p className="mt-2 text-xs text-muted">{status}</p>
      {busy && progress && progress.phase === "downloading" && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.max(4, progress.pct)}%` }} />
        </div>
      )}
      {error && <p className="mt-2 text-xs text-danger">{t("packages.template.failed", { message: error })}</p>}
    </Dialog>
  );
}
