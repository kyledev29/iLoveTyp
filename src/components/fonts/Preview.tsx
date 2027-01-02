import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useI18n } from "../../i18n";

let seq = 0;

/** A line of editable sample text set in a font that is loaded only while this is on screen. */
export function Preview({ load, vietnamese }: { load: () => Promise<Uint8Array>; vietnamese: boolean }) {
  const { t } = useI18n();
  const [face, setFace] = useState("");
  const [error, setError] = useState("");
  const [text, setText] = useState(() => t(vietnamese ? "fonts.sampleVi" : "fonts.sample"));
  useEffect(() => {
    let live = true, added: FontFace | null = null;
    const name = `font-preview-${++seq}`;
    void (async () => {
      const font = new FontFace(name, (await load()) as BufferSource);
      await font.load();
      if (!live) return;
      document.fonts.add(font); added = font; setFace(name);
    })().catch((e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; if (added) document.fonts.delete(added); };
    // The font of one row never changes while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (error) return <p role="alert" className="text-sm text-danger">{t("fonts.previewFailed", { message: error })}</p>;
  if (!face) return <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" />{t("fonts.loadingPreview")}</p>;
  return <input aria-label={t("fonts.sampleLabel")} value={text} onChange={(e) => setText(e.target.value)} style={{ fontFamily: face }}
    className="w-full border-0 bg-transparent py-1 text-3xl leading-snug outline-none focus-visible:underline" />;
}
