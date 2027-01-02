import { useSyncExternalStore } from "react";

const get = () => location.hash.replace(/^#/, "") || "/";
const subscribe = (cb: () => void) => {
  addEventListener("hashchange", cb);
  return () => removeEventListener("hashchange", cb);
};

export const useRoute = () => useSyncExternalStore(subscribe, get);
export const navigate = (path: string) => { location.hash = path; };

/** Asked before the route changes; returning false keeps the person where they are. */
let guard: (() => boolean) | null = null;
let current = get();
export function setLeaveGuard(g: () => boolean) {
  guard = g;
  return () => { if (guard === g) guard = null; };
}
// Registered before any other listener, so a refused change is seen by nobody else.
addEventListener("hashchange", (e) => {
  const next = get();
  if (next !== current && guard && !guard()) {
    e.stopImmediatePropagation();
    history.replaceState(null, "", `#${current}`);
    return;
  }
  current = next;
});

/**
 * The last page the person was on outside the package manager (a project, the dashboard…).
 * The package manager's back button returns there, however many package pages were visited in between.
 */
const inPackages = (route: string) => /^\/(packages|fonts)(\/|\?|$)/.test(route);
let lastOutside = "/";
const remember = () => { const r = get(); if (!inPackages(r)) lastOutside = r; };
remember();
addEventListener("hashchange", remember);

export const leavePackages = () => navigate(lastOutside);
export const lastOutsideRoute = () => lastOutside;
