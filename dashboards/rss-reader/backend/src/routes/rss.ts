// Typed Hono routes for the RSS Reader API.
// Exported as a chained Hono instance so `frontend/src/lib/api.ts` gets full RPC type inference.

import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  checkSupportingParts,
  clearInFlightRanking,
  runAutoSummarizeSweep,
  startArticleChat,
  triggerItemRanking,
} from "../lib/adi";
import { getStore } from "../lib/db";
import { refreshAllFeeds, refreshFeed, STARTER_FEEDS, subscribeFeed } from "../lib/fetcher";
import { buildOpml, parseOpml } from "../lib/opml";

const subscribeSchema = z.object({
  url: z.string().min(1),
  folder: z.string().optional(),
  title: z.string().optional(),
});

const refreshSchema = z.object({
  feedId: z.number().int().positive().optional(),
});

const updateFeedSchema = z.object({
  title: z.string().min(1).optional(),
  folder: z.string().optional(),
});

const itemStateSchema = z.object({
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
});

const rankNewsSchema = z.object({
  score: z.number().min(1).max(10),
  category: z.string().trim().min(1).max(64),
  summary: z.string().trim().min(1).max(1000),
  important: z.boolean(),
});

const markAllReadSchema = z.object({
  feedId: z.number().int().positive().optional(),
  folder: z.string().optional(),
});

const opmlImportSchema = z.object({
  xml: z.string().min(1),
});

const preferencesSchema = z.object({
  interests: z.string().max(4000).optional(),
  autoSummarize: z.boolean().optional(),
  autoSummarizeFrom: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Date must be YYYY-MM-DD")
    .optional(),
});

export const rssRoutes = new Hono()
  .get("/health", (c) => {
    const store = getStore();
    return c.json({ ok: true, feeds: store.listFeeds().length });
  })
  .get("/supporting-parts", async (c) => {
    const status = await checkSupportingParts();
    return c.json(status);
  })
  .get("/settings", (c) => {
    const store = getStore();
    return c.json(store.getPreferences());
  })
  .put("/settings", zValidator("json", preferencesSchema), (c) => {
    const body = c.req.valid("json");
    const store = getStore();
    const saved = store.setPreferences(body);
    if (saved.autoSummarize) {
      void runAutoSummarizeSweep(store).catch(() => {});
    }
    return c.json(saved);
  })
  .get("/feeds", (c) => {
    const store = getStore();
    return c.json({ feeds: store.listFeeds(), counts: store.counts() });
  })
  .post("/feeds", zValidator("json", subscribeSchema), async (c) => {
    const store = getStore();
    const body = c.req.valid("json");
    try {
      const res = await subscribeFeed(store, {
        url: body.url,
        folder: body.folder ?? "",
        title: body.title,
      });
      if (res.inserted > 0) {
        void runAutoSummarizeSweep(store).catch(() => {});
      }
      return c.json({
        ...res,
        feeds: store.listFeeds(),
        counts: store.counts(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return c.json({ error: msg }, 422);
    }
  })
  .post("/feeds/starter", async (c) => {
    const store = getStore();
    const settled = await Promise.allSettled(
      STARTER_FEEDS.map((s) => subscribeFeed(store, { url: s.url, title: s.title, folder: s.folder })),
    );
    const added = settled.filter((r) => r.status === "fulfilled").length;
    if (added > 0) {
      void runAutoSummarizeSweep(store).catch(() => {});
    }
    return c.json({ added, feeds: store.listFeeds(), counts: store.counts() });
  })
  .post("/feeds/refresh", zValidator("json", refreshSchema), async (c) => {
    const store = getStore();
    const { feedId } = c.req.valid("json");
    if (feedId !== undefined) {
      const feed = store.getFeed(feedId);
      if (!feed) return c.json({ error: "Feed not found" }, 404);
      const result = await refreshFeed(store, feed);
      if (result.inserted > 0) {
        void runAutoSummarizeSweep(store).catch(() => {});
      }
      return c.json({ results: [result], feeds: store.listFeeds(), counts: store.counts() });
    }
    const results = await refreshAllFeeds(store);
    if (results.some((r) => r.inserted > 0)) {
      void runAutoSummarizeSweep(store).catch(() => {});
    }
    return c.json({ results, feeds: store.listFeeds(), counts: store.counts() });
  })
  .patch("/feeds/:id", zValidator("json", updateFeedSchema), (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Invalid feed id" }, 400);
    const store = getStore();
    if (!store.getFeed(id)) return c.json({ error: "Feed not found" }, 404);
    const body = c.req.valid("json");
    const feed = store.updateFeedMeta(id, {
      title: body.title?.trim(),
      folder: body.folder !== undefined ? body.folder.trim() : undefined,
    });
    return c.json({ feed, feeds: store.listFeeds(), counts: store.counts() });
  })
  .delete("/feeds/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Invalid feed id" }, 400);
    const store = getStore();
    if (!store.deleteFeed(id)) return c.json({ error: "Feed not found" }, 404);
    return c.json({ ok: true, feeds: store.listFeeds(), counts: store.counts() });
  })
  .get("/items", (c) => {
    const feedIdRaw = c.req.query("feedId");
    const feedId = feedIdRaw ? Number(feedIdRaw) : undefined;
    const folder = c.req.query("folder") || undefined;
    const filterRaw = c.req.query("filter") ?? "all";
    const filter =
      filterRaw === "unread" ||
      filterRaw === "starred" ||
      filterRaw === "important" ||
      filterRaw === "unranked" ||
      filterRaw === "ranked"
        ? filterRaw
        : "all";
    const sortRaw = c.req.query("sort") ?? "newest";
    const sort = sortRaw === "score" ? "score" : "newest";
    const category = c.req.query("category") || undefined;
    const q = c.req.query("q") || undefined;
    const limit = c.req.query("limit") ? Number(c.req.query("limit")) : 50;
    const offset = c.req.query("offset") ? Number(c.req.query("offset")) : 0;

    const store = getStore();
    const res = store.listItems({
      feedId: feedId && Number.isFinite(feedId) ? feedId : undefined,
      folder,
      filter,
      sort,
      category,
      q,
      limit,
      offset,
    });
    return c.json({ ...res, counts: store.counts() });
  })
  .get("/items/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Invalid item id" }, 400);
    const store = getStore();
    const item = store.getItem(id);
    if (!item) return c.json({ error: "Item not found" }, 404);
    return c.json({ item });
  })
  .post("/items/:id/rank", zValidator("json", rankNewsSchema), (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Invalid item id" }, 400);
    const body = c.req.valid("json");
    const store = getStore();
    const item = store.rankItem(id, body);
    if (!item) return c.json({ error: "Item not found" }, 404);
    clearInFlightRanking(id);
    return c.json({ item, counts: store.counts() });
  })
  .post("/items/:id/rank/trigger", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Invalid item id" }, 400);
    const store = getStore();
    const item = store.getItem(id);
    if (!item) return c.json({ error: "Item not found" }, 404);
    const prefs = store.getPreferences();
    const result = await triggerItemRanking(item, { interests: prefs.interests });
    return c.json(result);
  })
  .post("/items/:id/chat", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Invalid item id" }, 400);
    const store = getStore();
    const item = store.getItem(id);
    if (!item) return c.json({ error: "Item not found" }, 404);
    const result = await startArticleChat(item);
    if (!result.started) {
      return c.json(result, result.reason === "not_ready" ? 409 : 502);
    }
    return c.json(result);
  })
  .post("/items/:id/state", zValidator("json", itemStateSchema), (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Invalid item id" }, 400);
    const body = c.req.valid("json");
    const store = getStore();
    const item = store.setItemState(id, { isRead: body.isRead, isStarred: body.isStarred });
    if (!item) return c.json({ error: "Item not found" }, 404);
    return c.json({ item, feeds: store.listFeeds(), counts: store.counts() });
  })
  .post("/items/mark-all-read", zValidator("json", markAllReadSchema), (c) => {
    const body = c.req.valid("json");
    const store = getStore();
    const updated = store.markAllRead({ feedId: body.feedId, folder: body.folder });
    return c.json({ updated, feeds: store.listFeeds(), counts: store.counts() });
  })
  .get("/opml", () => {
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
  })
  .post("/opml", zValidator("json", opmlImportSchema), async (c) => {
    const { xml } = c.req.valid("json");
    const parsed = parseOpml(xml);
    if (parsed.length === 0) return c.json({ error: "No feeds found in OPML" }, 422);

    const store = getStore();
    let imported = 0;
    let skipped = 0;
    for (const entry of parsed) {
      if (store.getFeedByUrl(entry.url)) {
        skipped++;
        continue;
      }
      store.createFeed({
        url: entry.url,
        title: entry.title,
        siteUrl: entry.siteUrl,
        folder: entry.folder,
      });
      imported++;
    }
    if (imported > 0) {
      await refreshAllFeeds(store, 5);
      void runAutoSummarizeSweep(store).catch(() => {});
    }
    return c.json({ imported, skipped, total: parsed.length, feeds: store.listFeeds(), counts: store.counts() });
  });
