// OPML 2.0 import and export.
// Supports both flat feed lists and one-level folder nesting (<outline text="Folder"><outline .../></outline>).

import { decodeEntities } from "./sanitize.ts";

export interface OpmlFeed {
  url: string;
  title: string;
  siteUrl: string;
  folder: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

/** Parse an OPML XML string into a list of feed subscriptions with optional folders. */
export function parseOpml(xml: string): OpmlFeed[] {
  const feeds: OpmlFeed[] = [];
  const seen = new Set<string>();
  const folderStack: string[] = [];

  const tokenRe = /<(\/)?outline\b([^>]*?)(\/)?>/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(xml)) !== null) {
    const isClose = Boolean(m[1]);
    const attrText = m[2] ?? "";
    const isSelfClosing = Boolean(m[3]);

    if (isClose) {
      if (folderStack.length > 0) folderStack.pop();
      continue;
    }

    const attrs = parseAttributes(attrText);
    const xmlUrl = (attrs.xmlurl ?? "").trim();
    const title = (attrs.title ?? attrs.text ?? "").trim();
    const siteUrl = (attrs.htmlurl ?? "").trim();

    if (xmlUrl) {
      const normalized = xmlUrl;
      if (!seen.has(normalized)) {
        seen.add(normalized);
        feeds.push({
          url: normalized,
          title: title || normalized,
          siteUrl,
          folder: folderStack[folderStack.length - 1] ?? "",
        });
      }
      // If a feed outline wasn't self-closing (rare, e.g. <outline xmlUrl="..."></outline>),
      // push a sentinel so its closing tag pops it cleanly.
      if (!isSelfClosing) {
        folderStack.push(folderStack[folderStack.length - 1] ?? "");
      }
    } else if (!isSelfClosing) {
      folderStack.push(title);
    }
  }

  return feeds;
}

/** Render a list of feeds as a valid OPML 2.0 document. */
export function buildOpml(feeds: OpmlFeed[], title = "ADI RSS Reader Subscriptions"): string {
  const ungrouped: OpmlFeed[] = [];
  const byFolder = new Map<string, OpmlFeed[]>();

  for (const feed of feeds) {
    const folder = feed.folder.trim();
    if (!folder) {
      ungrouped.push(feed);
    } else {
      const list = byFolder.get(folder) ?? [];
      list.push(feed);
      byFolder.set(folder, list);
    }
  }

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<opml version="2.0">`,
    `  <head>`,
    `    <title>${escapeXml(title)}</title>`,
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    `  </head>`,
    `  <body>`,
  ];

  const renderFeed = (feed: OpmlFeed, indent: string) => {
    const t = escapeXml(feed.title || feed.url);
    const xmlUrl = escapeXml(feed.url);
    const htmlAttr = feed.siteUrl ? ` htmlUrl="${escapeXml(feed.siteUrl)}"` : "";
    lines.push(`${indent}<outline type="rss" text="${t}" title="${t}" xmlUrl="${xmlUrl}"${htmlAttr} />`);
  };

  for (const feed of ungrouped) {
    renderFeed(feed, "    ");
  }

  for (const [folder, list] of [...byFolder.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const f = escapeXml(folder);
    lines.push(`    <outline text="${f}" title="${f}">`);
    for (const feed of list) {
      renderFeed(feed, "      ");
    }
    lines.push(`    </outline>`);
  }

  lines.push(`  </body>`, `</opml>`, "");
  return lines.join("\n");
}
