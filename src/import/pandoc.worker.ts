/// <reference lib="webworker" />
import { createPandocInstance } from "pandoc-wasm/core";
import { plainImageSources, rewriteImages } from "./images";
import { ensureEngine } from "../offline/engine";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
export interface PandocRequest { baseUrl: string; from: string; name: string; files: Record<string, Uint8Array>; images: { dir: string; existing: string[] } }
export type PandocReply = { ok: true; typst: string; media: Record<string, Uint8Array>; lost: number } | { ok: false; error: string };

let pandoc: ReturnType<typeof createPandocInstance> | null = null;

ctx.onmessage = async (e: MessageEvent<PandocRequest>) => {
  const { baseUrl, from, name, files, images } = e.data;
  try {
    pandoc ??= ensureEngine(baseUrl, "pandoc").then((w) => createPandocInstance(w as Uint8Array<ArrayBuffer>));
    const inputs = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Blob([v as BlobPart])]));
    const instance = await pandoc;
    // Two steps, so that images can be resolved on the AST. Only containers need their media unpacked:
    // for text formats pandoc would replace every picture it cannot read itself with its caption.
    const container = /^(docx|odt|pptx|xlsx|epub|fb2|rtf|ipynb)$/.test(from);
    if (from === "html") inputs[name] = new Blob([plainImageSources(new TextDecoder().decode(files[name]))]);
    const read = await instance.convert({ from, to: "json", "input-files": [name], ...(container ? { "extract-media": "assets" } : {}) }, null, inputs);
    if (!read.stdout) throw new Error(read.stderr.trim() || "Pandoc produced no output");
    const media: Record<string, Uint8Array> = {};
    for (const [p, blob] of Object.entries(read.mediaFiles)) media[p] = new Uint8Array(await (blob as Blob).arrayBuffer());
    const ast = JSON.parse(read.stdout);
    const lost = await rewriteImages(ast.blocks, { ...images, existing: new Set(images.existing), media });
    const r = await instance.convert({ from: "json", to: "typst", standalone: true, "input-files": ["ast.json"] }, null, { "ast.json": new Blob([JSON.stringify(ast)]) });
    if (!r.stdout) throw new Error(r.stderr.trim() || "Pandoc produced no output");
    ctx.postMessage({ ok: true, typst: r.stdout, media, lost } satisfies PandocReply);
  } catch (err) {
    ctx.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies PandocReply);
  }
};
