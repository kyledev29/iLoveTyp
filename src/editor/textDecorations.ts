/** Shows `#text(…)[…]` for what it does: the content in its font and colour, the markup around it faded. */
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { RangeSet, type Extension, type Range } from "@codemirror/state";
import { argValue, familyName, textSpans } from "./textStyle";

const marker = Decoration.mark({ class: "cm-text-marker" });

function build(view: EditorView, faces: Record<string, string>): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const s of textSpans(view.state.doc.toString())) {
    const face = faces[familyName(argValue(s.args, "font"))?.toLowerCase() ?? ""];
    const color = /^rgb\("(#[0-9a-fA-F]{3,8})"\)$/.exec(argValue(s.args, "fill") ?? "")?.[1];
    const style = [face && `font-family: "${face}"`, color && `box-shadow: inset 0 -0.18em ${color}`].filter(Boolean).join(";");
    out.push(marker.range(s.from, s.cf), marker.range(s.ct, s.to));
    if (style && s.ct > s.cf) out.push(Decoration.mark({ attributes: { style } }).range(s.cf, s.ct));
  }
  return RangeSet.of(out, true);
}

export const textDecorations = (faces: Record<string, string>): Extension => [
  ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = build(view, faces); }
    update(u: ViewUpdate) { if (u.docChanged) this.decorations = build(u.view, faces); }
  }, { decorations: (p) => p.decorations }),
  EditorView.baseTheme({ ".cm-text-marker, .cm-text-marker *": { opacity: "0.45" } }),
];
