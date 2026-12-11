// POST /api/feeds — subscribe to a feed URL, add starter feeds, or refresh one/all feeds.

import { getStore } from "../lib/db.ts";
import { refreshAllFeeds, refreshFeed, STARTER_FEEDS, subscribeFeed } from "../lib/fetcher.ts";

export const method = "POST";
export const path = "/feeds";

export default async function handler(req: Request) {
  const store = getStore();
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action : "subscribe";

  if (action === "refresh") {
    const feedId = typeof body.feedId === "number" ? body.feedId : undefined;
    if (feedId !== undefined) {
      const feed = store.getFeed(feedId);
      if (!feed) return Response.json({ error: "Feed not found" }, { status: 404 });
      const result = await refreshFeed(store, feed);
      return Response.json({ results: [result], feeds: store.listFeeds(), counts: store.counts() });
    }
    const results = await refreshAllFeeds(store);
    return Response.json({ results, feeds: store.listFeeds(), counts: store.counts() });
  }

  if (action === "starter") {
    const settled = await Promise.allSettled(
      STARTER_FEEDS.map((s) => subscribeFeed(store, { url: s.url, title: s.title, folder: s.folder })),
    );
    const added = settled.filter((r) => r.status === "fulfilled").length;
    const failed = settled
      .map((r, i) =>
        r.status === "rejected"
          ? { url: STARTER_FEEDS[i]!.url, error: r.reason instanceof Error ? r.reason.message : String(r.reason) }
          : null,
      )
      .filter(Boolean);
    return Response.json({ added, failed, feeds: store.listFeeds(), counts: store.counts() });
  }

  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url) {
    return Response.json({ error: "Feed URL is required" }, { status: 400 });
  }

  try {
    const res = await subscribeFeed(store, {
      url,
      folder: typeof body.folder === "string" ? body.folder.trim() : "",
      title: typeof body.title === "string" ? body.title.trim() : undefined,
    });
    return Response.json({
      ...res,
      feeds: store.listFeeds(),
      counts: store.counts(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return Response.json({ error: msg }, { status: 422 });
  }
}
