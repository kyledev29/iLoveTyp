/** File extension -> pandoc reader. */
const READERS: Record<string, string> = {
  docx: "docx", odt: "odt", rtf: "rtf", pptx: "pptx", xlsx: "xlsx", epub: "epub", fb2: "fb2",
  md: "markdown", markdown: "markdown", qmd: "markdown", rmd: "markdown", html: "html", htm: "html", xhtml: "html",
  tex: "latex", latex: "latex", ltx: "latex", rst: "rst", org: "org", textile: "textile",
  mediawiki: "mediawiki", wiki: "mediawiki", dokuwiki: "dokuwiki", twiki: "twiki", tikiwiki: "tikiwiki",
  creole: "creole", vimwiki: "vimwiki", jira: "jira", muse: "muse", t2t: "t2t", dj: "djot", djot: "djot",
  docbook: "docbook", dbk: "docbook", jats: "jats", opml: "opml", ipynb: "ipynb", csv: "csv", tsv: "tsv",
  man: "man", "1": "man", pod: "pod",
};

export const extOf = (p: string) => /\.([^./]+)$/.exec(p)?.[1].toLowerCase() ?? "";
export const readerFor = (p: string): string | undefined => READERS[extOf(p)];

/** The document a folder without any .typ file is "about", or undefined. */
export function mainDocument<T extends { path: string; size: number }>(files: T[]): T | undefined {
  const score = (f: T) => {
    const name = f.path.slice(f.path.lastIndexOf("/") + 1).toLowerCase();
    const named = /^(main|index)\./.test(name) ? 3 : /^readme\./.test(name) ? 1 : 2;
    const data = /\.(csv|tsv|1)$/.test(name) ? -5 : 0;
    return named + data - f.path.split("/").length * 10;
  };
  return files.filter((f) => readerFor(f.path)).sort((a, b) => score(b) - score(a) || b.size - a.size)[0];
}
