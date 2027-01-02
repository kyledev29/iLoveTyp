/** The two shelves: fonts kept on this device, and fonts of the project. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HardDrive, Trash2, Type, Upload } from "lucide-react";
import { useI18n } from "../../i18n";
import { addFace } from "../../fonts/faces";
import { removeFont, type LibraryFont } from "../../fonts/library";
import { PROJECT_FONTS, fontGroup, fontRule, isFontFile } from "../../fonts/paths";
import type { FontTarget } from "../../fonts/project";
import { formatBytes } from "../../storage/persistence";
import { Dialog } from "../Dialog";
import { CopyButton } from "../store/parts";
import { Badge, Button } from "../ui";
import { AddButton, useFace, useSeen } from "./parts";
import { familiesOf, usePrefs, type FontActions } from "./state";

const SAMPLE = "Aa Bb Cc Dd Ee Ff Gg 0123456789";

/** The file to show a family with: the regular one, and never an italic while there is an upright. */
const upright = <T,>(files: T[], name: (f: T) => string) =>
  files.find((f) => /regular/i.test(name(f)) && !/italic/i.test(name(f))) ?? files.find((f) => !/italic/i.test(name(f))) ?? files[0];

/** Sample text in a font whose bytes are already on this device. */
function Sample({ id, load }: { id: string; load: () => Promise<Uint8Array> }) {
  const { text, size } = usePrefs();
  const [ref, seen] = useSeen<HTMLDivElement>();
  const { face } = useFace(seen ? () => addFace(id, load) : null, id);
  return (
    <div ref={ref} style={{ height: size * 1.45 }} className="mt-2 overflow-hidden">
      {face && <p dir="auto" style={{ fontFamily: `"${face}"`, fontSize: size, lineHeight: 1.45 }} className="whitespace-nowrap">{text || SAMPLE}</p>}
    </div>
  );
}

function Shelf({ title, summary, action, empty, isEmpty, children }: { title: string; summary: string; action: ReactNode; empty: ReactNode; isEmpty: boolean; children: ReactNode }) {
  return (
    <div className="pb-10 pt-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">{title}</h1><p className="mt-0.5 text-sm text-muted">{summary}</p></div>
        {action}
      </div>
      {isEmpty ? <div className="mt-8 rounded-xl border border-dashed border-line px-6 py-14 text-center">{empty}</div>
        : <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-surface">{children}</ul>}
    </div>
  );
}

function ImportButton({ actions, intoProject, disabled }: { actions: FontActions; intoProject: boolean; disabled?: boolean }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button disabled={disabled} onClick={() => input.current?.click()}><Upload size={15} />{t("fonts.importFiles")}</Button>
      <input ref={input} type="file" accept=".ttf,.otf,.ttc,.otc" multiple hidden onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void actions.importFiles(files, intoProject); }} />
    </>
  );
}

export function Downloaded({ library, target, actions, onOpen }: { library: LibraryFont[]; target: FontTarget | null; actions: FontActions; onOpen?: (family: string) => void }) {
  const { t } = useI18n();
  return (
    <Shelf title={t("fonts.nav.downloaded")} summary={t("fonts.librarySummary", { count: library.length, size: formatBytes(library.reduce((n, f) => n + f.size, 0)) })}
      action={<ImportButton actions={actions} intoProject={false} />} isEmpty={!library.length}
      empty={<><HardDrive size={32} strokeWidth={1.4} className="mx-auto text-muted" /><p className="mx-auto mt-3 max-w-md text-sm text-muted">{t("fonts.libraryEmpty")}</p></>}>
      {library.map((f) => {
        const file = upright(f.files.filter((x) => isFontFile(x.name)), (x) => x.name);
        return (
          <li key={f.family} className="p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                {onOpen && !f.local ? <button onClick={() => onOpen(f.family)} className="text-[15px] font-semibold hover:underline">{f.family}</button> : <h3 className="text-[15px] font-semibold">{f.family}</h3>}
                <span className="text-xs text-muted">{t("fonts.fileCount", { count: f.files.filter((x) => isFontFile(x.name)).length })}</span>
                <span className="text-xs text-muted">{formatBytes(f.size)}</span>
                {f.local && <Badge>{t("fonts.local")}</Badge>}
              </div>
              <AddButton family={f.family} target={target} actions={actions} onAdd={() => void actions.addDownloaded(f)} />
              <Button aria-label={`${t("fonts.removeDevice")}: ${f.family}`} title={t("fonts.removeDevice")} onClick={() => void actions.act(f.family, () => removeFont(f.family))}><Trash2 size={15} /></Button>
            </div>
            {file && <Sample id={`library:${f.family}:${file.name}:${file.data.length}`} load={async () => file.data} />}
          </li>
        );
      })}
    </Shelf>
  );
}

export function InProject({ target, actions }: { target: FontTarget | null; actions: FontActions }) {
  const { t } = useI18n();
  const [names, setNames] = useState<Record<string, string[]>>({});
  const [removing, setRemoving] = useState("");
  const groups = useMemo(() => {
    const out = new Map<string, { path: string; size: number }[]>();
    for (const f of target?.files ?? []) { const g = fontGroup(f.path); out.set(g, [...(out.get(g) ?? []), f]); }
    return [...out];
  }, [target?.files]);
  // Ask the compiler what each font is called: that is the name a document has to use.
  const signature = (target?.files ?? []).map((f) => `${f.path}:${f.size}`).join("|");
  useEffect(() => {
    let live = true;
    void (async () => {
      const out: Record<string, string[]> = {};
      for (const [group, files] of groups) {
        const found = new Set<string>();
        for (const f of files) for (const n of await familiesOf(await target!.read(f.path))) found.add(n);
        out[group] = [...found];
        if (live) setNames({ ...out });
      }
    })().catch((e) => { if (live) actions.setStatus({ text: e instanceof Error ? e.message : String(e), error: true }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return (
    <>
      <Shelf title={t("fonts.nav.project")} summary={t("fonts.projectSummary", { dir: PROJECT_FONTS })}
        action={<ImportButton actions={actions} intoProject disabled={!target} />} isEmpty={!target || !groups.length}
        empty={<><Type size={32} strokeWidth={1.4} className="mx-auto text-muted" /><p className="mx-auto mt-3 max-w-md text-sm text-muted">{target ? t("fonts.projectEmpty", { dir: PROJECT_FONTS }) : t("fonts.noProject")}</p></>}>
        {groups.map(([group, files]) => (
          <li key={group} className="p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                <h3 className="text-[15px] font-semibold">{names[group]?.join(", ") || group.slice(PROJECT_FONTS.length + 1)}</h3>
                <span className="break-all text-xs text-muted">{group}</span>
                <span className="text-xs text-muted">{formatBytes(files.reduce((n, f) => n + f.size, 0))}</span>
              </div>
              <Button aria-label={`${t("fonts.remove")}: ${group}`} onClick={() => setRemoving(group)}><Trash2 size={15} />{t("fonts.remove")}</Button>
            </div>
            <Sample id={`project:${upright(files, (f) => f.path).path}:${upright(files, (f) => f.path).size}`} load={() => target!.read(upright(files, (f) => f.path).path)} />
            {names[group]?.length === 0 && <p className="text-sm text-danger">{t("fonts.unreadable")}</p>}
            {names[group]?.map((name) => (
              <div key={name} className="mt-2 flex flex-wrap items-center gap-2">
                <code className="min-w-0 break-all rounded-lg bg-sunken px-3 py-2 text-xs">{fontRule(name)}</code>
                <CopyButton text={fontRule(name)} label={t("fonts.copy")} copiedLabel={t("fonts.copied")} />
                {target!.insert && <Button variant="primary" onClick={() => target!.insert!(name)}>{t("fonts.insert")}</Button>}
              </div>
            ))}
          </li>
        ))}
      </Shelf>
      {removing && (
        <Dialog title={t("fonts.removeTitle")} onClose={() => setRemoving("")} footer={<>
          <Button variant="ghost" onClick={() => setRemoving("")}>{t("common.cancel")}</Button>
          <Button variant="danger" onClick={() => { const g = removing; setRemoving(""); void actions.act(g, () => target!.remove(g)); }}>{t("fonts.remove")}</Button>
        </>}>
          <p className="break-words text-sm text-muted">{t("fonts.removeBody", { path: removing })}</p>
        </Dialog>
      )}
    </>
  );
}
