// Gzips the wasm engines into public/wasm/*.wasmz (under the 25 MiB per-file limit of
// Cloudflare Pages). The app unpacks each one once and keeps the result in Cache Storage.
// The .wasmz extension stops servers from adding "Content-Encoding: gzip" on their own.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const mod = (...p) => path.join(root, "node_modules", ...p);
const out = path.join(root, "public/wasm");
const LIMIT = 25 * 1024 * 1024;

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const sources = {
  compiler: mod("@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm"),
  pandoc: mod("pandoc-wasm/src/pandoc.wasm"),
};
const index = {};
for (const [name, file] of Object.entries(sources)) {
  const raw = fs.readFileSync(file);
  const packed = zlib.gzipSync(raw, { level: 9 });
  if (packed.length > LIMIT) throw new Error(`${name}.wasmz is over 25 MiB`);
  fs.writeFileSync(path.join(out, `${name}.wasmz`), packed);
  index[name] = { size: packed.length, rawSize: raw.length, hash: createHash("sha256").update(raw).digest("hex").slice(0, 12) };
  console.log(`wasm: ${name} ${(raw.length / 1048576).toFixed(1)} -> ${(packed.length / 1048576).toFixed(1)} MiB`);
}
fs.writeFileSync(path.join(out, "engines.json"), JSON.stringify(index));
fs.copyFileSync(mod("@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm"), path.join(out, "renderer.wasm"));
