// Pure-TypeScript feed parser supporting RSS 2.0, RSS 1.0 (RDF), Atom 1.0, and JSON Feed 1.0/1.1,
// plus HTML <link rel="alternate"> feed auto-discovery. Zero external dependencies.

import { decodeEntities, htmlToExcerpt, safeUrl, sanitizeHtml } from "./sanitize.ts";

export interface ParsedItem {
  guid: string;
  title: string;
  link: string;
  author: string;
  summary: string;
  contentHtml: string;
  publishedAt: number; // unix ms
}

export interface ParsedFeed {
  format: "rss" | "atom" | "rdf" | "json";
  title: string;
  siteUrl: string;
  description: string;
  iconUrl: string;
  items: ParsedItem[];
}

export interface DiscoveredFeed {
  url: string;
  title: string;
  type: string;
}

/** Unwrap <![CDATA[...]]> sections and decode XML entities when outside CDATA. */
function unwrapXmlText(raw: string): string {
  if (!raw) return "";
  let out = "";
  const cdataRe = /<!\[CDATA\[([\s\S]*?)\]\]>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = cdataRe.exec(raw)) !== null) {
    out += decodeEntities(raw.slice(last, m.index));
    out += m[1] ?? "";
    last = m.index + m[0].length;
  }
  out += decodeEntities(raw.slice(last));
  return out.trim();
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

/** Return the inner text of the first matching element (supports namespaced tags like content:encoded). */
function firstTag(xml: string, tagNames: string[]): { content: string; attrs: Record<string, string> } | null {
  for (const name of tagNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`<${escaped}\\b([^>]*)>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const m = re.exec(xml);
    if (m) {
      return { attrs: parseAttributes(m[1] ?? ""), content: m[2] ?? "" };
    }
  }
  return null;
}

/** Return all matching blocks for a repeating tag like <item> or <entry>. */
function allBlocks(xml: string, tagName: string): string[] {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "gi");
  const blocks: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    blocks.push(m[1] ?? "");
  }
  return blocks;
}

/** Parse a date string (RFC 822 / RFC 2822 / ISO 8601) into unix ms; falls back to `fallback`. */
export function parseDateMs(raw: string | undefined | null, fallback = Date.now()): number {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const ms = Date.parse(trimmed);
  if (Number.isFinite(ms)) return ms;
  return fallback;
}

/** Extract the best <link> href from an Atom block (preferring rel="alternate" or no rel). */
function atomLink(xml: string, baseUrl?: string): string {
  const re = /<link\b([^>]*?)\/?>/gi;
  let fallback = "";
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const attrs = parseAttributes(m[1] ?? "");
    const href = attrs.href ?? "";
    if (!href) continue;
    const rel = (attrs.rel ?? "alternate").toLowerCase();
    const resolved = safeUrl(href, baseUrl);
    if (!resolved) continue;
    if (rel === "alternate") return resolved;
    if (!fallback && rel !== "self" && rel !== "hub" && rel !== "replies") {
      fallback = resolved;
    }
  }
  return fallback;
}

/** Extract an enclosure (image/audio/video) from an RSS item as clean HTML. */
function rssEnclosureHtml(xml: string, baseUrl?: string): string {
  const m = /<enclosure\b([^>]*?)\/?>/i.exec(xml);
  if (!m) return "";
  const attrs = parseAttributes(m[1] ?? "");
  const url = safeUrl(attrs.url ?? "", baseUrl);
  if (!url) return "";
  const type = (attrs.type ?? "").toLowerCase();
  if (type.startsWith("image/")) {
    return `<figure><img src="${url}" alt=""></figure>`;
  }
  if (type.startsWith("audio/")) {
    return `<p><audio controls src="${url}"></audio></p>`;
  }
  if (type.startsWith("video/")) {
    return `<p><video controls src="${url}"></video></p>`;
  }
  return "";
}

function stableGuid(parts: Array<string | undefined>): string {
  for (const p of parts) {
    if (p && p.trim()) return p.trim();
  }
  const str = parts.join("|");
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `anon:${(hash >>> 0).toString(16)}`;
}

function parseJsonFeed(text: string, feedUrl?: string): ParsedFeed {
  const data = JSON.parse(text) as Record<string, unknown>;
  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : feedUrl || "Untitled feed";
  const siteUrl = typeof data.home_page_url === "string" ? safeUrl(data.home_page_url, feedUrl) : "";
  const description = typeof data.description === "string" ? data.description.trim() : "";
  const iconUrl =
    typeof data.favicon === "string"
      ? safeUrl(data.favicon, siteUrl || feedUrl)
      : typeof data.icon === "string"
        ? safeUrl(data.icon, siteUrl || feedUrl)
        : "";

  const rawItems = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
  const now = Date.now();
  const items: ParsedItem[] = rawItems.map((entry, idx) => {
    const link =
      typeof entry.url === "string"
        ? safeUrl(entry.url, siteUrl || feedUrl)
        : typeof entry.external_url === "string"
          ? safeUrl(entry.external_url, siteUrl || feedUrl)
          : "";
    const itemTitle =
      typeof entry.title === "string" && entry.title.trim()
        ? entry.title.trim()
        : htmlToExcerpt(String(entry.content_text ?? entry.content_html ?? ""), 80) || "(untitled)";

    const authors = Array.isArray(entry.authors)
      ? (entry.authors as Array<Record<string, unknown>>)
          .map((a) => (typeof a?.name === "string" ? a.name.trim() : ""))
          .filter(Boolean)
          .join(", ")
      : typeof (entry.author as Record<string, unknown> | undefined)?.name === "string"
        ? String((entry.author as Record<string, unknown>).name).trim()
        : "";

    const rawHtml =
      typeof entry.content_html === "string" && entry.content_html.trim()
        ? entry.content_html
        : typeof entry.content_text === "string" && entry.content_text.trim()
          ? `<p>${entry.content_text.replace(/\n\n+/g, "</p><p>").replace(/\n/g, "<br>")}</p>`
          : typeof entry.summary === "string"
            ? `<p>${entry.summary}</p>`
            : "";

    const contentHtml = sanitizeHtml(rawHtml, link || siteUrl || feedUrl);
    const summary =
      typeof entry.summary === "string" && entry.summary.trim()
        ? htmlToExcerpt(entry.summary, 220)
        : htmlToExcerpt(contentHtml || String(entry.content_text ?? ""), 220);

    const publishedAt = parseDateMs(
      typeof entry.date_published === "string"
        ? entry.date_published
        : typeof entry.date_modified === "string"
          ? entry.date_modified
          : undefined,
      now - idx * 1000,
    );

    const guid = stableGuid([
      typeof entry.id === "string" || typeof entry.id === "number" ? String(entry.id) : undefined,
      link,
      itemTitle,
    ]);

    return { guid, title: itemTitle, link, author: authors, summary, contentHtml, publishedAt };
  });

  return { format: "json", title, siteUrl, description, iconUrl, items };
}

function parseAtomFeed(xml: string, feedUrl?: string): ParsedFeed {
  const headerXml = xml.replace(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi, "");
  const title = unwrapXmlText(firstTag(headerXml, ["title"])?.content ?? "") || feedUrl || "Untitled feed";
  const siteUrl = atomLink(headerXml, feedUrl);
  const description = unwrapXmlText(firstTag(headerXml, ["subtitle", "tagline"])?.content ?? "");
  const iconRaw = unwrapXmlText(firstTag(headerXml, ["icon", "logo"])?.content ?? "");
  const iconUrl = iconRaw ? safeUrl(iconRaw, siteUrl || feedUrl) : "";

  const entries = allBlocks(xml, "entry");
  const now = Date.now();
  const items: ParsedItem[] = entries.map((entry, idx) => {
    const itemTitle = unwrapXmlText(firstTag(entry, ["title"])?.content ?? "") || "(untitled)";
    const link = atomLink(entry, siteUrl || feedUrl);
    const authorBlock = firstTag(entry, ["author"])?.content ?? "";
    const author =
      unwrapXmlText(firstTag(authorBlock, ["name"])?.content ?? "") ||
      unwrapXmlText(firstTag(entry, ["dc:creator"])?.content ?? "");

    const contentTag = firstTag(entry, ["content"]);
    const summaryTag = firstTag(entry, ["summary", "media:description"]);
    const rawContent = unwrapXmlText(contentTag?.content ?? "") || unwrapXmlText(summaryTag?.content ?? "");
    const contentType = (contentTag?.attrs.type ?? summaryTag?.attrs.type ?? "html").toLowerCase();
    const htmlInput =
      contentType === "text" && !/<[a-z][\s\S]*>/i.test(rawContent)
        ? `<p>${rawContent.replace(/\n\n+/g, "</p><p>").replace(/\n/g, "<br>")}</p>`
        : rawContent;

    const contentHtml = sanitizeHtml(htmlInput, link || siteUrl || feedUrl);
    const summary = htmlToExcerpt(unwrapXmlText(summaryTag?.content ?? "") || contentHtml, 220);

    const dateStr = unwrapXmlText(firstTag(entry, ["published", "updated", "dc:date"])?.content ?? "");
    const publishedAt = parseDateMs(dateStr, now - idx * 1000);
    const guid = stableGuid([
      unwrapXmlText(firstTag(entry, ["id"])?.content ?? ""),
      link,
      `${itemTitle}:${dateStr}`,
    ]);

    return { guid, title: itemTitle, link, author, summary, contentHtml, publishedAt };
  });

  return { format: "atom", title, siteUrl, description, iconUrl, items };
}

function parseRssFeed(xml: string, feedUrl?: string, format: "rss" | "rdf" = "rss"): ParsedFeed {
  const channelXml = firstTag(xml, ["channel"])?.content ?? xml;
  const headerXml = channelXml.replace(/<item\b[^>]*>[\s\S]*?<\/item>/gi, "");

  const title = unwrapXmlText(firstTag(headerXml, ["title"])?.content ?? "") || feedUrl || "Untitled feed";
  const siteUrl = safeUrl(unwrapXmlText(firstTag(headerXml, ["link"])?.content ?? ""), feedUrl);
  const description = unwrapXmlText(firstTag(headerXml, ["description"])?.content ?? "");
  const imageBlock = firstTag(headerXml, ["image"])?.content ?? "";
  const iconRaw = unwrapXmlText(firstTag(imageBlock, ["url"])?.content ?? "");
  const iconUrl = iconRaw ? safeUrl(iconRaw, siteUrl || feedUrl) : "";

  const itemBlocks = allBlocks(xml, "item");
  const now = Date.now();
  const items: ParsedItem[] = itemBlocks.map((item, idx) => {
    const itemTitle = unwrapXmlText(firstTag(item, ["title"])?.content ?? "") || "(untitled)";
    const link = safeUrl(unwrapXmlText(firstTag(item, ["link"])?.content ?? ""), siteUrl || feedUrl);
    const author = unwrapXmlText(firstTag(item, ["dc:creator", "author", "itunes:author"])?.content ?? "");

    const encoded = unwrapXmlText(firstTag(item, ["content:encoded"])?.content ?? "");
    const desc = unwrapXmlText(firstTag(item, ["description", "media:description", "summary"])?.content ?? "");
    const enclosure = rssEnclosureHtml(item, link || siteUrl || feedUrl);

    const rawBody = encoded || desc;
    const combined = enclosure && !rawBody.includes(enclosure) ? `${enclosure}${rawBody}` : rawBody;
    const contentHtml = sanitizeHtml(combined, link || siteUrl || feedUrl);
    const summary = htmlToExcerpt(desc || encoded, 220);

    const dateStr = unwrapXmlText(firstTag(item, ["pubDate", "dc:date", "published", "updated"])?.content ?? "");
    const publishedAt = parseDateMs(dateStr, now - idx * 1000);
    const guid = stableGuid([
      unwrapXmlText(firstTag(item, ["guid", "id"])?.content ?? ""),
      link,
      `${itemTitle}:${dateStr}`,
    ]);

    return { guid, title: itemTitle, link, author, summary, contentHtml, publishedAt };
  });

  return { format, title, siteUrl, description, iconUrl, items };
}

/** Parse any supported feed document (RSS 2.0, RSS 1.0/RDF, Atom 1.0, JSON Feed 1.0/1.1). */
export function parseFeed(raw: string, feedUrl?: string): ParsedFeed {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Empty feed response");
  }

  // JSON Feed
  if (trimmed.startsWith("{")) {
    const parsed = parseJsonFeed(trimmed, feedUrl);
    return parsed;
  }

  // Strip XML declaration and comments from the head for root detection.
  const head = trimmed
    .replace(/^<\?xml[^>]*\?>\s*/i, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

  if (/^<feed\b/i.test(head) || /<feed\b[^>]*xmlns=["']http:\/\/www\.w3\.org\/2005\/Atom["']/i.test(head.slice(0, 600))) {
    return parseAtomFeed(trimmed, feedUrl);
  }
  if (/^<rdf:RDF\b/i.test(head)) {
    return parseRssFeed(trimmed, feedUrl, "rdf");
  }
  if (/^<rss\b/i.test(head) || /<channel\b/i.test(head.slice(0, 600))) {
    return parseRssFeed(trimmed, feedUrl, "rss");
  }

  throw new Error("Unsupported feed format (expected RSS, Atom, RDF, or JSON Feed)");
}

const FEED_MIME_TYPES = new Set([
  "application/rss+xml",
  "application/atom+xml",
  "application/feed+json",
  "application/json",
  "application/rdf+xml",
  "text/xml",
  "application/xml",
]);

/** Discover <link rel="alternate"> feed URLs embedded in an HTML page. */
export function discoverFeedsFromHtml(html: string, pageUrl: string): DiscoveredFeed[] {
  const found: DiscoveredFeed[] = [];
  const seen = new Set<string>();
  const re = /<link\b([^>]*?)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const attrs = parseAttributes(m[1] ?? "");
    const rels = (attrs.rel ?? "").toLowerCase().split(/\s+/);
    if (!rels.includes("alternate")) continue;
    const type = (attrs.type ?? "").toLowerCase().split(";")[0]!.trim();
    if (!FEED_MIME_TYPES.has(type)) continue;
    const url = safeUrl(attrs.href ?? "", pageUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    found.push({ url, title: attrs.title ?? "", type });
  }
  return found;
}
