/** Package detail page: metadata, usage snippet, README and LICENSE rendered from GitHub. */
import { useMemo, useState } from "react";
import { Check, ChevronLeft, Copy, ExternalLink, FileText, RefreshCw, ScrollText } from "lucide-react";
import { useI18n } from "../i18n";
import { navigate } from "../router";
import { Button } from "../components/ui";
import { TopBar } from "../components/TopBar";
import {
  RAW_PACKAGE_URL,
  cmpVer,
  useIndex,
  useRemoteText,
  type RegistryEntry,
} from "./registry";
import { removePackage } from "../packages/store";
import { InstallButton, CreateProjectButton, PkgTile, VersionChip, useInstalled } from "./PkgKit";
import { Markdown } from "./markdown";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

function TextTab({ url, empty, baseUrl }: { url: string; empty: string; baseUrl?: string }) {
  const { t } = useI18n();
  const { text, loading, error, retry } = useRemoteText(url);

  if (loading) return <div className="py-10 text-center text-sm text-muted">…</div>;
  if (error && text === null)
    return (
      <div className="py-10 text-center">
        <p className="text-sm text-muted">{t("packages.detail.loadFailed")}</p>
        <Button className="mt-3" onClick={() => void retry()}>
          <RefreshCw size={14} /> {t("packages.detail.retry")}
        </Button>
      </div>
    );
  if (!text?.trim()) return <p className="py-10 text-center text-sm text-muted">{empty}</p>;
  return <Markdown source={text} baseUrl={baseUrl} />;
}

export default function PackageDetail({ name, version }: { name: string; version?: string }) {
  const { t, locale } = useI18n();
  const { entries, stale } = useIndex();
  const { latestOf, reload } = useInstalled();
  const [tab, setTab] = useState<"readme" | "license">("readme");
  const [copied, setCopied] = useState(false);

  const versions = useMemo(() => {
    const seen = new Map<string, RegistryEntry>();
    for (const e of entries) if (e.name === name) seen.set(e.version, e);
    return [...seen.values()].sort((a, b) => cmpVer(b.version, a.version));
  }, [entries, name]);

  const entry = useMemo(() => {
    if (version) return versions.find((v) => v.version === version);
    return versions[0];
  }, [versions, version]);

  const installed = latestOf(name);
  const shown = entry ?? (installed
    ? { name, version: installed.spec.version, authors: null, license: null, description: null, homepage: null, repository: null, keywords: null, categories: null, disciplines: null, template: null, last_updated: null, thumbnail: null }
    : undefined);

  const fmt = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso)) : "—";

  if (!shown) {
    return (
      <div className="flex h-full flex-col">
        <DetailTopBar />
        <main className="flex-1 overflow-y-auto p-6">
          <p className="rounded-lg border border-dashed border-line px-6 py-14 text-center text-sm text-muted">{t("packages.detail.notFound")}</p>
        </main>
      </div>
    );
  }

  const importLine = `#import "@preview/${shown.name}:${shown.version}": *`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(importLine);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable */ }
  };

  return (
    <div className="flex h-full flex-col">
      <DetailTopBar name={shown.name} />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-6 pb-16">

          {/* header */}
          <section className="pkg-hero relative mt-6 overflow-hidden rounded-xl px-6 py-7 text-white sm:px-8">
            <div className="pkg-shape" style={{ width: 220, height: 220, right: -50, top: -90 }} />
            <div className="relative flex flex-wrap items-start gap-4">
              <PkgTile name={shown.name} size={64} radius="rounded-xl" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold">{shown.name}</h1>
                  <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-xs">{shown.version}</span>
                </div>
                <p className="mt-1 max-w-2xl text-sm text-white/85">{shown.description || "—"}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(shown.categories ?? []).map((c) => (
                    <button key={c} onClick={() => navigate("/packages")} className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs text-white hover:bg-white/25">{c}</button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {entry && <InstallButton entry={entry} installedVersion={installed?.spec.version} onDone={() => void reload()} />}
                {entry && <CreateProjectButton entry={entry} onDark />}
                {installed && (
                  <Button
                    variant="ghost"
                    className="border border-white/30 text-white hover:bg-white/15"
                    onClick={async () => {
                      await removePackage({ namespace: "preview", name: installed.spec.name, version: installed.spec.version });
                      await reload();
                    }}
                  >
                    {t("packages.install.uninstall")}
                  </Button>
                )}
              </div>
            </div>
            <div className="relative mt-4 flex flex-wrap gap-2">
              {shown.repository && (
                <a href={shown.repository} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-white/25 px-3 py-1.5 text-sm hover:bg-white/10">
                  <ExternalLink size={14} /> {t("packages.detail.repository")}
                </a>
              )}
              {shown.homepage && (
                <a href={shown.homepage} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-white/25 px-3 py-1.5 text-sm hover:bg-white/10">
                  <ExternalLink size={14} /> {t("packages.detail.homepage")}
                </a>
              )}
            </div>
          </section>

          {stale && <p className="mt-2 text-xs text-muted">{t("packages.staleCache")}</p>}

          <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_280px]">
            {/* content: README / LICENSE */}
            <div>
              <div className="flex gap-1 border-b border-line" role="tablist">
                {([["readme", t("packages.detail.readme"), FileText], ["license", t("packages.detail.license"), ScrollText]] as const).map(([v, label, Icon]) => (
                  <button
                    key={v}
                    role="tab"
                    aria-selected={tab === v}
                    onClick={() => setTab(v)}
                    className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm ${tab === v ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg"}`}
                  >
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
              <div className="mt-4">
                {tab === "readme"
                  ? <TextTab url={RAW_PACKAGE_URL(shown.name, shown.version, "README.md")} empty={t("packages.detail.noReadme")} baseUrl={`${RAW_PACKAGE_URL(shown.name, shown.version, "").replace(/[^/]*$/, "")}`} />
                  : <TextTab url={RAW_PACKAGE_URL(shown.name, shown.version, "LICENSE")} empty={t("packages.detail.noReadme")} />}
              </div>
            </div>

            {/* info sidebar */}
            <aside className="space-y-5">
              <section className="rounded-lg border border-line bg-surface p-4">
                <h3 className="text-sm font-semibold">{t("packages.detail.usage")}</h3>
                <p className="mt-1 text-xs text-muted">{t("packages.detail.usageHint")}</p>
                <div className="mt-2 flex items-center gap-2 rounded-md border border-line bg-sunken px-3 py-2">
                  <code className="min-w-0 flex-1 break-all font-mono text-xs">{importLine}</code>
                  <button onClick={() => void copy()} className="shrink-0 text-muted hover:text-fg" aria-label={t("packages.detail.copy")} title={t("packages.detail.copy")}>
                    {copied ? <Check size={15} className="text-accent" /> : <Copy size={15} />}
                  </button>
                </div>
              </section>

              <section className="rounded-lg border border-line bg-surface p-4">
                <h3 className="text-sm font-semibold">{t("settings.sections.about")}</h3>
                <dl className="divide-y divide-line">
                  <Row label={t("packages.detail.authors")}>{(shown.authors ?? []).join(", ") || "—"}</Row>
                  <Row label={t("packages.detail.licenseField")}>{shown.license || "—"}</Row>
                  <Row label={t("packages.detail.updated")}>{fmt(shown.last_updated)}</Row>
                  <Row label={t("packages.detail.categories")}>
                    {(shown.categories ?? []).length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {(shown.categories ?? []).map((c) => (
                          <button key={c} onClick={() => navigate("/packages")} className="rounded-full border border-line px-2 py-0.5 text-xs hover:border-accent hover:text-accent">{c}</button>
                        ))}
                      </div>
                    ) : "—"}
                  </Row>
                  <Row label={t("packages.detail.keywords")}>
                    {(shown.keywords ?? []).length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {(shown.keywords ?? []).map((k) => (
                          <span key={k} className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">{k}</span>
                        ))}
                      </div>
                    ) : "—"}
                  </Row>
                </dl>
              </section>

              {versions.length > 1 && (
                <section className="rounded-lg border border-line bg-surface p-4">
                  <h3 className="text-sm font-semibold">{t("packages.detail.versions")}</h3>
                  <ul className="mt-2 space-y-1">
                    {versions.map((v) => (
                      <li key={v.version}>
                        <button
                          onClick={() => navigate(`/packages/${shown.name}/${v.version}`)}
                          className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-sm hover:bg-sunken ${v.version === shown.version ? "font-medium text-accent" : ""}`}
                        >
                          <VersionChip>{v.version}</VersionChip>
                          <span className="text-xs text-muted">{fmt(v.last_updated)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}

function DetailTopBar({ name }: { name?: string }) {
  const { t } = useI18n();
  return (
    <TopBar
      compact={false}
      menus={[{ label: t("packages.title"), items: [{ label: t("packages.menu.home"), onClick: () => navigate("/") }] }]}
      leading={
        <button className="flex h-9 w-9 items-center justify-center rounded hover:bg-sunken" onClick={() => navigate("/packages")} aria-label={t("packages.detail.back")} title={t("packages.detail.back")}>
          <ChevronLeft size={18} className="text-muted" />
        </button>
      }
      center={<>
        <button className="hover:text-fg" onClick={() => navigate("/packages")}>{t("packages.title")}</button>
        <span className="mx-1">›</span>
        <span className="text-fg">{name ?? ""}</span>
      </>}
    />
  );
}
