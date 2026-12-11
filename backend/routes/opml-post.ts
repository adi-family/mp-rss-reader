// POST /api/opml — import an OPML 2.0 XML document, adding feeds and refreshing them.

import { getStore } from "../lib/db.ts";
import { refreshAllFeeds } from "../lib/fetcher.ts";
import { parseOpml } from "../lib/opml.ts";

export const method = "POST";
export const path = "/opml";

export default async function handler(req: Request) {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  let xml = "";

  if (contentType.includes("application/json")) {
    try {
      const body = (await req.json()) as { xml?: string };
      xml = typeof body.xml === "string" ? body.xml : "";
    } catch {
      return Response.json({ error: "Invalid JSON body" }, { status: 400 });
    }
  } else {
    xml = await req.text();
  }

  if (!xml.trim()) {
    return Response.json({ error: "OPML content is required" }, { status: 400 });
  }

  const parsed = parseOpml(xml);
  if (parsed.length === 0) {
    return Response.json({ error: "No feeds found in OPML" }, { status: 422 });
  }

  const store = getStore();
  let added = 0;
  let skipped = 0;
  for (const entry of parsed) {
    const existing = store.getFeedByUrl(entry.url);
    if (existing) {
      skipped++;
      continue;
    }
    store.createFeed({
      url: entry.url,
      title: entry.title,
      siteUrl: entry.siteUrl,
      folder: entry.folder,
    });
    added++;
  }

  // Trigger a refresh of newly added feeds (non-fatal if some fail).
  if (added > 0) {
    await refreshAllFeeds(store, 5);
  }

  return Response.json({
    imported: added,
    skipped,
    total: parsed.length,
    feeds: store.listFeeds(),
    counts: store.counts(),
  });
}
