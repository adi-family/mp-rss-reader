// PATCH /api/feeds/:id — rename a feed or move it to a folder.

import type { RouteContext } from "../index.ts";
import { getStore } from "../lib/db.ts";

export const method = "PATCH";
export const path = "/feeds";

export default async function handler(req: Request, ctx: RouteContext) {
  const id = Number(ctx.params[0]);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: "Invalid feed id" }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const store = getStore();
  const existing = store.getFeed(id);
  if (!existing) return Response.json({ error: "Feed not found" }, { status: 404 });

  const patch: { title?: string; folder?: string } = {};
  if (typeof body.title === "string" && body.title.trim()) {
    patch.title = body.title.trim();
  }
  if (typeof body.folder === "string") {
    patch.folder = body.folder.trim();
  }

  const feed = store.updateFeedMeta(id, patch);
  return Response.json({ feed, feeds: store.listFeeds(), counts: store.counts() });
}
