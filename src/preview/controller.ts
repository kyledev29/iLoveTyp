import { createTypstRenderer, type RenderSession, type TypstRenderer } from "@myriaddreamin/typst.ts/renderer";
import { patchRoot } from "@myriaddreamin/typst.ts/render/svg/patch";

let rendererPromise: Promise<TypstRenderer> | null = null;
export function getRenderer(): Promise<TypstRenderer> {
  rendererPromise ??= (async () => {
    const r = createTypstRenderer();
    await r.init({ getModule: () => new URL(`${import.meta.env.BASE_URL}wasm/renderer.wasm`, location.href) });
    return r;
  })().catch((e) => { rendererPromise = null; throw e; });
  return rendererPromise;
}

/**
 * Owns one render session. The first document is rendered as SVG; every later compile
 * arrives as a delta that is merged into the session, and only the changed SVG groups
 * are patched into the existing DOM (typst.ts SVG diff).
 */
export class PreviewController {
  private session?: RenderSession;
  private release?: () => void;
  private busy: Promise<unknown> = Promise.resolve();

  constructor(private container: HTMLElement, zoom: number) {
    this.setZoom(zoom);
  }

  /** 100% = fit the pane width; the SVG scales with its viewBox, so no re-render is needed. */
  setZoom(zoom: number) {
    this.container.style.width = `${zoom * 100}%`;
    this.container.style.maxWidth = "none";
  }

  private fit() {
    const svg = this.container.firstElementChild as SVGElement | null;
    if (!svg) return;
    svg.removeAttribute("height");
    svg.style.width = "100%";
    svg.style.height = "auto";
    svg.style.display = "block";
  }

  get mounted() { return !!this.session; }

  /** Returns false when a delta cannot be applied because nothing is mounted yet. */
  apply(mode: "new" | "diff", delta: Uint8Array): Promise<boolean> {
    const job = this.busy.then(() => this.applyNow(mode, delta));
    this.busy = job.catch(() => undefined);
    return job;
  }

  private async applyNow(mode: "new" | "diff", delta: Uint8Array): Promise<boolean> {
    const renderer = await getRenderer();
    if (mode === "new") {
      this.teardown(); // a full document starts a fresh session so diffs have a clean baseline
      await this.mount(renderer, delta);
      this.fit();
      return true;
    }
    if (!this.session) return false;
    renderer.manipulateData({ renderSession: this.session, action: "merge", data: delta });
    const next = new DOMParser().parseFromString(renderer.renderSvgDiff({ renderSession: this.session }), "image/svg+xml").documentElement;
    const prev = this.container.firstElementChild as SVGElement | null;
    if (prev) patchRoot(prev, next as unknown as SVGElement);
    this.fit();
    return true;
  }

  private mount(renderer: TypstRenderer, first: Uint8Array): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      // The session is freed when this callback returns, so it parks until dispose().
      void renderer.runWithSession({ format: "vector", artifactContent: first }, async (session) => {
        try {
          this.session = session;
          // The first renderSvgDiff returns the whole document and becomes the diff baseline.
          const root = new DOMParser().parseFromString(renderer.renderSvgDiff({ renderSession: session }), "image/svg+xml").documentElement;
          this.container.replaceChildren(document.importNode(root, true));
          resolve();
        } catch (e) {
          this.session = undefined;
          reject(e);
          return;
        }
        await new Promise<void>((r) => (this.release = r));
      });
    });
  }

  viewportChanged() { /* whole document is in the DOM; nothing to do */ }

  private teardown() {
    this.release?.();
    this.release = undefined;
    this.session = undefined;
  }

  dispose() {
    this.teardown();
    this.container.replaceChildren();
  }
}

/** Renders a vector artifact (from the compiler) to a standalone SVG string. */
export async function artifactToSvg(artifact: Uint8Array): Promise<string> {
  const renderer = await getRenderer();
  return renderer.runWithSession({ format: "vector", artifactContent: artifact }, (session) =>
    renderer.renderSvg({ renderSession: session }),
  );
}
