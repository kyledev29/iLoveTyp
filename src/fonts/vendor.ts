/** Which installed fonts a project's sources ask for: those are copied into the project, so they travel with it. */
export function usedFonts<T extends { family: string; names?: string[] }>(sources: string[], installed: T[]): T[] {
  // Any string naming the family counts: `font: "X"`, a list, or a variable set elsewhere. Typst ignores case here.
  const text = sources.join("\n").toLowerCase();
  return installed.filter((f) => [f.family, ...(f.names ?? [])].some((n) => text.includes(JSON.stringify(n.toLowerCase()))));
}
