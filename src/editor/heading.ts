import type { FmtLang } from "./format";

/** The Heading button cycles H1 → H4 and back; the drop-down reaches H1 – H6. */
export const CYCLE_MAX = 4;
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

/**
 * Next level for the Heading button, bouncing between 1 and CYCLE_MAX:
 * text → H1 → H2 → H3 → H4 → H3 → H2 → H1 → H2 …  `dir` is the direction the cycle is travelling.
 */
export function cycleTarget(level: number, dir: 1 | -1): { level: number; dir: 1 | -1 } {
  if (level < 1) return { level: 1, dir: 1 };
  if (level > CYCLE_MAX) return { level: CYCLE_MAX, dir: -1 };
  const next = level + dir;
  if (next > CYCLE_MAX) return { level: CYCLE_MAX - 1, dir: -1 };
  if (next < 1) return { level: 2, dir: 1 };
  return { level: next, dir };
}
