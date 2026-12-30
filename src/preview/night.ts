/**
 * Dark preview pages by inverting LIGHTNESS only: white <-> near black, light yellow <-> dark yellow,
 * hues stay. It recolours what Typst paints (fill, stroke, gradient stops) through a stylesheet, so
 * the SVG that the live diff patches is never touched, and images keep their own colours.
 */

/** Paper and ink stop short of pure black and white, which is easier on the eyes. */
const FLOOR = 0.07, SPAN = 0.83;
const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
const cache = new Map<string, string | null>();

export function darken(color: string): string | null {
  let out = cache.get(color);
  if (out !== undefined) return out;
  if (/^(none|transparent|currentcolor|inherit|context-|url\(|var\()/i.test(color) || !CSS.supports("color", color)) out = null;
  else {
    // Let the browser parse any colour syntax (hex, rgb, oklab, ...).
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    // Bright saturated colours (highlighter yellow) keep some light, or they sink into the paper.
    const target = Math.max(1 - luma, 0.3 * ((Math.max(r, g, b) - Math.min(r, g, b)) / 255));
    const rgb = [r, g, b].map((v) => Math.round(255 * (FLOOR + SPAN * Math.min(1, Math.max(0, v / 255 + target - luma)))));
    out = `rgb(${rgb.join(" ")} / ${+(a / 255).toFixed(3)})`;
  }
  cache.set(color, out);
  return out;
}

/** Applies in "always" mode, or in "auto" mode while the app itself is dark. */
const SCOPE = ":is(.night-always, .dark .night-auto)";

/** CSS that recolours every paint found in `svg`. */
export function nightStyles(svg: SVGSVGElement): string {
  const rules = new Set<string>();
  for (const attr of ["fill", "stroke", "stop-color"]) {
    for (const el of svg.querySelectorAll(`[${attr}]`)) {
      const value = el.getAttribute(attr)!;
      const dark = darken(value);
      if (dark) rules.add(`${SCOPE} .stage [${attr}=${JSON.stringify(value)}]{${attr}:${dark}}`);
    }
  }
  return [...rules].join("\n");
}
