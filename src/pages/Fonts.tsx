/** The font manager as a page of its own (#/fonts), like the package manager. */
import { leavePackages, navigate } from "../router";
import { FontStore } from "../components/fonts/FontStore";
import type { FontView } from "../components/fonts/state";

const viewOf = (route: string): FontView => {
  const font = /^\/fonts\/f\/(.+)$/.exec(route);
  if (font) { try { return { page: "font", family: decodeURIComponent(font[1]) }; } catch { /* a mangled address */ } }
  return { page: route === "/fonts/installed" ? "installed" : "browse" };
};
const hashOf = (v: FontView) => (v.page === "font" ? `/fonts/f/${encodeURIComponent(v.family)}` : v.page === "browse" ? "/fonts" : `/fonts/${v.page}`);

export default function Fonts({ route }: { route: string }) {
  return <FontStore view={viewOf(route)} onView={(v) => navigate(hashOf(v))} onBack={leavePackages} />;
}
