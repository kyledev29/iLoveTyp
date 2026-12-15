import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** Wraps the selection (or inserts an empty pair and places the cursor between). */
export function wrapSelection(view: EditorView, before: string, after = before) {
  const { state } = view;
  view.dispatch(
    state.changeByRange((r) => {
      const text = state.sliceDoc(r.from, r.to);
      const wrapped = text.startsWith(before) && text.endsWith(after) && text.length >= before.length + after.length;
      const insert = wrapped ? text.slice(before.length, text.length - after.length) : before + text + after;
      const from = r.from + (wrapped ? 0 : before.length);
      return { changes: { from: r.from, to: r.to, insert }, range: EditorSelection.range(from, from + (wrapped ? insert.length : text.length)) };
    }),
  );
  view.focus();
}

/** Adds or removes a line prefix such as "= ", "- " or "+ " on every selected line. */
export function toggleLinePrefix(view: EditorView, prefix: string) {
  const { state } = view;
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let p = r.from; p <= r.to; ) {
      const l = state.doc.lineAt(p);
      lines.add(l.number);
      p = l.to + 1;
    }
  }
  const changes = [...lines].map((n) => {
    const l = state.doc.line(n);
    return l.text.startsWith(prefix)
      ? { from: l.from, to: l.from + prefix.length, insert: "" }
      : { from: l.from, insert: prefix };
  });
  view.dispatch({ changes });
  view.focus();
}

export function insertAtCursor(view: EditorView, text: string) {
  view.dispatch(view.state.replaceSelection(text));
  view.focus();
}

export function gotoLine(view: EditorView, line: number, col = 0) {
  const l = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines));
  const pos = Math.min(l.from + col, l.to);
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  view.focus();
}
