// GET /api/feeds — list all subscribed feeds with unread counts and global summary counts.

import { getStore } from "../lib/db.ts";

export const method = "GET";
export const path = "/feeds";

export default function handler() {
  const store = getStore();
  return Response.json({
    feeds: store.listFeeds(),
    counts: store.counts(),
  });
}
