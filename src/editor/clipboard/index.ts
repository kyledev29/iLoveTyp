import type { FmtLang } from "../format";
import { attachImages, imageSources, isRich, type Block } from "./ir";
import { parseHtml } from "./parse";
import { blocksMd, inlineMd } from "./markdown";
import { blocksTyp, inlineTyp } from "./typst";

export { fetchImages } from "./images";

export interface PasteContext {
  /** The text just before and after the place the paste goes to (a few dozen characters are enough). */
  before: string;
  after: string;
}

export interface Converted {
  text: string;
  /** Block-level content (table, heading, list, a lone image …): it goes on lines of its own. Otherwise it is text for the cursor. */
  block: boolean;
}

/** Clipboard HTML that is worth converting, read but not yet rendered. */
export interface Prepared {
  blocks: Block[];
  /** The pictures in it (http(s) and data: addresses), which the editor may fetch and store before rendering. */
  images: string[];
}

const MAX_HTML = 4_000_000;

/**
 * Reads the `text/html` of the clipboard. Null when it says nothing that plain text does not (a code editor's coloured
 * spans, a plain selection), so the ordinary text paste applies.
 */
export function prepareHtml(html: string): Prepared | null {
  if (!html || html.length > MAX_HTML) return null;
  try {
    const blocks = parseHtml(html);
    return blocks.length && isRich(blocks) ? { blocks, images: imageSources(blocks) } : null;
  } catch {
    return null;
  }
}

/**
 * Renders it as Typst or Markdown. `files` maps an image address to the path it was stored at (relative to the document);
 * an image missing from it is written as a link, or as its alt text.
 */
export function renderPrepared(p: Prepared, lang: FmtLang, ctx: PasteContext = { before: "", after: "" }, files?: ReadonlyMap<string, string>): Converted | null {
  try {
    if (files?.size) attachImages(p.blocks, files);
    const { blocks } = p;
    const first = blocks[0];
    const loneImage = blocks.length === 1 && first.t === "p" && first.c.length === 1 && first.c[0].t === "img" && !!first.c[0].file;

    if (blocks.length === 1 && first.t === "p" && !loneImage) {
      const lineStart = /(^|\n)[ \t]*$/.test(ctx.before);
      const base = { oneLine: false, lineStart, prev: ctx.before.slice(-1), next: ctx.after.slice(0, 1) };
      const text = lang === "typst" ? inlineTyp(first.c, base) : inlineMd(first.c, { ...base, table: false });
      return text ? { text, block: false } : null;
    }
    const text = lang === "typst" ? blocksTyp(blocks) : blocksMd(blocks);
    return text ? { text, block: true } : null;
  } catch {
    return null;
  }
}

/** Synchronous conversion, without fetching pictures. */
export function htmlToMarkup(html: string, lang: FmtLang, ctx?: PasteContext): Converted | null {
  const p = prepareHtml(html);
  return p ? renderPrepared(p, lang, ctx) : null;
}
