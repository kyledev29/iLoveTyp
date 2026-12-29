import type { FileData } from "../compiler/protocol";

/** What one tab tells the others that have the same project open. */
export type SyncMessage =
  | { type: "hello" } // a tab just opened: send it what is not on disk yet
  | { type: "file"; path: string; data: FileData }
  | { type: "move"; from: string; to: string }
  | { type: "remove"; path: string }
  | { type: "tree" }; // folders changed

export const openSync = (projectId: string) =>
  typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(`ilovetyp-project-${projectId}`) : null;
