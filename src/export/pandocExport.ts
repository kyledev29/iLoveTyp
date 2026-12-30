/**
 * Typst -> pandoc AST -> target format. Going through the AST lets us decide here what happens to
 * each image (embed or ship beside the document). pandoc-wasm only has a flat file system, so
 * project paths are flattened in the sources before pandoc reads them.
 */
import { downloadBlob, safeFileName } from "../lib/download";
import { createZip, type ZipEntry } from "../lib/zip";
import { listFiles, readFile } from "../project/fs";
import type { PandocFormat } from "./formats";
import type { RunReply, RunRequest } from "./export.worker";

const SOURCES = /\.(typ|bib|csv|tsv|json|ya?ml|toml|xml|txt)$/i;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", pdf: "application/pdf" };
const REFERENCE = /\b(image|include|import|read|csv|json|yaml|toml|xml|bibliography)(\s*\(?\s*)"((?:[^"\\\n]|\\.)*)"/g;

const flat = (path: string) => path.replaceAll("/", "__");

function resolve(from: string, ref: string): string {
  const parts = ref.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const p of ref.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

function dataUri(path: string, bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${MIME[path.split(".").pop()!.toLowerCase()] ?? "application/octet-stream"};base64,${btoa(bin)}`;
}

/** Calls `visit` with the [url, title] pair of every image in the AST. */
function eachImage(node: unknown, visit: (target: [string, string]) => void) {
  if (!node || typeof node !== "object") return;
  const n = node as { t?: string; c?: unknown[] };
  if (n.t === "Image") visit(n.c![2] as [string, string]);
  Object.values(node).forEach((child) => eachImage(child, visit));
}

function startPandoc() {
  const worker = new Worker(new URL("./export.worker.ts", import.meta.url), { type: "module" });
  const baseUrl = new URL(import.meta.env.BASE_URL, location.href).href;
  let id = 0;
  return {
    close: () => worker.terminate(),
    run: (options: Record<string, unknown>, files: Record<string, Uint8Array>) => new Promise<Uint8Array>((ok, fail) => {
      worker.onmessage = (e: MessageEvent<RunReply>) => (e.data.ok ? ok(e.data.output) : fail(new Error(e.data.error)));
      worker.onerror = (e) => fail(new Error(e.message || "Pandoc stopped (out of memory?)"));
      worker.postMessage({ id: ++id, baseUrl, options, files } satisfies RunRequest);
    }),
  };
}

export async function exportWithPandoc(o: { projectId: string; main: string; baseName: string; format: PandocFormat; zip: boolean }) {
  const { format } = o;
  const paths = (await listFiles(o.projectId)).map((f) => f.path);
  const exists = new Set(paths);
  const dec = new TextDecoder(), enc = new TextEncoder();
  const inputs: Record<string, Uint8Array> = {};
  const real = new Map<string, string>(); // flat name -> project path
  let usesPackages = false;
  for (const path of paths) {
    real.set(flat(path), path);
    if (!SOURCES.test(path)) continue;
    let bytes = await readFile(o.projectId, path);
    if (/\.typ$/i.test(path)) {
      const text = dec.decode(bytes);
      usesPackages ||= /#?\bimport\s+"@/.test(text);
      bytes = enc.encode(text.replace(REFERENCE, (all, fn, gap, ref) => {
        const target = resolve(path, ref);
        return exists.has(target) ? `${fn}${gap}"${flat(target)}"` : all;
      }));
    }
    inputs[flat(path)] = bytes;
  }

  const pandoc = startPandoc();
  try {
    let json: Uint8Array;
    try {
      json = await pandoc.run({ from: "typst", to: "json", "input-files": [flat(o.main)] }, inputs);
    } catch (e) {
      if (usesPackages) throw new Error("Pandoc cannot read Typst packages (@preview/…). Export to PDF instead, or remove the package import.");
      throw e;
    }
    const ast = JSON.parse(dec.decode(json));

    const targets: [string, string][] = [];
    eachImage(ast.blocks, (t) => targets.push(t));
    const attached = new Map<string, Uint8Array>();
    const asZip = format.images !== "binary" && (o.zip || (format.images === "linked" && targets.some((t) => real.has(t[0]))));
    for (const target of targets) {
      const path = real.get(target[0]);
      if (!path) continue; // a remote or missing image stays as written
      const bytes = await readFile(o.projectId, path);
      if (asZip) { attached.set(path, bytes); target[0] = path; }
      else target[0] = dataUri(path, bytes);
    }
    const title = safeFileName(o.baseName, "document");
    if (!ast.meta.title && (format.id === "html" || format.id === "epub")) {
      ast.meta[format.id === "html" ? "pagetitle" : "title"] = { t: "MetaString", c: o.baseName };
    }

    const bibs = paths.filter((p) => /\.bib$/i.test(p));
    // Pandoc Markdown keeps live [@key] citations when the .bib travels with it; all else gets them rendered.
    const citeproc = bibs.length > 0 && !(format.id === "markdown" && asZip);
    if (bibs.length && !citeproc) ast.meta.bibliography = { t: "MetaList", c: bibs.map((p) => ({ t: "MetaString", c: p })) };
    else delete ast.meta.bibliography; // it names a flattened path, and citeproc gets the files below
    const output = await pandoc.run(
      {
        from: "json", to: format.id, standalone: true, "input-files": ["ast.json"],
        ...(format.id === "html" ? { "html-math-method": { method: "mathml" } } : {}),
        ...(citeproc ? { citeproc: true, bibliography: bibs.map(flat) } : {}),
      },
      { "ast.json": enc.encode(JSON.stringify(ast)), ...Object.fromEntries(bibs.map((p) => [flat(p), inputs[flat(p)]])) },
    );

    const file = `${title}.${format.ext}`;
    if (!asZip) return downloadBlob(new Blob([output as BlobPart]), file);
    for (const p of bibs) attached.set(p, await readFile(o.projectId, p));
    attached.delete(file);
    const entries: ZipEntry[] = [{ path: file, data: output }, ...[...attached].map(([path, data]) => ({ path, data }))];
    downloadBlob(await createZip(entries), `${title}-${format.ext}.zip`);
  } finally {
    pandoc.close();
  }
}
