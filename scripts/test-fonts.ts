/** Tests for the font manager's logic and for giving a running compiler new fonts.   Run: npm run test:fonts */
import { readFileSync } from "node:fs";
import { createTypstCompiler, createTypstFontBuilder } from "@myriaddreamin/typst.ts/compiler";
import { loadFonts } from "@myriaddreamin/typst.ts/options.init";
import { fontGroup, fontSlug, isProjectFont } from "../src/fonts/paths.ts";
import { parseFontIndex } from "../src/fonts/catalog.ts";
import { fetchVerified } from "../src/fonts/download.ts";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a !== b) { failed++; console.log(`  ✗ ${name}\n      got  ${a}\n      want ${b}`); } else console.log("  ✓ " + name);
};

console.log("■ paths and index");
eq("project fonts", ["compiler/fonts/a/x.ttf", "/compiler/fonts/y.OTF", "assets/x.ttf", "compiler/fonts/OFL.txt", "compiler/fonts/w.woff2"].map(isProjectFont), [true, true, false, false, false]);
eq("slug and group", [fontSlug("Be Vietnam Pro"), fontGroup("compiler/fonts/inter/a.ttf"), fontGroup("compiler/fonts/a.ttf")], ["be-vietnam-pro", "compiler/fonts/inter", "compiler/fonts/a.ttf"]);
const file = (path: string) => ({ path, size: 1, sha256: "x", style: "normal", weight: 400 });
const index = parseFontIndex({ schema: 1, base_url: "https://a/", fallback_base_url: "http://insecure/", families: [
  { family: "Ok", files: [file("ofl/ok/Ok.ttf")], subsets: ["menu", "vietnamese"] },
  { family: "Escapes", files: [file("../../x.ttf")] },
] });
eq("unsafe paths and addresses are dropped", [index.bases, index.entries.map((e) => [e.family, e.subsets])], [["https://a/"], [["Ok", ["vietnamese"]]]]);
try { parseFontIndex({ schema: 2, families: [] }); eq("unknown schema refused", false, true); } catch { eq("unknown schema refused", true, true); }

const bytes = new TextEncoder().encode("font");
const sha = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
const asked: string[] = [];
globalThis.fetch = (async (u: string) => { asked.push(u); return new Response(u.startsWith("https://bad/") ? "fonx" : "font"); }) as typeof fetch;
const got = await fetchVerified(["https://bad/", "https://good/"], { path: "ofl/a/A[wght].ttf", size: 4, sha256: sha });
eq("a wrong checksum falls back to the next address, brackets escaped", [got.length, asked[1]], [4, "https://good/ofl/a/A%5Bwght%5D.ttf"]);

console.log("\n■ compiler");
const wasm = readFileSync("node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm");
const font = (n: string) => new Uint8Array(readFileSync(`public/fonts/${n}`));
const compiler = createTypstCompiler();
await compiler.init({ getModule: () => wasm, beforeBuild: [loadFonts([font("LibertinusSerif-Regular.otf")], { assets: false })] });
const use = async (list: Uint8Array[]) => {
  const b = createTypstFontBuilder();
  await b.init({ getModule: () => wasm });
  for (const f of list) await b.addFontData(f);
  await b.build(async (r) => compiler.setFonts(r));
  compiler.addSource("/m.typ", '#set text(font: "DejaVu Sans Mono")\nHello');
  return (await compiler.compile({ mainFilePath: "/m.typ", format: 1 })).result!.length;
};
const without = await use([font("LibertinusSerif-Regular.otf")]);
const added = await use([font("LibertinusSerif-Regular.otf"), font("DejaVuSansMono.ttf"), new Uint8Array([1, 2, 3])]);
const removed = await use([font("LibertinusSerif-Regular.otf")]);
eq("a font added to a running compiler is used, and gone once removed (junk ignored)", [added !== without, removed], [true, without]);

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
