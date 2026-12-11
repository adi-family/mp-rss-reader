// GET /api/opml — export all subscriptions as OPML 2.0 XML.

import { getStore } from "../lib/db.ts";
import { buildOpml } from "../lib/opml.ts";

export const method = "GET";
export const path = "/opml";

export default function handler() {
  const store = getStore();
  const xml = buildOpml(
    store.listFeeds().map((f) => ({
      url: f.url,
      title: f.title,
      siteUrl: f.site_url,
      folder: f.folder,
    })),
  );
  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "content-disposition": 'attachment; filename="rss-subscriptions.opml"',
    },
  });
}
