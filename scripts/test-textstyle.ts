/** Tests for the font, size and colour controls.   Run: npm run test:textstyle */
import { readFileSync } from "node:fs";
import { createTypstCompiler } from "@myriaddreamin/typst.ts/compiler";
import { loadFonts } from "@myriaddreamin/typst.ts/options.init";
import { computeDocumentStyle, computeStyle, familyName, styleAt, type StylePatch } from "../src/editor/textStyle.ts";

let failed = 0;
const outputs: string[] = [];
const eq = (name: string, got: unknown, want: unknown) => {
  if (got !== want) { failed++; console.log(`  ✗ ${name}\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`); } else console.log("  ✓ " + name);
};
/** `|` marks the selection (or the caret) in the input and in the result. */
const run = (src: string, patch: StylePatch) => {
  const a = src.indexOf("|"), b = src.lastIndexOf("|") - (src.indexOf("|") !== src.lastIndexOf("|") ? 1 : 0);
  const s = src.replaceAll("|", "");
  const r = computeStyle(s, a, b, patch);
  if (!r) return null;
  const out = s.slice(0, r.from) + r.insert + s.slice(r.to);
  outputs.push(out);
  return r.selFrom === r.selTo ? out.slice(0, r.selFrom) + "|" + out.slice(r.selFrom) : out.slice(0, r.selFrom) + "|" + out.slice(r.selFrom, r.selTo) + "|" + out.slice(r.selTo);
};
const A = { font: '"A"' }, B = { font: '"B"' };
eq("wrap a selection", run("one |two| three", A), 'one #text(font: "A")[|two|] three');
eq("change the font again: same wrapper", run('one #text(font: "A")[|two|] three', B), 'one #text(font: "B")[|two|] three');
eq("add a size to it", run('#text(font: "A")[|two|]', { size: "14pt" }), '#text(font: "A", size: 14pt)[|two|]');
eq("part of a wrapper nests", run('#text(font: "A")[one |two| three]', B), '#text(font: "A")[one #text(font: "B")[|two|] three]');
eq("a wider selection replaces inner fonts", run('|x #text(font: "A")[y] z|', B), '#text(font: "B")[|x y z|]');
eq("…but keeps their other settings", run('|x #text(font: "A", size: 9pt)[y]|', B), '#text(font: "B")[|x #text(size: 9pt)[y]|]');
eq("cutting through a wrapper takes all of it", run('a|b #text(font: "A")[c|d] e', B), 'a#text(font: "B")[|b cd|] e');
eq("cutting through bold takes all of it", run("|a *b|c*", A), '#text(font: "A")[|a *bc*|]');
eq("clear in the middle splits", run('#text(font: "A")[one |two| three]', { font: null }), '#text(font: "A")[one ]|two|#text(font: "A")[ three]');
eq("clear a whole wrapper", run('x #text(font: "A")[|y|] z', { font: null, size: null, fill: null }), "x |y| z");
eq("headings and lists keep their markers", run("|= Title\n- item|", A), '= #text(font: "A")[|Title]\n- #text(font: "A")[item|]');
eq("caret between words: type in the new font", run("one | two", A), 'one #text(font: "A")[|] two');
eq("caret in a word: the word", run("he|llo", A), '#text(font: "A")[|hello|]');
eq("a following bracket is not swallowed", run("|f|(x)", A), '#text(font: "A")[|f|];(x)');
eq("not in math", run("$ a |b| $", A), null);
eq("not in a set rule", run('#set text(lang: "|vi|")', A), null);
eq("not in raw text", run("`a |b| c`", A), null);
eq("not across a bracket", run("#quote[a |b] c|", A), null);
const doc = (s: string, p: StylePatch) => { const r = computeDocumentStyle(s, p); const out = r ? s.slice(0, r.from) + r.insert + s.slice(r.to) : s; outputs.push(out); return out; };
eq("document font goes after imports", doc('#import "a.typ": *\nHi', A), '#import "a.typ": *\n#set text(font: "A")\nHi');
eq("an existing rule is updated", doc('#set text(font: "A", lang: "vi")\nHi', { font: '"B"', size: "13pt" }), '#set text(font: "B", lang: "vi", size: 13pt)\nHi');
const s = '#set text(size: 12pt)\n#text(font: "A")[x #text(fill: red)[y]]';
const at = styleAt(s, s.indexOf("y"), s.indexOf("y"));
eq("what applies at the caret", `${familyName(at.font)} ${at.size} ${at.fill}`, "A 12pt red");

console.log("\n■ everything produced still compiles");
const compiler = createTypstCompiler();
await compiler.init({ getModule: () => readFileSync("node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm"),
  beforeBuild: [loadFonts([new Uint8Array(readFileSync("public/fonts/LibertinusSerif-Regular.otf"))], { assets: false })] });
const broken: string[] = [];
for (const out of outputs) {
  if (out.startsWith("#import")) continue; // names a file that is not there
  compiler.addSource("/m.typ", out);
  if (!(await compiler.compile({ mainFilePath: "/m.typ", format: 1, diagnostics: "full" })).result) broken.push(out);
}
eq(`${outputs.length} results`, broken.join(" ⏎ "), "");
console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
