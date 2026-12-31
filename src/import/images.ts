/**
 * Makes every image in a pandoc AST something Typst can load: a file of the project, a data URI
 * or a downloaded picture saved under assets/media/. What cannot be had stays as a link, never silently lost.
 */
type Node = { t: string; c?: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface ImageContext {
  /** Folder of the source document, "" or ending in "/". */
  dir: string;
  /** Every file of the project (paths from its root). */
  existing: Set<string>;
  /** Pictures pandoc unpacked from the document itself; downloads are added here. */
  media: Record<string, Uint8Array>;
}

const MAX_BYTES = 20 * 1024 * 1024;

function sniff(b: Uint8Array): string | null {
  const head = new TextDecoder().decode(b.subarray(0, 512)).trimStart();
  if (b[0] === 0x89 && b[1] === 0x50) return "png";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (head.startsWith("GIF8")) return "gif";
  if (head.startsWith("RIFF") && new TextDecoder().decode(b.subarray(8, 12)) === "WEBP") return "webp";
  if (head.startsWith("%PDF")) return "pdf";
  if (/^(<\?xml|<!--|<!DOCTYPE svg|<svg)/i.test(head) && new TextDecoder().decode(b.subarray(0, 4096)).includes("<svg")) return "svg";
  return null;
}

async function save(ctx: ImageContext, prefix: string, bytes: Uint8Array): Promise<string> {
  const ext = sniff(bytes);
  if (!ext || bytes.length > MAX_BYTES) throw new Error("not a usable picture");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  const name = `assets/media/${prefix}-${Array.from(digest.subarray(0, 8), (x) => x.toString(16).padStart(2, "0")).join("")}.${ext}`;
  ctx.media[name] = bytes;
  return name;
}

function normalize(path: string): string {
  const parts: string[] = [];
  for (const p of path.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

/** The path Typst should use (relative to the document's folder), or null. */
async function locate(url: string, ctx: ImageContext): Promise<string | null> {
  if (url.startsWith("data:")) return save(ctx, "inline", new Uint8Array(await (await fetch(url)).arrayBuffer()));
  if (/^(https?:)?\/\//i.test(url)) {
    const res = await fetch(url.startsWith("//") ? `https:${url}` : url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000) });
    if (!res.ok || Number(res.headers.get("content-length")) > MAX_BYTES) return null;
    return save(ctx, "web", new Uint8Array(await res.arrayBuffer()));
  }
  if (ctx.media[url]) return url;
  let path = url.replace(/[?#].*$/, "");
  try { path = decodeURIComponent(path); } catch { /* a literal % */ }
  const full = normalize(path.startsWith("/") ? path : ctx.dir + path);
  // LaTeX often leaves the extension out.
  const ext = ["", ".png", ".jpg", ".jpeg", ".pdf", ".svg"].find((e) => ctx.existing.has(full + e));
  if (ext === undefined || !/\.(png|jpe?g|gif|svg|webp|pdf)$/i.test(full + ext)) return null;
  return (path.startsWith("/") ? path : path.replace(/^\.\//, "")) + ext;
}

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((v) => v !== undefined)?.replaceAll("&amp;", "&");

/** The picture an <img> tag stands for: lazy loaders and srcset keep the real one outside `src`. */
function imageSource(tag: string): string | undefined {
  const src = attribute(tag, "src");
  const lazy = attribute(tag, "data-src") ?? attribute(tag, "data-original") ?? attribute(tag, "data-lazy-src");
  if (lazy) return lazy;
  if (src && !src.startsWith("data:")) return src;
  // The largest candidate of a srcset; a data: src next to it is only a placeholder.
  const set = (attribute(tag, "data-srcset") ?? attribute(tag, "srcset"))?.split(/,\s+|,(?=https?:)/)
    .map((c) => c.trim().split(/\s+/)).filter((c) => c[0])
    .sort((a, b) => parseFloat(b[1] ?? "1") - parseFloat(a[1] ?? "1"))[0]?.[0];
  return set ?? src;
}

/** Gives every <img> of an HTML document a plain `src`, the only thing pandoc reads. */
export function plainImageSources(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = imageSource(tag);
    if (!src || src === attribute(tag, "src")) return tag;
    const bare = tag.replace(/\ssrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, "");
    return `<img src="${src.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"${bare.slice(4)}`;
  });
}

/** <img> tags in raw HTML would be dropped by the Typst writer: turn them into real images. */
function fromHtml(html: string): Node[] {
  return (html.match(/<img\b[^>]*>/gi) ?? []).flatMap((tag) => {
    const src = imageSource(tag);
    if (!src) return [];
    const width = attribute(tag, "width");
    const alt = attribute(tag, "alt");
    return [{ t: "Image", c: [["", [], width && /^\d+(\.\d+)?(%|px)?$/.test(width) ? [["width", width]] : []], alt ? [{ t: "Str", c: alt }] : [], [src, ""]] }];
  });
}

/** Rewrites the AST in place and returns how many pictures could not be had. */
export async function rewriteImages(root: unknown, ctx: ImageContext): Promise<number> {
  const images: Node[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    const node = value as Node;
    if ((node.t === "RawInline" || node.t === "RawBlock") && /html/i.test(node.c[0])) {
      const found = fromHtml(node.c[1]);
      if (found.length) {
        if (node.t === "RawBlock") { node.t = "Para"; node.c = found; }
        else Object.assign(node, found[0]);
      }
    }
    if (node.t === "Image") images.push(node);
    else Object.values(value).forEach(walk);
  };
  walk(root);

  let failed = 0;
  const seen = new Map<string, Promise<string | null>>();
  for (let i = 0; i < images.length; i += 4) { // a few downloads at a time
    await Promise.all(images.slice(i, i + 4).map(async (image) => {
      const [attr, alt, [url, title]] = image.c;
      if (!seen.has(url)) seen.set(url, locate(url, ctx).catch(() => null));
      const path = await seen.get(url)!;
      if (path !== null) { image.c[2][0] = path; return; }
      failed++;
      const remote = /^https?:/i.test(url);
      const text = alt.length ? alt : [{ t: "Str", c: url.startsWith("data:") ? "image" : url }];
      image.t = remote ? "Link" : "Span";
      image.c = remote ? [attr, text, [url, title]] : [attr, text];
    }));
  }
  return failed;
}
