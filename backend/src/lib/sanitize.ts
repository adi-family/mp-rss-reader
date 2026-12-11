// HTML sanitizer and text utilities for RSS/Atom/JSON Feed content.
// Dependency-free: strips executable/dangerous tags, inline event handlers, and unsafe URL schemes,
// resolves relative links/images against the article URL, and extracts clean plain-text excerpts.

const BLOCKED_TAGS_WITH_CONTENT = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "applet",
  "noscript",
  "template",
  "svg",
  "math",
  "form",
  "textarea",
  "select",
  "button",
  "input",
];

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201C",
  rdquo: "\u201D",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
};

/** Decode common HTML/XML named and numeric entities. */
export function decodeEntities(input: string): string {
  if (!input) return "";
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (full, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    const mapped = NAMED_ENTITIES[body.toLowerCase()];
    return mapped ?? full;
  });
}

/** Escape plain text for safe HTML interpolation. */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Resolve a possibly-relative URL against an optional base URL; returns empty string if unsafe. */
export function safeUrl(raw: string, baseUrl?: string, allowDataImage = false): string {
  const trimmed = decodeEntities(raw).trim();
  if (!trimmed) return "";

  // Strip control characters and whitespace that browsers ignore inside scheme names.
  const schemeCheck = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (
    schemeCheck.startsWith("javascript:") ||
    schemeCheck.startsWith("vbscript:") ||
    schemeCheck.startsWith("file:")
  ) {
    return "";
  }
  if (schemeCheck.startsWith("data:")) {
    if (allowDataImage && /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(schemeCheck)) {
      return trimmed;
    }
    return "";
  }

  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol === "http:" || resolved.protocol === "https:" || resolved.protocol === "mailto:") {
      return resolved.href;
    }
    return "";
  } catch {
    return "";
  }
}

/** Convert HTML into a compact plain-text summary (maxLen characters). */
export function htmlToExcerpt(html: string, maxLen = 220): string {
  if (!html) return "";
  let text = html;
  for (const tag of BLOCKED_TAGS_WITH_CONTENT) {
    text = text.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi"), " ");
  }
  text = text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?(p|div|li|h[1-6]|blockquote|tr|td|th|hr|section|article)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "");
  text = decodeEntities(text).replace(/\s+/g, " ").trim();
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen).replace(/\s+\S*$/, "");
  return `${cut || text.slice(0, maxLen)}…`;
}

const ALLOWED_TAGS = new Set([
  "a",
  "abbr",
  "article",
  "aside",
  "audio",
  "b",
  "blockquote",
  "br",
  "caption",
  "cite",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "details",
  "dfn",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "picture",
  "pre",
  "q",
  "s",
  "samp",
  "section",
  "small",
  "source",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "u",
  "ul",
  "video",
]);

const VOID_TAGS = new Set(["br", "col", "hr", "img", "source"]);

/** Sanitize untrusted article HTML for safe rendering in the reading pane. */
export function sanitizeHtml(html: string, baseUrl?: string): string {
  if (!html) return "";
  let out = html;

  // 1. Remove HTML comments.
  out = out.replace(/<!--[\s\S]*?-->/g, "");

  // 2. Remove dangerous tags together with their contents.
  for (const tag of BLOCKED_TAGS_WITH_CONTENT) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi"), "");
    out = out.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi"), "");
  }

  // 3. Rewrite remaining tags against an allowlist of tags and safe attributes.
  out = out.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>/g, (_match, slash: string, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (slash) {
      return VOID_TAGS.has(tag) ? "" : `</${tag}>`;
    }

    const attrs: string[] = [];
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(rawAttrs)) !== null) {
      const name = m[1]!.toLowerCase();
      const val = m[2] ?? m[3] ?? m[4] ?? "";

      // Never allow inline event handlers or inline styles.
      if (name.startsWith("on") || name === "style" || name === "srcdoc" || name === "srcset") {
        continue;
      }

      if (tag === "a" && name === "href") {
        const href = safeUrl(val, baseUrl);
        if (href) attrs.push(`href="${escapeHtml(href)}"`);
      } else if ((tag === "img" || tag === "source" || tag === "audio" || tag === "video") && name === "src") {
        const src = safeUrl(val, baseUrl, tag === "img");
        if (src) attrs.push(`src="${escapeHtml(src)}"`);
      } else if (tag === "img" && (name === "alt" || name === "title")) {
        attrs.push(`${name}="${escapeHtml(decodeEntities(val))}"`);
      } else if (tag === "a" && name === "title") {
        attrs.push(`title="${escapeHtml(decodeEntities(val))}"`);
      } else if ((tag === "audio" || tag === "video") && name === "controls") {
        attrs.push("controls");
      } else if (tag === "source" && name === "type") {
        if (/^[a-z0-9.+/-]+$/i.test(val)) attrs.push(`type="${escapeHtml(val)}"`);
      } else if ((tag === "td" || tag === "th") && (name === "colspan" || name === "rowspan")) {
        const n = Number.parseInt(val, 10);
        if (Number.isFinite(n) && n > 0 && n <= 20) attrs.push(`${name}="${n}"`);
      } else if (tag === "time" && name === "datetime") {
        attrs.push(`datetime="${escapeHtml(decodeEntities(val))}"`);
      } else if (tag === "details" && name === "open") {
        attrs.push("open");
      }
    }

    if (tag === "a") {
      attrs.push(`target="_blank"`, `rel="noopener noreferrer"`);
    } else if (tag === "img") {
      attrs.push(`loading="lazy"`);
    } else if (tag === "audio" || tag === "video") {
      if (!attrs.includes("controls")) attrs.push("controls");
    }

    const attrStr = attrs.length ? " " + attrs.join(" ") : "";
    return `<${tag}${attrStr}>`;
  });

  return out.trim();
}
