/** Package Center — browse, install and manage Typst packages, in the spirit of an OS app store. */
import { useMemo, useState } from "react";
import { ChevronRight, Clock, PackageSearch, Search, Sparkles, Trash2, Wrench } from "lucide-react";
import { useI18n } from "../i18n";
import { navigate } from "../router";
import { Badge, Button, Segmented } from "../components/ui";
import { TopBar } from "../components/TopBar";
import { Dialog } from "../components/Dialog";
import {
  ESSENTIAL,
  FEATURED,
  SHOWCASE,
  byNames,
  categoryCounts,
  cmpVer,
  ensureIndex,
  formatBytes,
  uniqueByName,
  useIndex,
  type RegistryEntry,
} from "./registry";
import { removePackage } from "../packages/store";
import { InstallButton, CreateProjectButton, PkgTile, useInstalled } from "./PkgKit";

type Tab = "browse" | "installed";
type SortKey = "relevance" | "name" | "updated";

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso));
}

/* ---------- package card ---------- */

function PkgCard({ entry, meta, onInstalled }: { entry: RegistryEntry; meta: Map<string, { spec: { version: string } }>; onInstalled: () => void }) {
  const installed = meta.get(`${entry.name}:${entry.version}`)?.spec.version;
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => navigate(`/packages/${entry.name}`)}
      onKeyDown={(e) => { if (e.key === "Enter") navigate(`/packages/${entry.name}`); }}
      className="cursor-pointer rounded-lg border border-line bg-surface p-4 transition-colors hover:border-accent"
    >
      <div className="flex items-start gap-3">
        <PkgTile name={entry.name} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate font-semibold">{entry.name}</span>
            <span className="shrink-0 font-mono text-xs text-muted">{entry.version}</span>
          </div>
          <p className="mt-0.5 line-clamp-2 text-sm text-muted">{entry.description || "—"}</p>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 gap-1.5">
          {(entry.keywords ?? []).slice(0, 2).map((k) => (
            <span key={k} className="truncate rounded-full border border-line px-2 py-0.5 text-xs text-muted">{k}</span>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {entry.template && <CreateProjectButton entry={entry} compact />}
          <InstallButton entry={entry} installedVersion={installed} onDone={onInstalled} />
        </div>
      </div>
    </div>
  );
}

/* ---------- horizontal curated row ---------- */

function CuratedRow({ title, entries, icon, onInstalled, onViewAll }: { title: string; entries: RegistryEntry[]; icon: React.ReactNode; onInstalled: () => void; onViewAll: () => void }) {
  const { t } = useI18n();
  const meta = useInstalled().byKey;
  if (!entries.length) return null;
  return (
    <section className="mt-8">
      <div className="flex items-center gap-2">
        <span className="text-accent">{icon}</span>
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      <div className="mt-3 flex snap-x gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]">
        {entries.map((e) => (
          <div
            key={e.name}
            role="link"
            tabIndex={0}
            onClick={() => navigate(`/packages/${e.name}`)}
            onKeyDown={(ev) => { if (ev.key === "Enter") navigate(`/packages/${e.name}`); }}
            className="w-64 shrink-0 snap-start cursor-pointer rounded-lg border border-line bg-surface p-4 text-left transition-colors hover:border-accent"
          >
            <div className="flex items-start gap-3">
              <PkgTile name={e.name} size={40} />
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="truncate font-semibold">{e.name}</span>
                  <span className="shrink-0 font-mono text-xs text-muted">{e.version}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-muted">{e.description || "—"}</p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="shrink-0 text-xs text-muted">{fmtDate(e.last_updated)}</span>
              <div className="flex items-center gap-1.5">
                {e.template && <CreateProjectButton entry={e} compact />}
                <InstallButton entry={e} installedVersion={meta.get(`${e.name}:${e.version}`)?.spec.version} onDone={onInstalled} />
              </div>
            </div>
          </div>
        ))}
        <button
          onClick={onViewAll}
          className="flex w-40 shrink-0 snap-start flex-col items-start justify-center rounded-lg border border-dashed border-line px-4 text-left text-sm text-muted hover:border-accent hover:text-fg"
          style={{ minHeight: 108 }}
        >
          {t("packages.browse.viewAll")}
          <ChevronRight size={16} className="mt-1" />
        </button>
      </div>
    </section>
  );
}

/* ---------- installed packages tab ---------- */

function InstalledTab({ onBrowse }: { onBrowse: () => void }) {
  const { t, formatDate } = useI18n();
  const { meta, reload } = useInstalled();
  const { entries } = useIndex();
  const [confirm, setConfirm] = useState<{ name: string; version: string } | null>(null);
  const index = useMemo(() => new Map(uniqueByName(entries).map((e) => [`${e.name}:${e.version}`, e])), [entries]);

  const rows = useMemo(
    () => [...meta].sort((a, b) => b.installedAt - a.installedAt).map((m) => ({
      m,
      entry: index.get(`${m.spec.name}:${m.spec.version}`) ?? null,
      // Any published version newer than the installed one (numeric-aware compare).
      newer: uniqueByName(entries).find((e) => e.name === m.spec.name && cmpVer(e.version, m.spec.version) > 0) ?? null,
    })),
    [meta, index, entries],
  );
  const totalSize = meta.reduce((s, m) => s + m.size, 0);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{t("packages.installed.title")}</h2>
        <span className="text-sm text-muted">{t("packages.installed.total", { count: meta.length, size: formatBytes(totalSize) })}</span>
      </div>
      <p className="mt-1 text-sm text-muted">{t("packages.installed.subtitle")}</p>

      {!meta.length ? (
        <div className="mt-8 rounded-lg border border-dashed border-line px-6 py-14 text-center">
          <PackageSearch size={28} className="mx-auto text-muted" />
          <p className="mt-3 font-medium">{t("packages.installed.emptyTitle")}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{t("packages.installed.emptyBody")}</p>
          <Button variant="primary" className="mt-5" onClick={onBrowse}>{t("packages.installed.browse")}</Button>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-surface">
          {rows.map(({ m, entry, newer }) => (
            <li key={m.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <PkgTile name={m.spec.name} size={40} />
              <div className="min-w-0 flex-1">
                <button className="font-semibold hover:text-accent" onClick={() => navigate(`/packages/${m.spec.name}`)}>{m.spec.name}</button>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                  <span className="font-mono">{m.spec.version}</span>
                  <span>{t("packages.installed.installedOn", { date: formatDate(m.installedAt) })}</span>
                  <span>{formatBytes(m.size)}</span>
                  {!entry && <span className="rounded-full border border-line px-2 py-0.5">{t("packages.installed.auto")}</span>}
                </div>
              </div>
              {newer && !entry && (
                <span className="rounded-full border border-accent px-2 py-0.5 text-xs text-accent">
                  {t("packages.installed.updateAvailable", { version: newer.version })}
                </span>
              )}
              <div className="flex items-center gap-2">
                {entry && (
                  <InstallButton
                    entry={entry}
                    installedVersion={m.spec.version}
                    onDone={() => void reload()}
                  />
                )}
                <Button variant="ghost" onClick={() => navigate(`/packages/${m.spec.name}`)}>{t("packages.installed.details")}</Button>
                <Button
                  variant="ghost"
                  className="text-danger hover:bg-danger/10"
                  aria-label={t("packages.install.uninstall")}
                  onClick={() => setConfirm({ name: m.spec.name, version: m.spec.version })}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {confirm && (
        <Dialog
          title={t("packages.install.confirmTitle", { name: confirm.name })}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>{t("common.cancel")}</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await removePackage({ namespace: "preview", name: confirm.name, version: confirm.version });
                  setConfirm(null);
                  await reload();
                }}
              >
                {t("packages.install.uninstall")}
              </Button>
            </>
          }
        >
          <p className="text-sm text-muted">{t("packages.install.confirmBody")}</p>
        </Dialog>
      )}
    </div>
  );
}

/* ---------- browse tab (home + search results) ---------- */

function BrowseTab({ query, setQuery, category, setCategory, sort, setSort }: {
  query: string; setQuery: (v: string) => void;
  category: string | null; setCategory: (v: string | null) => void;
  sort: SortKey; setSort: (v: SortKey) => void;
}) {
  const { t } = useI18n();
  const { entries, stale, error, loading } = useIndex();
  const { byKey, reload } = useInstalled();
  const onInstalled = () => { void reload(); };

  const all = useMemo(() => uniqueByName(entries), [entries]);
  const searching = !!query.trim() || !!category;
  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!searching) return [];
    let list = all;
    if (category) list = list.filter((e) => (e.categories ?? []).some((c) => c.toLowerCase() === category));
    if (q) {
      const score = (e: RegistryEntry) => {
        const name = e.name.toLowerCase();
        if (name === q) return 0;
        if (name.startsWith(q)) return 1;
        if (name.includes(q)) return 2;
        if ((e.description ?? "").toLowerCase().includes(q)) return 3;
        if ((e.keywords ?? []).some((k) => k.toLowerCase().includes(q))) return 4;
        return 99;
      };
      list = list.map((e) => [score(e), e] as const).filter(([s]) => s < 99).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(([, e]) => e);
    }
    if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "updated") list = [...list].sort((a, b) => (b.last_updated ?? "").localeCompare(a.last_updated ?? ""));
    return list;
  }, [all, searching, category, q, sort]);

  const recent = useMemo(
    () => [...all].sort((a, b) => (b.last_updated ?? "").localeCompare(a.last_updated ?? "")).slice(0, 8),
    [all],
  );
  const categories = useMemo(() => categoryCounts(all).slice(0, 12), [all]);
  const featured = useMemo(() => {
    const picks = byNames(all, FEATURED);
    if (!picks.length) return undefined;
    const day = Math.floor(Date.now() / 86400000);
    return picks[day % picks.length];
  }, [all]);

  if (error && !entries.length) {
    return (
      <div className="mt-10 rounded-lg border border-dashed border-line px-6 py-14 text-center">
        <p className="font-medium">{t("packages.indexError")}</p>
        <Button variant="primary" className="mt-4" onClick={() => void ensureIndex(true)}>{t("packages.retry")}</Button>
      </div>
    );
  }

  // Home view: hero + curated rows (only when not searching/filtering).
  if (!searching) {
    return (
      <>
        <section className="pkg-hero relative mt-6 overflow-hidden rounded-xl px-6 py-8 text-white sm:px-10 sm:py-10">
          <div className="pkg-shape" style={{ width: 260, height: 260, right: -60, top: -80 }} />
          <div className="pkg-shape" style={{ width: 140, height: 140, right: 180, bottom: -70, background: "rgb(255 255 255 / 0.1)" }} />
          <div className="relative">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
              <Sparkles size={13} /> {t("packages.featured")}
              {featured && <> · {featured.name} {featured.version}</>}
            </span>
            <h1 className="mt-3 max-w-xl text-2xl font-semibold sm:text-3xl">
              {featured?.description || t("packages.title")}
            </h1>
            <p className="mt-2 max-w-xl text-sm text-white/85">{t("packages.heroTagline")}</p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <div className="relative w-full max-w-md">
                <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/80" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("packages.heroSearch", { count: all.length })}
                  aria-label={t("packages.heroSearch", { count: all.length })}
                  className="w-full rounded-lg border border-white/25 bg-white/15 py-2.5 pl-10 pr-3 text-sm text-white backdrop-blur placeholder:text-white/75 focus:border-white/50"
                />
              </div>
              {featured && (
                <button
                  onClick={() => navigate(`/packages/${featured.name}`)}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[color:var(--accent)] hover:brightness-105"
                >
                  {t("packages.viewDetails")} <ChevronRight size={16} />
                </button>
              )}
            </div>
          </div>
        </section>

        {stale && <p className="mt-3 text-xs text-muted">{t("packages.staleCache")}</p>}

        <CuratedRow title={t("packages.browse.essential")} entries={byNames(all, ESSENTIAL)} icon={<Wrench size={18} />} onInstalled={onInstalled} onViewAll={() => setQuery("")} />
        <CuratedRow title={t("packages.browse.showcase")} entries={byNames(all, SHOWCASE)} icon={<Sparkles size={18} />} onInstalled={onInstalled} onViewAll={() => setQuery("")} />
        <CuratedRow title={t("packages.browse.recent")} entries={recent} icon={<Clock size={18} />} onInstalled={onInstalled} onViewAll={() => { setQuery(""); setSort("updated"); }} />

        {categories.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg font-semibold">{t("packages.browse.categories")}</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {categories.map((c) => (
                <button
                  key={c.name}
                  onClick={() => setCategory(c.name)}
                  className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm hover:border-accent hover:text-accent"
                >
                  {c.name} <span className="text-muted">{c.count}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </>
    );
  }

  // Search / filtered view.
  return (
    <div className="mt-6">
      {stale && <p className="mb-3 text-xs text-muted">{t("packages.staleCache")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setCategory(null)}
          className={`rounded-full px-3 py-1.5 text-sm ${!category ? "bg-accent text-accent-fg" : "border border-line bg-surface hover:border-accent"}`}
        >
          {t("packages.browse.allCategory")}
        </button>
        {categories.map((c) => (
          <button
            key={c.name}
            onClick={() => setCategory(c.name === category ? null : c.name)}
            className={`rounded-full px-3 py-1.5 text-sm ${c.name === category ? "bg-accent text-accent-fg" : "border border-line bg-surface hover:border-accent"}`}
          >
            {c.name}
          </button>
        ))}
        <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
        <label className="relative">
          <span className="sr-only">{t("packages.browse.sortLabel")}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="appearance-none rounded-full border border-line bg-surface px-3 py-1.5 text-sm">
            <option value="relevance">{t("packages.browse.sort.relevance")}</option>
            <option value="name">{t("packages.browse.sort.name")}</option>
            <option value="updated">{t("packages.browse.sort.updated")}</option>
          </select>
        </label>
        <span className="ml-auto text-sm text-muted">{t("packages.browse.results", { count: results.length })}</span>
      </div>

      {loading && !results.length ? (
        <div className="mt-10 text-center text-sm text-muted">…</div>
      ) : results.length === 0 ? (
        <div className="mt-8 rounded-lg border border-dashed border-line px-6 py-14 text-center">
          <PackageSearch size={28} className="mx-auto text-muted" />
          <p className="mt-3 font-medium">{t("packages.browse.noResultsTitle", { query })}</p>
          <p className="mt-1 text-sm text-muted">{t("packages.browse.noResultsBody")}</p>
        </div>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((e) => (
            <PkgCard key={`${e.name}:${e.version}`} entry={e} meta={byKey} onInstalled={onInstalled} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- page ---------- */

export default function PackageManager() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("browse");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("relevance");
  const { meta } = useInstalled();

  const menus = [
    { label: t("packages.title"), items: [
      { label: t("packages.menu.refresh"), onClick: () => void ensureIndex(true) },
      { label: t("packages.menu.home"), onClick: () => navigate("/") },
    ] },
  ];

  return (
    <div className="flex h-full flex-col">
      <TopBar
        compact={false}
        menus={menus}
        leading={<button className="flex h-9 w-9 items-center justify-center rounded hover:bg-sunken" onClick={() => navigate("/")} aria-label={t("packages.menu.home")} title={t("packages.menu.home")}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-muted"><path d="m14.5 5-7 7 7 7" /></svg>
        </button>}
        center={<>{t("app.name")} <span className="mx-1">›</span> <span className="text-fg">{t("packages.title")}</span></>}
        right={<Badge>{t("app.unofficial")}</Badge>}
      />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-6 pb-16">
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              label={t("packages.title")}
              options={[
                { value: "browse", label: t("packages.tabs.browse") },
                { value: "installed", label: `${t("packages.tabs.installed")} (${meta.length})` },
              ]}
            />
            <div className="relative w-full max-w-xs">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setTab("browse"); }}
                placeholder={t("packages.searchPackages")}
                aria-label={t("packages.searchPackages")}
                className="w-full rounded-md border border-line bg-surface py-2 pl-9 pr-3 text-sm placeholder:text-muted"
              />
            </div>
          </div>

          {tab === "browse"
            ? <BrowseTab query={query} setQuery={setQuery} category={category} setCategory={setCategory} sort={sort} setSort={setSort} />
            : <InstalledTab onBrowse={() => setTab("browse")} />}
        </div>
      </main>
    </div>
  );
}
