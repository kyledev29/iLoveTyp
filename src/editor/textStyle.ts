/**
 * Word-like character formatting for Typst source: font, size and colour, written as `#text(…)[…]`.
 * Plain string functions, independent of CodeMirror. Nothing is changed where wrapping would break the code.
 */
import { scanTypst, type FmtResult } from "./format";

export type StyleKey = "font" | "size" | "fill";
/** Values are Typst source (`"Lobster"`, `12pt`, `rgb("#c00000")`); null takes the setting away. */
export type StylePatch = Partial<Record<StyleKey, string | null>>;
export const STYLE_KEYS: StyleKey[] = ["font", "size", "fill"];

export interface TextSpan { from: number; to: number; cf: number; ct: number; args: string[] }

/** Index just after the bracket that closes the one at `open`, skipping strings; -1 when it never closes. */
function closing(s: string, open: number, strings: boolean): number {
  const o = s[open], c = o === "(" ? ")" : "]";
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (strings && s[i] === '"') { for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === "\\") i++; }
    else if (s[i] === o) depth++;
    else if (s[i] === c && --depth === 0) return i + 1;
  }
  return -1;
}

function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') { for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === "\\") i++; }
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && !depth) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out.map((a) => a.trim()).filter(Boolean);
}

/** Every `#text(…)[…]` in the source. */
export function textSpans(s: string): TextSpan[] {
  const out: TextSpan[] = [];
  for (let i = s.indexOf("#text("); i >= 0; i = s.indexOf("#text(", i + 1)) {
    const argsEnd = closing(s, i + 5, true);
    if (argsEnd < 0 || s[argsEnd] !== "[") continue;
    const end = closing(s, argsEnd, false);
    if (end < 0) continue;
    out.push({ from: i, to: end, cf: argsEnd + 1, ct: end - 1, args: splitArgs(s.slice(i + 6, argsEnd - 1)) });
  }
  return out;
}

const keyOf = (arg: string) => /^([a-z-]+)\s*:/.exec(arg)?.[1] ?? "";
export const argValue = (args: string[], key: StyleKey) => args.find((a) => keyOf(a) === key)?.replace(/^[a-z-]+\s*:\s*/, "");

function patchArgs(args: string[], patch: StylePatch): string[] {
  const out = [...args];
  for (const key of STYLE_KEYS) {
    const v = patch[key];
    if (v === undefined) continue;
    const at = out.findIndex((a) => keyOf(a) === key);
    if (v === null) { if (at >= 0) out.splice(at, 1); }
    else if (at >= 0) out[at] = `${key}: ${v}`;
    else out.push(`${key}: ${v}`);
  }
  return out;
}
const wrap = (args: string[], content: string) => (args.length ? `#text(${args.join(", ")})[${content}]` : content);
/** `#text()[x](…)` would call the result: a `;` ends the expression where the next character could continue it. */
const ender = (args: string[], next: string) => (args.length && /^([([]|\.\p{L})/u.test(next) ? ";" : "");

/** False inside code, math, raw text, a comment or a `#set`/`#let` line, where markup cannot be wrapped. */
function isMarkup(s: string, at: number): boolean {
  const line = s.slice(s.lastIndexOf("\n", at - 1) + 1, at);
  if (/^\s*#(set|let|show|import|include)\b/.test(line) && !line.includes("[")) return false;
  if (/(^|[^:])\/\//.test(line)) return false;
  if (/#[\p{L}\p{N}_.-]+\([^)\][]*$/u.test(line)) return false;
  const before = s.slice(0, at).replace(/\\./g, "").replace(/"(?:[^"\\\n]|\\.)*"/g, "");
  return (before.split("$").length - 1) % 2 === 0 && (before.split("`").length - 1) % 2 === 0;
}
const balanced = (s: string) => {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "[") depth++;
    else if (s[i] === "]" && --depth < 0) return false;
  }
  return depth === 0;
};

const PREFIX = /^[ \t]*(?:=+[ \t]+|[-+/][ \t]+|\d+\.[ \t]+)/;
const CODE_LINE = /^[ \t]*#(set|let|show|import|include)\b/;

/** Removes the patched settings from the wrappers inside a piece of text, so the new choice wins. */
function strip(piece: string, patch: StylePatch): string {
  const cleared = Object.fromEntries(STYLE_KEYS.filter((k) => patch[k] !== undefined).map((k) => [k, null]));
  const outer = textSpans(piece)[0];
  if (!outer) return piece;
  const args = patchArgs(outer.args, cleared), rest = piece.slice(outer.to);
  return piece.slice(0, outer.from) + wrap(args, strip(piece.slice(outer.cf, outer.ct), patch)) + ender(args, rest) + strip(rest, patch);
}

/** Applies `patch` to text[a,b). Returns null when that place cannot be formatted. */
export function computeStyle(s: string, a: number, b: number, patch: StylePatch): FmtResult | null {
  const setting = STYLE_KEYS.some((k) => typeof patch[k] === "string");
  if (a === b) {
    // With the caret inside a word, the word is meant.
    const head = /[\p{L}\p{N}]+$/u.exec(s.slice(0, a))?.[0], tail = /^[\p{L}\p{N}]+/u.exec(s.slice(a))?.[0];
    if (head && tail) { a -= head.length; b += tail.length; }
  } else {
    while (a < b && /\s/.test(s[a])) a++;
    while (b > a && /\s/.test(s[b - 1])) b--;
  }
  if (!isMarkup(s, a) || !isMarkup(s, b)) return null;
  let spans = textSpans(s);

  // A selection that cuts through a marker takes in the whole of what it cuts.
  const marked = [...spans, ...scanTypst(s, "bold"), ...scanTypst(s, "italic")];
  for (let grew = true; grew && a < b;) {
    grew = false;
    for (const m of marked) {
      const overlaps = a < m.to && b > m.from, inside = a >= m.cf && b <= m.ct, around = a <= m.from && b >= m.to;
      if (overlaps && !inside && !around) {
        const na = Math.min(a, m.from), nb = Math.max(b, m.to);
        // Exactly the content of a wrapper (or less) is fine; anything else grows to the whole wrapper.
        if (na !== a || nb !== b) { a = na; b = nb; grew = true; }
      }
    }
  }

  // The selection is a wrapper, or exactly what one holds (or the caret is in an empty one): change that wrapper.
  const own = spans.filter((x) => (x.cf === a && x.ct === b) || (x.from === a && x.to === b)).sort((x, y) => (x.to - x.from) - (y.to - y.from))[0];
  if (own) {
    const args = patchArgs(own.args, patch), content = strip(s.slice(own.cf, own.ct), patch);
    const head = args.length ? `#text(${args.join(", ")})[` : "";
    const insert = wrap(args, content) + ender(args, s.slice(own.to));
    const selFrom = own.from + head.length;
    return { from: own.from, to: own.to, insert, selFrom, selTo: selFrom + content.length };
  }

  const around = spans.filter((x) => x.cf <= a && b <= x.ct).sort((x, y) => (x.to - x.from) - (y.to - y.from))[0];
  if (!setting) {
    // Taking a setting away in the middle of a wrapper splits it in three.
    if (around && STYLE_KEYS.some((k) => patch[k] === null && argValue(around.args, k) !== undefined)) {
      const left = s.slice(around.cf, a), mid = s.slice(a, b), right = s.slice(b, around.ct);
      if (!balanced(left) || !balanced(mid)) return null;
      const args = patchArgs(around.args, patch);
      const first = left ? wrap(around.args, left) : "", head = args.length ? `#text(${args.join(", ")})[` : "";
      const insert = first + wrap(args, mid) + (right ? wrap(around.args, right) : "") + ender(around.args, s.slice(around.to));
      const selFrom = around.from + first.length + head.length;
      return { from: around.from, to: around.to, insert, selFrom, selTo: selFrom + mid.length };
    }
    if (a === b) return null;
    if (!balanced(s.slice(a, b))) return null;
    const insert = strip(s.slice(a, b), patch);
    return { from: a, to: b, insert, selFrom: a, selTo: a + insert.length };
  }

  const args = patchArgs([], patch);
  const head = `#text(${args.join(", ")})[`;
  if (a === b) return { from: a, to: a, insert: `${head}]${ender(args, s.slice(a))}`, selFrom: a + head.length, selTo: a + head.length };

  const selection = s.slice(a, b);
  const lineStart = s.lastIndexOf("\n", a - 1) + 1;
  const structured = /\n[ \t]*\n/.test(selection) || s.slice(lineStart, b).split("\n").some((l) => PREFIX.test(l) || CODE_LINE.test(l));
  if (!structured) {
    if (!balanced(selection)) return null;
    const content = strip(selection, patch);
    return { from: a, to: b, insert: head + content + "]" + ender(args, s.slice(b)), selFrom: a + head.length, selTo: a + head.length + content.length };
  }
  // Headings, list items and paragraphs keep their structure: each line is wrapped by itself.
  let out = "", done = a, first = -1, last = -1;
  for (let ls = lineStart; ls < b;) {
    let le = s.indexOf("\n", ls); if (le < 0) le = s.length;
    const line = s.slice(ls, le);
    let from = Math.max(ls, a), to = Math.min(le, b);
    const m = PREFIX.exec(line);
    if (m) from = Math.max(from, ls + m[0].length);
    while (from < to && /\s/.test(s[from])) from++;
    while (to > from && /\s/.test(s[to - 1])) to--;
    if (from < to && !CODE_LINE.test(line)) {
      const piece = s.slice(from, to);
      if (!balanced(piece)) return null;
      const content = strip(piece, patch);
      out += s.slice(done, from) + head;
      if (first < 0) first = a + out.length;
      out += content;
      last = a + out.length;
      out += "]";
      done = to;
    }
    ls = le + 1;
  }
  if (first < 0) return null;
  return { from: a, to: b, insert: out + s.slice(done, b), selFrom: first, selTo: last };
}

const SET = /^#set text\(/m;

/** The same settings for the whole document: kept in one `#set text(…)` rule near the top. */
export function computeDocumentStyle(s: string, patch: StylePatch): { from: number; to: number; insert: string } | null {
  const m = SET.exec(s);
  if (m) {
    const open = m.index + m[0].length - 1, end = closing(s, open, true);
    if (end < 0) return null;
    const args = patchArgs(splitArgs(s.slice(open + 1, end - 1)), patch);
    if (args.length) return { from: m.index, to: end, insert: `#set text(${args.join(", ")})` };
    return { from: m.index, to: s[end] === "\n" ? end + 1 : end, insert: "" };
  }
  const args = patchArgs([], patch);
  if (!args.length) return null;
  const lead = /^(?:(?:\/\/|#import\b)[^\n]*\n)*/.exec(s)![0].length;
  return { from: lead, to: lead, insert: `#set text(${args.join(", ")})\n` };
}

/** What is in force at the caret or around the selection. */
export function styleAt(s: string, a: number, b: number): Partial<Record<StyleKey, string>> {
  const out: Partial<Record<StyleKey, string>> = {};
  const m = SET.exec(s);
  if (m && m.index <= a) {
    const open = m.index + m[0].length - 1, end = closing(s, open, true);
    if (end > 0) for (const k of STYLE_KEYS) { const v = argValue(splitArgs(s.slice(open + 1, end - 1)), k); if (v) out[k] = v; }
  }
  const around = textSpans(s).filter((x) => (x.cf <= a && b <= x.ct) || (x.from === a && x.to === b)).sort((x, y) => (y.to - y.from) - (x.to - x.from));
  for (const x of around) for (const k of STYLE_KEYS) { const v = argValue(x.args, k); if (v) out[k] = v; }
  return out;
}

/** `"Lobster"` or `("Lobster", …)` → Lobster. */
export const familyName = (value: string | undefined) => /"((?:[^"\\]|\\.)*)"/.exec(value ?? "")?.[1];
