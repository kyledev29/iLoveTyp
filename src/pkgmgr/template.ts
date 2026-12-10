/** Create a project from a package template: lists the template folder through the
 *  GitHub contents API, downloads every file and writes it into a fresh OPFS project.
 *  Falls back to the package tarball when the GitHub API is unreachable (rate limits). */
import { createProject, deleteProject } from "../storage/db";
import { writeFile } from "../project/fs";
import { gunzip, untar } from "../packages/tar";
import { installPackage, RAW_PACKAGE_URL, TARBALL_URL, type RegistryEntry } from "./registry";

/** GitHub contents API for one directory of the typst/packages mirror. */
const CONTENTS_URL = (name: string, version: string, path: string) =>
  `https://api.github.com/repos/typst/packages/contents/packages/preview/${encodeURIComponent(name)}/${encodeURIComponent(version)}/${path.split("/").map(encodeURIComponent).join("/")}?ref=main`;

interface GhItem {
  name: string;
  path: string;
  type: "file" | "dir" | string;
}

const MAX_FILES = 400; // safety valve: templates are small, refuse runaway listings

/** Recursively lists every file under the template directory (repo-relative paths). */
async function listTemplateFiles(name: string, version: string, dir: string): Promise<string[]> {
  const res = await fetch(CONTENTS_URL(name, version, dir), { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error(res.status === 404 ? "template not found" : `GitHub API ${res.status}`);
  const items = (await res.json()) as GhItem[];
  if (!Array.isArray(items)) throw new Error("unexpected GitHub API response");

  const files: string[] = [];
  for (const item of items) {
    if (files.length + (item.type === "dir" ? 1 : 0) > MAX_FILES) throw new Error("template too large");
    if (item.type === "file") files.push(item.path);
    else if (item.type === "dir") files.push(...(await listTemplateFiles(name, version, `${dir}/${item.name}`)));
  }
  return files;
}

export interface TemplateProgress { phase: "listing" | "downloading"; pct: number; done: number; total: number }

/** Strips the template root so files land at the project root: "template/main.typ" → "main.typ". */
function relativeTo(dir: string, path: string): string {
  const prefix = `${dir.replace(/\/+$/, "")}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : path.split("/").pop() ?? path;
}

/** Fallback when the GitHub API is unavailable (rate limit, offline): pull the template
 *  files out of the package tarball that installs already use. Tarball paths are relative
 *  to the package root ("template/main.typ"). */
async function templateFilesFromTarball(entry: RegistryEntry, dir: string): Promise<Map<string, Uint8Array>> {
  const res = await fetch(`${TARBALL_URL}/${encodeURIComponent(entry.name)}-${encodeURIComponent(entry.version)}.tar.gz`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const prefix = `${dir.replace(/\/+$/, "")}/`;
  const files = new Map<string, Uint8Array>();
  for (const f of untar(await gunzip(new Uint8Array(await res.arrayBuffer())))) {
    if (f.path.startsWith(prefix) && files.size < MAX_FILES) files.set(f.path.slice(prefix.length), f.data);
  }
  if (!files.size) throw new Error("template not found in package");
  return files;
}

/**
 * Creates a project from a package template.
 * 1. Ensures the package itself is installed (templates import it) — best effort, offline-friendly.
 * 2. Creates the project record and folder in OPFS.
 * 3. Lists every file in the template directory via the GitHub API and downloads it
 *    (tarball fallback when the API is rate-limited).
 * Returns the id of the created project; caller navigates to `/project/<id>`.
 */
export async function createTemplateProject(
  entry: RegistryEntry,
  projectName: string,
  onProgress?: (p: TemplateProgress) => void,
): Promise<string> {
  const template = entry.template;
  if (!template) throw new Error("package has no template");
  const dir = template.path.replace(/^\/+|\/+$/g, "") || "template";

  onProgress?.({ phase: "listing", pct: 0, done: 0, total: 0 });
  // 1. Install the package so imports compile offline; failure must not block creation.
  try { await installPackage(entry.name, entry.version); } catch { /* retry later on compile */ }

  // 2. Reserve the project (no default files: the template brings its own).
  const project = await createProject(projectName, null, false);

  // 3. Collect all template files (GitHub API first, tarball as fallback), then write them.
  try {
    let files: [string, Uint8Array | null][] = [];
    try {
      const list = await listTemplateFiles(entry.name, entry.version, dir);
      files = list.map((f) => [relativeTo(dir, f), null]);
      onProgress?.({ phase: "downloading", pct: 0, done: 0, total: files.length });
      let done = 0;
      for (const file of files) {
        const res = await fetch(RAW_PACKAGE_URL(entry.name, entry.version, `${dir}/${file[0]}`), { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${file[0]}`);
        file[1] = new Uint8Array(await res.arrayBuffer());
        done += 1;
        onProgress?.({ phase: "downloading", pct: Math.round((done / files.length) * 100), done, total: files.length });
      }
    } catch {
      const fromTar = await templateFilesFromTarball(entry, dir);
      files = [...fromTar.entries()];
    }
    onProgress?.({ phase: "downloading", pct: 0, done: 0, total: files.length });
    let done = 0;
    for (const [rel, data] of files) {
      if (data) await writeFile(project.id, rel, data);
      done += 1;
      onProgress?.({ phase: "downloading", pct: Math.round((done / files.length) * 100), done, total: files.length });
    }
  } catch (e) {
    // Roll back the half-created project so the library stays clean.
    await deleteProject(project.id).catch(() => undefined);
    throw e;
  }

  return project.id;
}
