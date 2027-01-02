import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useI18n } from "../../i18n";
import type { Axis, FontEntry, FontFileInfo, FontIndex } from "../../fonts/catalog";
import { codePoints } from "../../fonts/cmap";
import { fetchVerified } from "../../fonts/download";
import { AUTO_PREVIEW_LIMIT, fileData, fileFace, regularFile } from "../../fonts/faces";
import { hasItalic, sampleFor } from "../../fonts/filter";
import type { LibraryFont } from "../../fonts/library";
import { formatBytes } from "../../storage/persistence";
import { CopyButton } from "../store/parts";
import { Badge, Button, Segmented } from "../ui";
import { InstallButton, UninstallButton, useFace, useSeen } from "./parts";
import { categoryKey, styleSummary } from "./Browse";
import { usePrefs, type FontActions } from "./state";

type Tab = "specimen" | "glyphs" | "license" | "about";
const WEIGHT_NAMES: Record<number, string> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };

interface Style { weight: number; italic: boolean; file: FontFileInfo }
/** Every weight and slant the family offers: one per static file, or the named steps of a variable one. */
function stylesOf(e: FontEntry): Style[] {
  const out = e.files.flatMap((file) => {
    const w = file.axes.find((a) => a.tag === "wght");
    const weights = w ? Object.keys(WEIGHT_NAMES).map(Number).filter((n) => n >= w.min && n <= w.max) : [file.weight];
    return weights.map((weight) => ({ weight, italic: file.style === "italic", file }));
  });
  return out.sort((a, b) => Number(a.italic) - Number(b.italic) || a.weight - b.weight);
}

/** The Typst rule that gives a document what the tester shows. */
export function typstRule(family: string, weight: number, italic: boolean) {
  const args = [`font: ${JSON.stringify(family)}`, weight !== 400 && `weight: ${weight}`, italic && `style: "italic"`].filter(Boolean);
  return `#set text(${args.join(", ")})`;
}

function StyleRow({ index, family, style, text }: { index: FontIndex; family: string; style: Style; text: string }) {
  const [ref, seen] = useSeen<HTMLLIElement>();
  const { face } = useFace(seen && style.file.size <= AUTO_PREVIEW_LIMIT * 4 ? () => fileFace(index, family, style.file) : null, style.file.path);
  return (
    <li ref={ref} className="py-3">
      <p className="text-xs text-muted">{WEIGHT_NAMES[style.weight] ?? style.weight} {style.weight}{style.italic ? " Italic" : ""}</p>
      <p dir="auto" className="overflow-hidden whitespace-nowrap text-3xl leading-normal [mask-image:linear-gradient(to_right,#000_85%,transparent)]"
        style={face ? { fontFamily: `"${face}"`, fontWeight: style.weight, fontStyle: style.italic ? "italic" : "normal" } : { opacity: 0.25 }}>{text}</p>
    </li>
  );
}

function Specimen({ index, entry }: { index: FontIndex; entry: FontEntry }) {
  const { t } = useI18n();
  const prefs = usePrefs();
  const text = prefs.text || sampleFor(index, entry, prefs.filters);
  const styles = useMemo(() => stylesOf(entry), [entry]);
  const [italic, setItalic] = useState(false);
  const [weight, setWeight] = useState(() => regularFile(entry.files).weight);
  const [size, setSize] = useState(48);
  const [leading, setLeading] = useState(1.35);
  const [draft, setDraft] = useState(text);

  const weights = [...new Set(styles.filter((s) => s.italic === italic).map((s) => s.weight))];
  const nearest = (weights.length ? weights : [400]).reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  const file = styles.find((s) => s.italic === italic && s.weight === nearest)?.file ?? regularFile(entry.files, italic);
  const wght = file.axes.find((a) => a.tag === "wght");
  const shownWeight = wght ? Math.min(wght.max, Math.max(wght.min, weight)) : nearest;
  const others: Axis[] = file.axes.filter((a) => a.tag !== "wght");
  const [axes, setAxes] = useState<Record<string, number>>({});
  const { face, failed } = useFace(() => fileFace(index, entry.family, file), file.path);
  const css = {
    fontFamily: face ? `"${face}"` : undefined, fontWeight: shownWeight, fontStyle: italic ? "italic" : "normal",
    fontVariationSettings: Object.entries(axes).filter(([tag]) => others.some((a) => a.tag === tag)).map(([tag, v]) => `"${tag}" ${v}`).join(", ") || undefined,
  };
  const slider = (label: string, value: number, min: number, max: number, step: number, set: (n: number) => void) => (
    <label key={label} className="block text-sm">
      <span className="flex justify-between text-muted"><span>{label}</span><span className="tabular-nums">{value}</span></span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => set(+e.target.value)} className="w-full accent-[var(--accent)]" />
    </label>
  );

  return (
    <>
      <p dir="auto" style={css} className={`break-words px-2 py-10 text-center text-[clamp(2.25rem,6vw,5rem)] leading-tight ${face ? "" : "opacity-20"}`}>{text}</p>
      {failed && <p role="alert" className="text-sm text-danger">{t("fonts.previewFailed")}</p>}

      <h2 className="mt-4 text-lg font-semibold">{t("fonts.tester")}</h2>
      <div className="mt-3 flex flex-col overflow-hidden rounded-2xl border border-line bg-surface md:flex-row">
        <div className="shrink-0 space-y-4 border-b border-line p-4 md:w-56 md:border-b-0 md:border-r">
          {slider(t("fonts.size"), size, 12, 120, 1, setSize)}
          {wght ? slider(t("fonts.weight"), shownWeight, wght.min, wght.max, 1, setWeight) : (
            <label className="block text-sm"><span className="text-muted">{t("fonts.weight")}</span>
              <select value={shownWeight} onChange={(e) => setWeight(+e.target.value)} className="mt-1 w-full rounded-md border border-line bg-bg px-2 py-1.5">
                {weights.map((w) => <option key={w} value={w}>{WEIGHT_NAMES[w] ?? w} {w}</option>)}
              </select>
            </label>
          )}
          {slider(t("fonts.leading"), leading, 0.9, 2.4, 0.05, setLeading)}
          {others.map((a) => slider(a.tag, axes[a.tag] ?? Math.min(a.max, Math.max(a.min, a.tag === "opsz" ? 14 : a.tag === "wdth" ? 100 : 0)), a.min, a.max, (a.max - a.min) / 200 || 1, (v) => setAxes({ ...axes, [a.tag]: v })))}
          {hasItalic(entry) && entry.files.some((f) => f.style === "italic") && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={italic} onChange={(e) => setItalic(e.target.checked)} />{t("fonts.italic")}</label>
          )}
        </div>
        <textarea dir="auto" aria-label={t("fonts.sampleLabel")} value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false}
          style={{ ...css, fontSize: size, lineHeight: leading }} className="min-h-72 min-w-0 flex-1 resize-y bg-transparent p-5 outline-none" />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all rounded-lg bg-sunken px-3 py-2 text-sm">{typstRule(entry.family, shownWeight, italic)}</code>
        <CopyButton text={typstRule(entry.family, shownWeight, italic)} label={t("fonts.copy")} copiedLabel={t("fonts.copied")} />
      </div>

      <h2 className="mt-10 text-lg font-semibold">{t("fonts.allStyles")}</h2>
      <ul className="mt-2 divide-y divide-line">{styles.map((s) => <StyleRow key={`${s.file.path}:${s.weight}`} index={index} family={entry.family} style={s} text={text} />)}</ul>
    </>
  );
}

function Glyphs({ index, entry }: { index: FontIndex; entry: FontEntry }) {
  const { t } = useI18n();
  const file = regularFile(entry.files);
  const { face } = useFace(() => fileFace(index, entry.family, file), file.path);
  const [chars, setChars] = useState<number[] | null>(null);
  const [limit, setLimit] = useState(240);
  const [q, setQ] = useState("");
  useEffect(() => {
    let live = true;
    fileData(index, entry.family, file).then((d) => { if (live) setChars(codePoints(d)); }, () => { if (live) setChars([]); });
    return () => { live = false; };
  }, [index, entry.family, file]);
  const languages = entry.languages.map((i) => index.languages[i]).filter(Boolean).sort((a, b) => b.population - a.population);
  const shown = languages.filter((l) => !q || `${l.name} ${l.autonym}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <h2 className="mt-6 text-lg font-semibold">{t("fonts.glyphs", { count: chars?.length ?? 0 })}</h2>
      <ul className="mt-3 grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(3.25rem,1fr))]">
        {chars?.slice(0, limit).map((c) => (
          <li key={c} title={`U+${c.toString(16).toUpperCase().padStart(4, "0")}`} style={{ fontFamily: face ? `"${face}"` : undefined }}
            className="flex aspect-square items-center justify-center rounded-lg border border-line bg-surface text-2xl">{String.fromCodePoint(c)}</li>
        ))}
      </ul>
      {!!chars && chars.length > limit && <Button className="mx-auto mt-4 flex" onClick={() => setLimit(limit + 480)}>{t("fonts.more", { count: chars.length - limit })}</Button>}
      <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("fonts.languages", { count: languages.length })}</h2>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("fonts.findLanguage")} placeholder={t("fonts.findLanguage")} className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm" />
      </div>
      <ul className="mt-3 columns-2 gap-6 text-sm md:columns-4">
        {shown.map((l) => <li key={l.id} className="break-inside-avoid py-0.5">{l.name}{l.autonym !== l.name && <span className="ml-1.5 text-muted">{l.autonym}</span>}</li>)}
      </ul>
    </>
  );
}

function License({ index, entry }: { index: FontIndex; entry: FontEntry }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  useEffect(() => {
    let live = true;
    if (entry.licenseFile) fetchVerified(index.bases, entry.licenseFile).then((d) => { if (live) setText(new TextDecoder().decode(d)); }, () => { if (live) setText(t("fonts.licenseFailed")); });
    return () => { live = false; };
  }, [index, entry, t]);
  return <pre className="mt-6 whitespace-pre-wrap rounded-2xl border border-line bg-surface p-5 font-mono text-xs leading-6">{text || entry.license}</pre>;
}

function About({ entry }: { entry: FontEntry }) {
  const { t } = useI18n();
  const rows: [string, string][] = [
    [t("fonts.about.designer"), entry.designer], [t("fonts.category"), t(categoryKey(entry.category))],
    [t("fonts.about.tags"), entry.tags.join(", ")], [t("fonts.about.license"), entry.license], [t("fonts.about.copyright"), entry.copyright],
    [t("fonts.about.size"), formatBytes(entry.files.reduce((n, f) => n + f.size, 0))],
  ];
  return (
    <>
      <dl className="mt-6 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
        {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-words">{v}</dd></div>)}
      </dl>
      {entry.upstream && <a href={entry.upstream} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-1.5 text-sm text-accent hover:underline">{t("fonts.about.source")}<ExternalLink size={13} /></a>}
    </>
  );
}

export function Detail({ index, entry, library, actions, onBack, insert }: {
  index: FontIndex; entry: FontEntry; library: LibraryFont[]; actions: FontActions; onBack: () => void; insert?: (name: string) => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("specimen");
  const installed = library.find((f) => f.family === entry.family);
  const file = regularFile(entry.files);
  const { face } = useFace(() => fileFace(index, entry.family, file), file.path);
  return (
    <div className="pb-10 pt-4">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={15} />{t("fonts.allFonts")}</button>
      <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-words text-5xl leading-tight" style={{ fontFamily: face ? `"${face}"` : undefined }}>{entry.family}</h1>
          <p className="mt-1 text-sm text-muted">{t("fonts.designedBy", { name: entry.designer })}</p>
          <div className="mt-3 flex flex-wrap gap-2"><Badge>{t(categoryKey(entry.category))}</Badge><Badge>{styleSummary(t, entry)}</Badge>{entry.tags.map((x) => <Badge key={x}>{x.replace("/", ": ")}</Badge>)}</div>
        </div>
        <div className="flex items-center gap-2">
          <InstallButton large family={entry.family} installed={!!installed} actions={actions} onInstall={() => void actions.install(index, entry)} />
          {installed && insert && <Button variant="primary" onClick={() => insert(installed.names?.[0] ?? entry.family)}>{t("fonts.insert")}</Button>}
          {installed && <UninstallButton font={installed} actions={actions} />}
        </div>
      </header>
      <div className="mt-6 overflow-x-auto">
        <Segmented<Tab> label={entry.family} value={tab} onChange={setTab} options={(["specimen", "glyphs", "license", "about"] as const).map((v) => ({ value: v, label: t(`fonts.tabs.${v}`) }))} />
      </div>
      {tab === "specimen" && <Specimen index={index} entry={entry} />}
      {tab === "glyphs" && <Glyphs index={index} entry={entry} />}
      {tab === "license" && <License index={index} entry={entry} />}
      {tab === "about" && <About entry={entry} />}
    </div>
  );
}
