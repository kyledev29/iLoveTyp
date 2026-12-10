/** Small GitHub-flavoured markdown renderer producing React elements (no HTML injection). */
import { Fragment, type ReactNode } from "react";

/* Pre-pass: turn raw HTML often found in READMEs into plain markdown fragments. */
function deHtmlize(md: string): string {
  return md
    .replace(/<img\s[^>]*?alt=["']([^"']*)["'][^>]*?src=["']([^"']+)["'][^>]*>/gi, (_m, alt: string, src: string) => `![${alt}](${src})`)
    .replace(/<img\s[^>]*?src=["']([^"']+)["'][^>]*?alt=["']([^"']*)["'][^>]*>/gi, (_m, src: string, alt: string) => `![${alt}](${src})`)
    .replace(/<img\s[^>]*?src=["']([^"']+)["'][^>]*>/gi, (_m, src: string) => `![](${src})`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<a\s[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) =>
      `[${label.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()}](${href})`)
    .replace(/<\/?(div|p|span|section|center|sub|sup|details|summary|picture|source|table|tr|td|th|h\d)[^>]*>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

type Tok =
  | { k: "text"; v: string }
  | { k: "code"; v: string }
  | { k: "bold"; v: string }
  | { k: "italic"; v: string }
  | { k: "strike"; v: string }
  | { k: "link"; v: string; href: string }
  | { k: "link-img"; alt: string; src: string; href: string }
  | { k: "img"; alt: string; href: string };

const TOKEN_RE =
  /\[!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])|(?<![\w])_([^_\s][^_]*)_(?![\w])|~~([^~]+)~~|<((?:https?|mailto):[^>]+)>/g;

function tokenize(line: string): Tok[] {
  const toks: Tok[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN_RE)) {
    const i = m.index ?? 0;
    if (i > last) toks.push({ k: "text", v: line.slice(last, i) });
    last = i + m[0].length;
    if (m[1] !== undefined && m[2] !== undefined) toks.push({ k: "link-img", alt: m[1], src: m[2], href: m[3] });
    else if (m[6] !== undefined) {
      if (m[4]) toks.push({ k: "img", alt: m[5] ?? "", href: m[6] });
      else toks.push({ k: "link", v: m[5], href: m[6] });
    }
    else if (m[7] !== undefined) toks.push({ k: "code", v: m[7] });
    else if (m[8] !== undefined) toks.push({ k: "bold", v: m[8] });
    else if (m[9] !== undefined) toks.push({ k: "bold", v: m[9] });
    else if (m[10] !== undefined) toks.push({ k: "italic", v: m[10] });
    else if (m[11] !== undefined) toks.push({ k: "italic", v: m[11] });
    else if (m[12] !== undefined) toks.push({ k: "strike", v: m[12] });
    else if (m[13] !== undefined) toks.push({ k: "link", v: m[13], href: m[13] });
  }
  if (last < line.length) toks.push({ k: "text", v: line.slice(last) });
  return toks;
}

function renderInline(line: string, key: string, baseUrl?: string): ReactNode[] {
  const resolve = (href: string) => {
    if (!baseUrl || /^(https?|data|mailto):/.test(href)) return href;
    try { return new URL(href, baseUrl).href; } catch { return href; }
  };
  return tokenize(line).map((t, i) => {
    const k = `${key}-${i}`;
    switch (t.k) {
      case "text": return <Fragment key={k}>{t.v}</Fragment>;
      case "code": return <code key={k} className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[0.85em]">{t.v}</code>;
      case "bold": return <strong key={k} className="font-semibold">{renderInline(t.v, k, baseUrl)}</strong>;
      case "italic": return <em key={k}>{renderInline(t.v, k, baseUrl)}</em>;
      case "strike": return <s key={k}>{renderInline(t.v, k, baseUrl)}</s>;
      case "link": return (
        <a key={k} href={resolve(t.href)} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2 hover:brightness-110">
          {renderInline(t.v, k, baseUrl)}
        </a>
      );
      case "link-img": return (
        <a key={k} href={resolve(t.href)} target="_blank" rel="noreferrer">
          <img src={resolve(t.src)} alt={t.alt} loading="lazy" referrerPolicy="no-referrer" className="my-1 inline-block max-h-56 max-w-full align-middle" />
        </a>
      );
      case "img":
        return (
          <img
            key={k}
            src={resolve(t.href)}
            alt={t.alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="inline-block max-h-24 max-w-full align-middle"
          />
        );
    }
  });
}

const BULLET_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/** Renders one markdown document. Unsupported constructs degrade to plain text. */
export function Markdown({ source, baseUrl }: { source: string; baseUrl?: string }) {
  const lines = deHtmlize(source).split(/\r?\n/);
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;

  const flushList = (indent: number, kind: "ul" | "ol"): ReactNode => {
    const items: { content: ReactNode[]; children?: ReactNode }[] = [];
    while (i < lines.length) {
      const m = BULLET_RE.exec(lines[i]);
      if (!m) break;
      const cur = m[1].length;
      if (cur < indent) break;
      if (cur > indent) {
        items[items.length - 1].children = flushList(cur, /^\d/.test(m[2]) ? "ol" : "ul");
        continue;
      }
      i++;
      // continuation lines belong to the same item
      let text = m[3];
      while (i < lines.length && lines[i].trim() && !BULLET_RE.test(lines[i]) && !/^(#|```|\||>)/.test(lines[i].trim())) {
        text += ` ${lines[i].trim()}`;
        i++;
      }
      items.push({ content: renderInline(text, `li-${key}`, baseUrl) });
    }
    return kind === "ol"
      ? <ol className="ml-6 list-decimal space-y-1">{items.map((it, n) => <li key={n}>{it.content}{it.children}</li>)}</ol>
      : <ul className="ml-6 list-disc space-y-1">{items.map((it, n) => <li key={n}>{it.content}{it.children}</li>)}</ul>;
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) { i++; continue; }

    // fenced code
    const fence = /^```(\w*)/.exec(trimmed);
    if (fence) {
      const lang = fence[1];
      i++;
      const buf: string[] = [];
      while (i < lines.length && !/^```/.test(lines[i].trim())) buf.push(lines[i++]);
      i++;
      out.push(
        <div key={`b${key++}`} className="my-3 overflow-hidden rounded-md border border-line bg-sunken">
          {lang && <div className="border-b border-line px-3 py-1 font-mono text-xs text-muted">{lang}</div>}
          <pre className="overflow-x-auto px-3 py-2 font-mono text-[13px] leading-relaxed"><code>{buf.join("\n")}</code></pre>
        </div>,
      );
      continue;
    }

    // heading
    const h = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (h) {
      const level = h[1].length;
      const cls = ["mt-6 text-2xl font-semibold", "mt-5 text-xl font-semibold", "mt-4 text-lg font-semibold", "mt-4 text-base font-semibold", "mt-3 text-sm font-semibold", "mt-3 text-sm font-semibold"][level - 1];
      out.push(<p key={`b${key++}`} className={`${cls} mb-2 first:mt-0`}>{renderInline(h[2], `h${key}`, baseUrl)}</p>);
      i++;
      continue;
    }

    // table
    if (/^\|.*\|/.test(trimmed) && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
      const splitRow = (row: string) => row.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = splitRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|/.test(lines[i])) rows.push(splitRow(lines[i++].trim()));
      out.push(
        <div key={`b${key++}`} className="my-3 overflow-x-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line bg-sunken">{head.map((c, n) => <th key={n} className="px-3 py-1.5 text-left font-semibold">{renderInline(c, `th${n}`, baseUrl)}</th>)}</tr></thead>
            <tbody>{rows.map((r, rn) => <tr key={rn} className="border-b border-line last:border-0">{r.map((c, cn) => <td key={cn} className="px-3 py-1.5 align-top">{renderInline(c, `td${rn}-${cn}`, baseUrl)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }

    // blockquote
    if (trimmed.startsWith(">")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) buf.push(lines[i++].trim().replace(/^>\s?/, ""));
      out.push(
        <blockquote key={`b${key++}`} className="my-3 border-l-4 border-line pl-3 text-muted [&_p]:my-1">
          <Markdown source={buf.join("\n")} baseUrl={baseUrl} />
        </blockquote>,
      );
      continue;
    }

    // horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push(<hr key={`b${key++}`} className="my-4 border-line" />);
      i++;
      continue;
    }

    // list
    const li = BULLET_RE.exec(line);
    if (li) {
      const node = flushList(li[1].length, /^\d/.test(li[2]) ? "ol" : "ul");
      out.push(<div key={`b${key++}`} className="my-2">{node}</div>);
      continue;
    }

    // paragraph: gather until blank line or block start
    const para: string[] = [];
    while (i < lines.length) {
      const t2 = lines[i].trim();
      if (!t2 || /^(#{1,6}\s|```|\||>|-\s|\*\s|[-*+]\s|\d+[.)]\s)/.test(t2)) break;
      para.push(lines[i].trim());
      i++;
    }
    if (para.length) out.push(<p key={`b${key++}`} className="my-2 leading-relaxed">{renderInline(para.join(" "), `p${key}`, baseUrl)}</p>);
  }

  return <div className="text-[15px]">{out}</div>;
}
