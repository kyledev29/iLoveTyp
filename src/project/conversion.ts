/**
 * Unfinished imports. The state lives on the project record, so it survives a closed tab; each
 * project is guarded by a Web Lock, so a lock that can be taken while the record is still marked
 * means the work was interrupted.
 */
import { useSyncExternalStore } from "react";
import { createProject, deleteProject, getProject, listProjects, setConversion, type Conversion } from "../storage/db";
import { listFiles, listTree, pinStorageKey, readFile, removeEntry, removeProjectFiles, writeFile } from "./fs";
import { createConverter } from "../import/convert";
import { extOf, readerFor } from "../import/formats";

/** progress: 0..1, or null when it cannot be known. */
export interface Job { progress: number | null; failed?: boolean }
interface State { jobs: Record<string, Job>; errors: string[] }

let state: State = { jobs: {}, errors: [] };
const listeners = new Set<() => void>();
const emit = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((f) => f()); };
const report = (id: string, job: Job | null) => {
  const jobs = { ...state.jobs };
  if (job) jobs[id] = job; else delete jobs[id];
  emit({ jobs });
};
export const useConversions = () =>
  useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => state);

const active = new Set<string>();
const pandoc = createConverter();
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;
/** One conversion at a time; pandoc's memory is released when nothing is left. */
function enqueue(job: () => Promise<void>) {
  waiting++;
  const run = queue.then(job).finally(() => { if (!--waiting) pandoc.close(); });
  queue = run.catch(() => undefined);
  return run;
}

async function locked(id: string, job: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return job();
  await navigator.locks.request(`ilovetyp-convert-${id}`, job);
}

/**
 * Creates a project and copies its files (resolves then). With a `source` other than null the
 * conversion carries on in the background.
 */
export function startImport(
  name: string, folderId: string | null, source: string | null,
  copy: (id: string, onProgress: (p: number) => void) => Promise<void>,
): Promise<void> {
  const id = crypto.randomUUID();
  active.add(id);
  return new Promise((resolve, reject) => {
    void locked(id, async () => {
      try {
        report(id, { progress: 0 });
        const conversion: Conversion = { stage: "copying", source: source ?? "", outputs: [], attempts: 0 };
        await createProject(name, folderId, false, { id, conversion });
        await copy(id, (progress) => report(id, { progress }));
        await setConversion(id, source === null ? undefined : { ...conversion, stage: "converting" });
      } catch (e) {
        await deleteProject(id).catch(() => undefined);
        report(id, null);
        reject(e);
        return;
      }
      resolve();
      if (source === null) return report(id, null);
      report(id, { progress: null });
      await enqueue(() => convert(id));
    }).catch(reject).finally(() => active.delete(id));
  });
}

/** Picks up whatever a closed tab, a reload or a lost connection left unfinished. */
export async function resumeConversions() {
  let projects;
  try { projects = await listProjects(); } catch { return; }
  for (const p of projects) {
    if (!p.conversion || active.has(p.id)) continue;
    active.add(p.id);
    report(p.id, { progress: null });
    // Waits here while another tab is still working on it.
    void locked(p.id, async () => {
      const now = await getProject(p.id);
      if (!now?.conversion) return report(p.id, null);
      if (now.conversion.stage === "copying") {
        // The picked files are gone with the old page: a partial copy cannot be completed.
        await deleteProject(p.id);
        emit({ errors: [...state.errors, `${now.name} (interrupted while copying, please import it again)`] });
        return report(p.id, null);
      }
      await enqueue(() => convert(p.id));
    }).catch((e) => console.error("Resume failed:", e)).finally(() => active.delete(p.id));
  }
}

async function removeOutputs(id: string, outputs: string[]) {
  for (const path of outputs) await removeEntry(id, path).catch(() => undefined);
  // Folders that only held converted files, deepest first.
  const parents = new Set<string>();
  for (const path of outputs) for (let d = path; d.includes("/"); ) parents.add((d = d.slice(0, d.lastIndexOf("/"))));
  for (const dir of [...parents].sort((a, b) => b.length - a.length)) {
    const tree = await listTree(id);
    if (![...tree.dirs, ...tree.files.map((f) => f.path)].some((p) => p.startsWith(`${dir}/`))) await removeEntry(id, dir).catch(() => undefined);
  }
}

const quote = (s: string) => JSON.stringify(s); // Typst string literals escape like JSON for file names
const CODE = /^(txt|log|py|js|ts|jsx|tsx|c|h|cpp|java|rs|go|rb|php|sh|sql|css|json|yaml|yml|toml|xml|lua|r|kt|swift|cs)$/;

/** Nothing pandoc can read: a starter document that shows images and text files. */
function starter(files: { path: string; size: number }[]): string {
  return files.slice(0, 100).map(({ path, size }) => {
    const e = extOf(path), p = quote(path);
    if (/^(png|jpe?g|gif|svg|webp|pdf)$/.test(e)) return `#image(${p}, width: 100%)`;
    if (CODE.test(e) && size < 200_000) return `#raw(read(${p}), block: true, lang: ${quote(e)})`;
    return `- #raw(${p})`;
  }).join("\n\n") + "\n";
}

const OFFLINE = /Engine (asset|list) unavailable|Failed to fetch|NetworkError|Load failed/i;
const MAX_ATTEMPTS = 5; // a document that keeps crashing the tab must not retry for ever

async function convert(id: string) {
  const project = await getProject(id);
  const job = project?.conversion;
  if (!project || !job) return report(id, null);
  try {
    report(id, { progress: null });
    await removeOutputs(id, job.outputs);
    const attempts = job.attempts + 1;
    await setConversion(id, { ...job, outputs: [], attempts });

    const originals = await listFiles(id);
    const taken = new Set(originals.map((f) => f.path.toLowerCase()));
    const dir = job.source.slice(0, job.source.lastIndexOf("/") + 1);
    const outputs: [string, Uint8Array | string][] = [];
    let text: string | null = null;

    if (job.source) {
      try {
        if (attempts > MAX_ATTEMPTS) throw new Error("conversion kept being interrupted");
        const inputs: Record<string, Uint8Array> = {};
        for (const f of originals) {
          const local = f.path.slice(dir.length);
          if (!f.path.startsWith(dir) || local.includes("/")) continue;
          // The document and its neighbours, for \input, .bib and the like.
          if (f.path === job.source || /\.(tex|sty|bib|csl|md|rst|org)$/i.test(local)) inputs[local] = await readFile(id, f.path);
        }
        const r = await pandoc.run(readerFor(job.source)!, job.source.slice(dir.length), inputs, (progress) => report(id, { progress }));
        text = r.typst;
        for (const [path, bytes] of Object.entries(r.media)) if (!taken.has((dir + path).toLowerCase())) outputs.push([dir + path, bytes]);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (OFFLINE.test(message)) { // nothing wrong with the file: stay marked and retry later
          await setConversion(id, job);
          emit({ errors: [...state.errors, `${project.name} (converter unavailable, check the connection)`] });
          return report(id, { progress: null, failed: true });
        }
        emit({ errors: [...state.errors, `${project.name} (${message})`] });
      }
    }
    text ??= starter(originals.filter((f) => f.path !== job.source));
    let entry = `${dir}main.typ`;
    for (let n = 2; taken.has(entry.toLowerCase()); n++) entry = `${dir}main-${n}.typ`;
    outputs.push([entry, text]);

    if (!(await getProject(id))) return report(id, null); // deleted meanwhile
    await setConversion(id, { ...job, attempts, outputs: outputs.map(([p]) => p) });
    let done = 0;
    for (const [path, data] of outputs) {
      await writeFile(id, path, data);
      report(id, { progress: ++done / outputs.length });
    }
    if (entry !== "main.typ") localStorage.setItem(pinStorageKey(id), entry);
    await setConversion(id, undefined);
    report(id, null);
  } catch (e) {
    emit({ errors: [...state.errors, `${project.name} (${e instanceof Error ? e.message : String(e)})`] });
    report(id, { progress: null, failed: true });
  } finally {
    if (!(await getProject(id))) { await removeProjectFiles(id); report(id, null); }
  }
}
