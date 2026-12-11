// POST /api/items-state — update read/starred state on one item or mark a feed/folder/all as read.

import { getStore } from "../lib/db.ts";

export const method = "POST";
export const path = "/items-state";

export default async function handler(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const store = getStore();

  if (body.action === "markAllRead") {
    const feedId = typeof body.feedId === "number" ? body.feedId : undefined;
    const folder = typeof body.folder === "string" ? body.folder : undefined;
    const updated = store.markAllRead({ feedId, folder });
    return Response.json({ updated, feeds: store.listFeeds(), counts: store.counts() });
  }

  const id = typeof body.id === "number" ? body.id : NaN;
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: "Invalid item id" }, { status: 400 });
  }

  const item = store.setItemState(id, {
    isRead: typeof body.isRead === "boolean" ? body.isRead : undefined,
    isStarred: typeof body.isStarred === "boolean" ? body.isStarred : undefined,
  });
  if (!item) return Response.json({ error: "Item not found" }, { status: 404 });

  return Response.json({ item, feeds: store.listFeeds(), counts: store.counts() });
}
