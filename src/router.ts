import { useSyncExternalStore } from "react";

const get = () => location.hash.replace(/^#/, "") || "/";
const subscribe = (cb: () => void) => {
  addEventListener("hashchange", cb);
  return () => removeEventListener("hashchange", cb);
};

export const useRoute = () => useSyncExternalStore(subscribe, get);
export const navigate = (path: string) => { location.hash = path; };
