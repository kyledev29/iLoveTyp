/** Searching, filtering and sorting the font index, and choosing what text shows a font off. */
import type { FontEntry, FontIndex } from "./catalog";

export interface Filters {
  q: string;
  script: string;            // "" = any writing system
  language: string;          // "" = any language
  categories: string[];
  tags: string[];
  variable: boolean;
  italic: boolean;
}
export const NO_FILTERS: Filters = { q: "", script: "", language: "", categories: [], tags: [], variable: false, italic: false };
export type Sort = "featured" | "name" | "styles";

/** The index has no popularity figures, so "featured" is a short hand-picked list, then the alphabet. */
const FEATURED = ["Roboto", "Open Sans", "Inter", "Noto Sans", "Noto Serif", "Source Serif 4", "Lato", "Montserrat", "Merriweather", "EB Garamond",
  "Fira Code", "JetBrains Mono", "Poppins", "Nunito", "Libre Baskerville", "Playfair Display", "Crimson Pro", "IBM Plex Sans", "Source Sans 3", "Lora"];
const featuredRank = new Map(FEATURED.map((f, i) => [f, i]));

export const hasItalic = (e: FontEntry) => e.files.some((f) => f.style === "italic" || f.axes.some((a) => a.tag === "ital" || a.tag === "slnt"));
export const isVariable = (e: FontEntry) => e.files.some((f) => f.variable);

export function filterFonts(index: FontIndex, f: Filters, sort: Sort): FontEntry[] {
  const needle = f.q.trim().toLowerCase();
  const language = f.language ? index.languages.findIndex((l) => l.id === f.language) : -1;
  const list = index.entries.filter((e) =>
    (!needle || e.family.toLowerCase().includes(needle) || e.designer.toLowerCase().includes(needle))
    && (!f.script || e.scripts.includes(f.script))
    && (!f.language || e.languages.includes(language))
    && (!f.categories.length || f.categories.includes(e.category))
    && (!f.tags.length || f.tags.some((t) => e.tags.includes(t)))
    && (!f.variable || isVariable(e))
    && (!f.italic || hasItalic(e)));
  const byName = (a: FontEntry, b: FontEntry) => a.family.localeCompare(b.family);
  if (sort === "styles") return list.sort((a, b) => b.files.length - a.files.length || byName(a, b));
  if (sort === "featured") return list.sort((a, b) => (featuredRank.get(a.family) ?? 999) - (featuredRank.get(b.family) ?? 999) || byName(a, b));
  return list.sort(byName);
}

/** The first article of the Universal Declaration of Human Rights, where the index only has its script's sample. */
const LANGUAGE_SAMPLES: Record<string, string> = {
  vi_Latn: "Tất cả mọi người sinh ra đều được tự do và bình đẳng về nhân phẩm và quyền.",
  fr_Latn: "Tous les êtres humains naissent libres et égaux en dignité et en droits.",
  de_Latn: "Alle Menschen sind frei und gleich an Würde und Rechten geboren.",
  es_Latn: "Todos los seres humanos nacen libres e iguales en dignidad y derechos.",
  pt_Latn: "Todos os seres humanos nascem livres e iguais em dignidade e em direitos.",
  it_Latn: "Tutti gli esseri umani nascono liberi ed eguali in dignità e diritti.",
  id_Latn: "Semua orang dilahirkan merdeka dan mempunyai martabat dan hak-hak yang sama.",
  tr_Latn: "Bütün insanlar hür, haysiyet ve haklar bakımından eşit doğarlar.",
  pl_Latn: "Wszyscy ludzie rodzą się wolni i równi pod względem swej godności i swych praw.",
};
const FALLBACK = "Whereas recognition of the inherent dignity";

/** What to set a family in: what was asked for (language, then writing system), else the family's own script. */
export function sampleFor(index: FontIndex, entry: FontEntry | null, f: Pick<Filters, "script" | "language">): string {
  if (f.language && LANGUAGE_SAMPLES[f.language]) return LANGUAGE_SAMPLES[f.language];
  const script = (f.language && index.languages.find((l) => l.id === f.language)?.script) || f.script || entry?.sampleScript || "Latn";
  return index.samples[script]?.text ?? FALLBACK;
}
