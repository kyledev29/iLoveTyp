/** The fonts installed on this device. Any project can use them. */
import { useRef, useState } from "react";
import { HardDrive, Upload } from "lucide-react";
import { useI18n } from "../../i18n";
import { addFace } from "../../fonts/faces";
import type { LibraryFont } from "../../fonts/library";
import { fontRule, isFontFile } from "../../fonts/paths";
import { formatBytes } from "../../storage/persistence";
import { CopyButton } from "../store/parts";
import { Badge, Button } from "../ui";
import { UninstallButton, openOnClick, useFace, useSeen } from "./parts";
import { usePrefs, type FontActions } from "./state";

const SAMPLE = "Aa Bb Cc Dd Ee Ff Gg 0123456789";

/** The file to show a family with: the regular one, and never an italic while there is an upright. */
const upright = (f: LibraryFont) => {
  const files = f.files.filter((x) => isFontFile(x.name));
  return files.find((x) => /regular/i.test(x.name) && !/italic/i.test(x.name)) ?? files.find((x) => !/italic/i.test(x.name)) ?? files[0];
};

function Sample({ font }: { font: LibraryFont }) {
  const { text, size } = usePrefs();
  const [ref, seen] = useSeen<HTMLDivElement>();
  const file = upright(font);
  const id = `installed:${font.family}:${file?.name}:${file?.data.length}`;
  const { face } = useFace(seen && file ? () => addFace(id, async () => file.data) : null, id);
  return (
    <div ref={ref} style={{ height: size * 1.45 }} className="mt-2 overflow-hidden">
      {face && <p dir="auto" style={{ fontFamily: `"${face}"`, fontSize: size, lineHeight: 1.45 }} className="whitespace-nowrap">{text || SAMPLE}</p>}
    </div>
  );
}

export function Installed({ library, actions, onOpen }: { library: LibraryFont[]; actions: FontActions; onOpen?: (family: string) => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const shown = library.filter((f) => f.family.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="pb-10 pt-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("fonts.nav.installed")}</h1>
          <p className="mt-0.5 text-sm text-muted">{t("fonts.librarySummary", { count: library.length, size: formatBytes(library.reduce((n, f) => n + f.size, 0)) })}</p>
        </div>
        <Button onClick={() => input.current?.click()}><Upload size={15} />{t("fonts.importFiles")}</Button>
        <input ref={input} type="file" accept=".ttf,.otf,.ttc,.otc" multiple hidden onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void actions.importFiles(files); }} />
      </div>
      {!library.length ? (
        <div className="mt-8 rounded-xl border border-dashed border-line px-6 py-14 text-center">
          <HardDrive size={32} strokeWidth={1.4} className="mx-auto text-muted" />
          <p className="mx-auto mt-3 max-w-md text-sm text-muted">{t("fonts.libraryEmpty")}</p>
        </div>
      ) : (
        <>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("fonts.findInstalled")} placeholder={t("fonts.findInstalled")}
            className="mt-4 w-full rounded-full border border-line bg-surface px-4 py-2 text-sm placeholder:text-muted" />
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface">
            {shown.map((f) => (
              <li key={f.family} onClick={openOnClick(onOpen && !f.local ? () => onOpen(f.family) : undefined)} className={`p-4 ${onOpen && !f.local ? "cursor-pointer hover:bg-sunken/50" : ""}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                    {onOpen && !f.local ? <button onClick={() => onOpen(f.family)} className="text-[15px] font-semibold hover:underline">{f.family}</button> : <h3 className="text-[15px] font-semibold">{f.family}</h3>}
                    <span className="text-xs text-muted">{t("fonts.fileCount", { count: f.files.filter((x) => isFontFile(x.name)).length })}</span>
                    <span className="text-xs text-muted">{formatBytes(f.size)}</span>
                    {f.local && <Badge>{t("fonts.local")}</Badge>}
                  </div>
                  <UninstallButton font={f} actions={actions} />
                </div>
                <Sample font={f} />
                {(f.names ?? [f.family]).map((name) => (
                  <div key={name} className="mt-2 flex flex-wrap items-center gap-2">
                    <code className="min-w-0 break-all rounded-lg bg-sunken px-3 py-2 text-xs">{fontRule(name)}</code>
                    <CopyButton text={fontRule(name)} label={t("fonts.copy")} copiedLabel={t("fonts.copied")} />
                  </div>
                ))}
              </li>
            ))}
            {!shown.length && <li className="p-4 text-sm text-muted">{t("fonts.noMatch")}</li>}
          </ul>
        </>
      )}
    </div>
  );
}
