/**
 * binary: the format is a container that always holds its images.
 * choice: images can be embedded in the text as base64, or kept beside it in a ZIP.
 * linked: the format can only point at image files, so they travel in a ZIP.
 */
export type ImageMode = "binary" | "choice" | "linked";
export interface PandocFormat { id: string; label: string; ext: string; images: ImageMode }

const f = (id: string, label: string, ext: string, images: ImageMode): PandocFormat => ({ id, label, ext, images });

export const PANDOC_FORMATS: PandocFormat[] = [
  f("docx", "Word (.docx)", "docx", "binary"),
  f("odt", "OpenDocument (.odt)", "odt", "binary"),
  f("pptx", "PowerPoint (.pptx)", "pptx", "binary"),
  f("epub", "EPUB (.epub)", "epub", "binary"),
  f("rtf", "Rich Text (.rtf)", "rtf", "binary"),
  f("gfm", "Markdown, GitHub (.md)", "md", "choice"),
  f("markdown", "Markdown, Pandoc (.md)", "md", "choice"),
  f("html", "HTML (.html)", "html", "choice"),
  f("latex", "LaTeX (.tex)", "tex", "linked"),
  f("rst", "reStructuredText (.rst)", "rst", "linked"),
  f("org", "Org mode (.org)", "org", "linked"),
  f("asciidoc", "AsciiDoc (.adoc)", "adoc", "linked"),
  f("mediawiki", "MediaWiki (.wiki)", "wiki", "linked"),
  f("textile", "Textile (.textile)", "textile", "linked"),
  f("docbook", "DocBook (.xml)", "xml", "linked"),
  f("jats", "JATS (.xml)", "xml", "linked"),
  f("man", "Man page (.1)", "1", "linked"),
  f("plain", "Plain text (.txt)", "txt", "linked"),
];
