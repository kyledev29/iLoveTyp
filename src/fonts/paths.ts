/** Where a project keeps its own fonts. Every font file in here is given to the compiler. */
export const PROJECT_FONTS = "compiler/fonts";

/** Formats Typst can read (WOFF is not one of them). */
export const isFontFile = (name: string) => /\.(ttf|otf|ttc|otc)$/i.test(name);

/** Accepts project paths with or without the leading slash the compiler uses. */
export const isProjectFont = (path: string) => path.replace(/^\//, "").startsWith(`${PROJECT_FONTS}/`) && isFontFile(path);

/** Folder name for a family: "Be Vietnam Pro" → "be-vietnam-pro". */
export const fontSlug = (family: string) => family.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "font";

/** The folder (or, for a loose file, the file itself) that holds one project font. */
export function fontGroup(path: string): string {
  const rest = path.slice(PROJECT_FONTS.length + 1);
  const i = rest.indexOf("/");
  return i < 0 ? path : `${PROJECT_FONTS}/${rest.slice(0, i)}`;
}

export const fontRule = (family: string) => `#set text(font: ${JSON.stringify(family)})`;
