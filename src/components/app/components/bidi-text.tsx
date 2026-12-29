import type { CSSProperties, ReactNode } from "react";

/**
 * Mixed Urdu/English text renderer.
 *
 * A block containing Urdu/Arabic script is laid out RTL even when its first
 * visible word is English. Contiguous Latin/number phrases are isolated as
 * LTR runs so technical names ("Withdrawal Method", "Social Media Accounts",
 * URLs, IDs and numbers) retain their natural order inside the RTL paragraph.
 */
const RTL_SCRIPT_RE = /[\u0590-\u08FF\uFB1D-\uFEFF]/u;

const LTR_RUN_RE =
  /(?:https?:\/\/[^\s<>"']+|[([{«“]?[A-Za-z0-9][A-Za-z0-9._/@:+#%&?=~'-]*(?:[ \t]+[A-Za-z0-9][A-Za-z0-9._/@:+#%&?=~'-]*)*[.,!?;:،؛؟۔)\]}»”]?)/gu;

export type BidiDirection = "rtl" | "ltr";

export function getBidiDirection(text: string): BidiDirection {
  return RTL_SCRIPT_RE.test(text) ? "rtl" : "ltr";
}

export function BidiInline({ text }: { text: string }) {
  if (!text || getBidiDirection(text) === "ltr") return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  let index = 0;

  for (const match of text.matchAll(LTR_RUN_RE)) {
    const value = match[0];
    const start = match.index ?? 0;
    if (start > cursor) nodes.push(text.slice(cursor, start));
    nodes.push(
      <bdi key={`ltr-${index++}`} lang="en" dir="ltr" className="bidi-ltr-run">
        {value}
      </bdi>,
    );
    cursor = start + value.length;
  }

  if (cursor === 0) return text;
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return <>{nodes}</>;
}

type BidiTextTag = "p" | "div" | "span" | "h2" | "h3" | "h4" | "li";

export function BidiText({
  as = "p",
  text,
  className = "",
  style,
}: {
  as?: BidiTextTag;
  text: string;
  className?: string;
  style?: CSSProperties;
}) {
  const direction = getBidiDirection(text);
  const classes = [
    "bidi-copy",
    `bidi-copy-${direction}`,
    className,
  ].filter(Boolean).join(" ");

  const content = <BidiInline text={text} />;
  const props = { dir: direction, lang: direction === "rtl" ? "ur" : "en", className: classes, style };

  switch (as) {
    case "p":
      return <p {...props}>{content}</p>;
    case "div":
      return <div {...props}>{content}</div>;
    case "h2":
      return <h2 {...props}>{content}</h2>;
    case "h3":
      return <h3 {...props}>{content}</h3>;
    case "h4":
      return <h4 {...props}>{content}</h4>;
    case "li":
      return <li {...props}>{content}</li>;
    default:
      return <span {...props}>{content}</span>;
  }
}
