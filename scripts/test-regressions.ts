/** Run: npm run test:regressions */
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { toDecorations } from "../src/editor/diagnostics.ts";
import { createZip } from "../src/lib/zip.ts";
import { isBackup, readZip } from "../src/lib/zipImport.ts";

const at = (col: number) => ({ severity: "error", path: "main.typ", package: "", message: "x", from: { line: 0, col }, to: { line: 0, col } });
for (const [doc, col] of [["#", 1], ["#", 0], ["", 0], ["ab", 9]] as const) toDecorations(Text.of([doc]), [at(col)]);
assert.equal(toDecorations(Text.of(["#"]), [at(1)]).size, 1);

const data = new TextEncoder().encode("= Chào");
const project = await createZip([{ path: "main.typ", data }, { path: "trống/" }]);
const items = await readZip(project);
assert.equal(isBackup(items), false);
assert.deepEqual(await items.find((i) => i.path === "main.typ")!.read(), data);

const inner = new Uint8Array(await project.arrayBuffer());
const backup = await readZip(await createZip([{ path: "Thư mục/" }, { path: "Thư mục/Báo cáo.zip", data: inner }, { path: "a.zip", data: inner }]));
assert.equal(isBackup(backup), true);
assert.deepEqual(backup.map((i) => i.path), ["Thư mục", "Thư mục/Báo cáo.zip", "a.zip"]);
assert.equal((await readZip(new Blob([(await backup[1].read()) as BlobPart]))).length, 2);
console.log("all passed");
