import type { Text } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import type { Diagnostic } from "../compiler/protocol";

export function toDecorations(doc: Text, diags: Diagnostic[]): DecorationSet {
  const pos = (p: { line: number; col: number }) => {
    const l = doc.line(Math.min(p.line + 1, doc.lines));
    return Math.min(l.from + p.col, l.to);
  };
  const ranges = diags.flatMap((d) => {
    let from = pos(d.from);
    let to = pos(d.to);
    // CodeMirror throws on an empty mark: widen it to one character (backwards at the end of the document).
    if (to <= from) {
      if (from < doc.length) to = from + 1;
      else { to = from; from = Math.max(0, from - 1); }
    }
    if (to <= from) return []; // empty document
    return Decoration.mark({ class: d.severity === "warning" ? "cm-diag-warning" : "cm-diag-error", attributes: { title: d.message } }).range(from, to);
  });
  return Decoration.set(ranges, true);
}
