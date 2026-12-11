// GET /api/items — query articles by feedId, folder, filter (all|unread|starred), q, limit, offset.

import type { RouteContext } from "../index.ts";
import { getStore } from "../lib/db.ts";

export const method = "GET";
export const path = "/items";

export default function handler(_req: Request, ctx: RouteContext) {
  const sp = ctx.url.searchParams;
  const feedIdRaw = sp.get("feedId");
  const feedId = feedIdRaw ? Number(feedIdRaw) : undefined;
  const folder = sp.get("folder") ?? undefined;
  const filterRaw = sp.get("filter") ?? "all";
  const filter = filterRaw === "unread" || filterRaw === "starred" ? filterRaw : "all";
  const q = sp.get("q") ?? undefined;
  const limit = sp.get("limit") ? Number(sp.get("limit")) : 50;
  const offset = sp.get("offset") ? Number(sp.get("offset")) : 0;

  const store = getStore();
  const result = store.listItems({
    feedId: feedId && Number.isFinite(feedId) ? feedId : undefined,
    folder,
    filter,
    q,
    limit,
    offset,
  });

  return Response.json({
    ...result,
    counts: store.counts(),
  });
}
