// DELETE /api/feeds/:id — unsubscribe from a feed and remove its cached items.

import type { RouteContext } from "../index.ts";
import { getStore } from "../lib/db.ts";

export const method = "DELETE";
export const path = "/feeds";

export default function handler(_req: Request, ctx: RouteContext) {
  const id = Number(ctx.params[0]);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: "Invalid feed id" }, { status: 400 });
  }
  const store = getStore();
  const removed = store.deleteFeed(id);
  if (!removed) return Response.json({ error: "Feed not found" }, { status: 404 });
  return Response.json({ ok: true, feeds: store.listFeeds(), counts: store.counts() });
}
