// GET /api/item/:id — fetch the full sanitized article body for a single item.

import type { RouteContext } from "../index.ts";
import { getStore } from "../lib/db.ts";

export const method = "GET";
export const path = "/item";

export default function handler(_req: Request, ctx: RouteContext) {
  const id = Number(ctx.params[0] ?? ctx.url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: "Invalid item id" }, { status: 400 });
  }
  const store = getStore();
  const item = store.getItem(id);
  if (!item) return Response.json({ error: "Item not found" }, { status: 404 });
  return Response.json({ item });
}
