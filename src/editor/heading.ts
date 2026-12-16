import type { FmtLang } from "./format";

/** The Heading button cycles text → H1 → H3 → text; the drop-down reaches H1 – H6. */
export const CYCLE_MAX = 3;
export const MAX_LEVEL = 6;

const HEADING: Record<FmtLang, RegExp> = {
  typst: /^([ \t]*)(=+)[ \t]+/,
  markdown: /^( {0,3})(#{1,6})[ \t]+/,
};

/** Heading level of a line (0 = normal text). `start`..`end` covers the marker and the spaces after it. */
export function parseHeading(line: string, lang: FmtLang): { level: number; start: number; end: number } | null {
  const m = HEADING[lang].exec(line);
  return m ? { level: m[2].length, start: m[1].length, end: m[0].length } : null;
}

export const headingMarker = (lang: FmtLang, level: number) => (lang === "typst" ? "=" : "#").repeat(level) + " ";

/** Next level for the Heading button: text → H1 → H2 → H3 → text. H4 – H6 also go back to text. */
export function cycleTarget(level: number): number {
  return level >= CYCLE_MAX ? 0 : level + 1;
}
