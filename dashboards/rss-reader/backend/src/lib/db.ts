// SQLite persistence for RSS Reader using Bun's built-in `bun:sqlite`.
// Database lives in `<dashboard>/data/rss.sqlite` (gitignored) unless `RSS_DB_PATH` is set.

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ParsedItem } from "./parser.ts";

export interface FeedRow {
  id: number;
  url: string;
  title: string;
  site_url: string;
  description: string;
  folder: string;
  icon_url: string;
  etag: string;
  last_modified: string;
  last_fetched_at: number;
  last_error: string;
  created_at: number;
  unread_count?: number;
  total_count?: number;
}

export interface ItemSummaryRow {
  id: number;
  feed_id: number;
  feed_title: string;
  feed_site_url: string;
  feed_icon_url: string;
  guid: string;
  title: string;
  link: string;
  author: string;
  summary: string;
  published_at: number;
  is_read: number;
  is_starred: number;
  rank_score: number | null;
  rank_category: string;
  rank_summary: string;
  rank_important: number;
  ranked_at: number | null;
}

export interface ItemDetailRow extends ItemSummaryRow {
  content_html: string;
  fetched_at: number;
}

export interface RankNewsInput {
  score: number;
  category: string;
  summary: string;
  important: boolean;
}

export interface Counts {
  all: number;
  unread: number;
  starred: number;
  important: number;
  unranked: number;
}

export interface UserPreferences {
  interests: string;
  autoSummarize: boolean;
  /** ISO date string "YYYY-MM-DD" (inclusive UTC start of day), or "" for no cutoff. */
  autoSummarizeFrom: string;
  updatedAt: number | null;
}

/** Format a UTC timestamp (ms) as "YYYY-MM-DD". */
export function formatIsoDateUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Parse a "YYYY-MM-DD" date string into an inclusive UTC start-of-day timestamp (ms), or null. */
export function parseAutoSummarizeFromMs(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const ms = Date.parse(`${trimmed}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function defaultDbPath(): string {
  if (process.env.RSS_DB_PATH) return process.env.RSS_DB_PATH;
  return join(import.meta.dir, "..", "..", "..", "data", "rss.sqlite");
}

export class RssStore {
  readonly db: Database;

  constructor(dbPath = defaultDbPath()) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.init();
  }

  private init() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS feeds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        url TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        site_url TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        folder TEXT NOT NULL DEFAULT '',
        icon_url TEXT NOT NULL DEFAULT '',
        etag TEXT NOT NULL DEFAULT '',
        last_modified TEXT NOT NULL DEFAULT '',
        last_fetched_at INTEGER NOT NULL DEFAULT 0,
        last_error TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
        guid TEXT NOT NULL,
        title TEXT NOT NULL,
        link TEXT NOT NULL DEFAULT '',
        author TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        content_html TEXT NOT NULL DEFAULT '',
        published_at INTEGER NOT NULL,
        fetched_at INTEGER NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        is_starred INTEGER NOT NULL DEFAULT 0,
        rank_score REAL,
        rank_category TEXT NOT NULL DEFAULT '',
        rank_summary TEXT NOT NULL DEFAULT '',
        rank_important INTEGER NOT NULL DEFAULT 0,
        ranked_at INTEGER,
        UNIQUE(feed_id, guid)
      );

      CREATE INDEX IF NOT EXISTS idx_items_feed_pub ON items(feed_id, published_at DESC);
      CREATE INDEX IF NOT EXISTS idx_items_read_pub ON items(is_read, published_at DESC);
      CREATE INDEX IF NOT EXISTS idx_items_starred_pub ON items(is_starred, published_at DESC);
    `);

    // Migrate existing databases that predate ranking columns.
    const cols = new Set(
      this.db
        .query<{ name: string }, []>(`PRAGMA table_info(items)`)
        .all()
        .map((c) => c.name),
    );
    if (!cols.has("rank_score")) this.db.exec(`ALTER TABLE items ADD COLUMN rank_score REAL;`);
    if (!cols.has("rank_category")) this.db.exec(`ALTER TABLE items ADD COLUMN rank_category TEXT NOT NULL DEFAULT '';`);
    if (!cols.has("rank_summary")) this.db.exec(`ALTER TABLE items ADD COLUMN rank_summary TEXT NOT NULL DEFAULT '';`);
    if (!cols.has("rank_important")) this.db.exec(`ALTER TABLE items ADD COLUMN rank_important INTEGER NOT NULL DEFAULT 0;`);
    if (!cols.has("ranked_at")) this.db.exec(`ALTER TABLE items ADD COLUMN ranked_at INTEGER;`);

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_items_rank_score ON items(rank_score DESC, published_at DESC);
      CREATE INDEX IF NOT EXISTS idx_items_rank_important ON items(rank_important, published_at DESC);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );
    `);

    // Seed `auto_summarize_from` to the store's creation date on first init (never overwriting a
    // user-saved or explicitly cleared value).
    const existingFrom = this.db
      .query<{ key: string }, []>(`SELECT key FROM settings WHERE key = 'auto_summarize_from'`)
      .get();
    if (!existingFrom) {
      const now = Date.now();
      const firstFeed = this.db
        .query<{ ts: number | null }, []>(`SELECT MIN(created_at) AS ts FROM feeds`)
        .get();
      const createdMs = firstFeed?.ts ?? now;
      this.db
        .query(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)`)
        .run("auto_summarize_from", formatIsoDateUtc(createdMs), now);
    }
  }

  close() {
    this.db.close();
  }

  listFeeds(): FeedRow[] {
    return this.db
      .query<FeedRow, []>(
        `SELECT
          f.*,
          COALESCE(SUM(CASE WHEN i.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
          COUNT(i.id) AS total_count
         FROM feeds f
         LEFT JOIN items i ON i.feed_id = f.id
         GROUP BY f.id
         ORDER BY LOWER(f.folder), LOWER(f.title)`,
      )
      .all();
  }

  getFeed(id: number): FeedRow | null {
    return this.db.query<FeedRow, [number]>(`SELECT * FROM feeds WHERE id = ?`).get(id) ?? null;
  }

  getFeedByUrl(url: string): FeedRow | null {
    return this.db.query<FeedRow, [string]>(`SELECT * FROM feeds WHERE url = ?`).get(url) ?? null;
  }

  createFeed(input: {
    url: string;
    title: string;
    siteUrl?: string;
    description?: string;
    folder?: string;
    iconUrl?: string;
  }): FeedRow {
    const existing = this.getFeedByUrl(input.url);
    if (existing) return existing;

    const now = Date.now();
    const res = this.db
      .query(
        `INSERT INTO feeds (url, title, site_url, description, folder, icon_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.url,
        input.title.trim() || input.url,
        input.siteUrl ?? "",
        input.description ?? "",
        (input.folder ?? "").trim(),
        input.iconUrl ?? "",
        now,
      );
    return this.getFeed(Number(res.lastInsertRowid))!;
  }

  updateFeedMeta(
    id: number,
    patch: Partial<{
      title: string;
      siteUrl: string;
      description: string;
      folder: string;
      iconUrl: string;
      etag: string;
      lastModified: string;
      lastFetchedAt: number;
      lastError: string;
    }>,
  ): FeedRow | null {
    const sets: string[] = [];
    const values: Array<string | number> = [];

    const add = (col: string, val: string | number | undefined) => {
      if (val !== undefined) {
        sets.push(`${col} = ?`);
        values.push(val);
      }
    };

    add("title", patch.title);
    add("site_url", patch.siteUrl);
    add("description", patch.description);
    add("folder", patch.folder);
    add("icon_url", patch.iconUrl);
    add("etag", patch.etag);
    add("last_modified", patch.lastModified);
    add("last_fetched_at", patch.lastFetchedAt);
    add("last_error", patch.lastError);

    if (sets.length > 0) {
      values.push(id);
      this.db.query(`UPDATE feeds SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    }
    return this.getFeed(id);
  }

  deleteFeed(id: number): boolean {
    const res = this.db.query(`DELETE FROM feeds WHERE id = ?`).run(id);
    return res.changes > 0;
  }

  upsertItems(feedId: number, items: ParsedItem[]): { inserted: number; updated: number } {
    const now = Date.now();
    let inserted = 0;
    let updated = 0;

    const findExisting = this.db.query<{ id: number }, [number, string]>(
      `SELECT id FROM items WHERE feed_id = ? AND guid = ?`,
    );
    const insertStmt = this.db.query(
      `INSERT INTO items (feed_id, guid, title, link, author, summary, content_html, published_at, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updateStmt = this.db.query(
      `UPDATE items
       SET title = ?, link = ?, author = ?, summary = ?, content_html = ?, published_at = ?
       WHERE id = ?`,
    );

    const tx = this.db.transaction((batch: ParsedItem[]) => {
      for (const item of batch) {
        const hit = findExisting.get(feedId, item.guid);
        if (!hit) {
          insertStmt.run(
            feedId,
            item.guid,
            item.title,
            item.link,
            item.author,
            item.summary,
            item.contentHtml,
            item.publishedAt,
            now,
          );
          inserted++;
        } else {
          updateStmt.run(item.title, item.link, item.author, item.summary, item.contentHtml, item.publishedAt, hit.id);
          updated++;
        }
      }
    });

    tx(items);
    return { inserted, updated };
  }

  counts(): Counts {
    const row = this.db
      .query<Counts, []>(
        `SELECT
          COUNT(*) AS "all",
          COALESCE(SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), 0) AS unread,
          COALESCE(SUM(CASE WHEN is_starred = 1 THEN 1 ELSE 0 END), 0) AS starred,
          COALESCE(SUM(CASE WHEN rank_important = 1 THEN 1 ELSE 0 END), 0) AS important,
          COALESCE(SUM(CASE WHEN rank_score IS NULL THEN 1 ELSE 0 END), 0) AS unranked
         FROM items`,
      )
      .get();
    return row ?? { all: 0, unread: 0, starred: 0, important: 0, unranked: 0 };
  }

  listItems(opts: {
    feedId?: number;
    folder?: string;
    filter?: "all" | "unread" | "starred" | "important" | "unranked" | "ranked";
    sort?: "newest" | "score";
    category?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }): { items: ItemSummaryRow[]; hasMore: boolean } {
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (opts.feedId !== undefined && Number.isFinite(opts.feedId)) {
      where.push("i.feed_id = ?");
      params.push(opts.feedId);
    } else if (opts.folder !== undefined && opts.folder !== "") {
      where.push("f.folder = ?");
      params.push(opts.folder);
    }

    if (opts.filter === "unread") {
      where.push("i.is_read = 0");
    } else if (opts.filter === "starred") {
      where.push("i.is_starred = 1");
    } else if (opts.filter === "important") {
      where.push("i.rank_important = 1");
    } else if (opts.filter === "unranked") {
      where.push("i.rank_score IS NULL");
    } else if (opts.filter === "ranked") {
      where.push("i.rank_score IS NOT NULL");
    }

    if (opts.category && opts.category.trim()) {
      where.push("LOWER(i.rank_category) = LOWER(?)");
      params.push(opts.category.trim());
    }

    if (opts.q && opts.q.trim()) {
      const pattern = `%${opts.q.trim().toLowerCase()}%`;
      where.push(
        "(LOWER(i.title) LIKE ? OR LOWER(i.summary) LIKE ? OR LOWER(i.author) LIKE ? OR LOWER(f.title) LIKE ? OR LOWER(i.rank_category) LIKE ? OR LOWER(i.rank_summary) LIKE ?)",
      );
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const offset = Math.max(opts.offset ?? 0, 0);
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const orderSql =
      opts.sort === "score"
        ? "ORDER BY (i.rank_score IS NULL) ASC, i.rank_score DESC, i.published_at DESC, i.id DESC"
        : "ORDER BY i.published_at DESC, i.id DESC";

    const rows = this.db
      .query<ItemSummaryRow, Array<string | number>>(
        `SELECT
          i.id, i.feed_id, f.title AS feed_title, f.site_url AS feed_site_url, f.icon_url AS feed_icon_url,
          i.guid, i.title, i.link, i.author, i.summary, i.published_at, i.is_read, i.is_starred,
          i.rank_score, i.rank_category, i.rank_summary, i.rank_important, i.ranked_at
         FROM items i
         JOIN feeds f ON f.id = i.feed_id
         ${whereSql}
         ${orderSql}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit + 1, offset);

    const hasMore = rows.length > limit;
    return { items: hasMore ? rows.slice(0, limit) : rows, hasMore };
  }

  getItem(id: number): ItemDetailRow | null {
    return (
      this.db
        .query<ItemDetailRow, [number]>(
          `SELECT
            i.id, i.feed_id, f.title AS feed_title, f.site_url AS feed_site_url, f.icon_url AS feed_icon_url,
            i.guid, i.title, i.link, i.author, i.summary, i.content_html, i.published_at, i.fetched_at,
            i.is_read, i.is_starred,
            i.rank_score, i.rank_category, i.rank_summary, i.rank_important, i.ranked_at
           FROM items i
           JOIN feeds f ON f.id = i.feed_id
           WHERE i.id = ?`,
        )
        .get(id) ?? null
    );
  }

  rankItem(id: number, input: RankNewsInput): ItemDetailRow | null {
    const now = Date.now();
    const res = this.db
      .query(
        `UPDATE items
         SET rank_score = ?, rank_category = ?, rank_summary = ?, rank_important = ?, ranked_at = ?
         WHERE id = ?`,
      )
      .run(input.score, input.category.trim(), input.summary.trim(), input.important ? 1 : 0, now, id);
    if (res.changes === 0) return null;
    return this.getItem(id);
  }

  setItemState(id: number, state: { isRead?: boolean; isStarred?: boolean }): ItemDetailRow | null {
    const sets: string[] = [];
    const params: number[] = [];
    if (state.isRead !== undefined) {
      sets.push("is_read = ?");
      params.push(state.isRead ? 1 : 0);
    }
    if (state.isStarred !== undefined) {
      sets.push("is_starred = ?");
      params.push(state.isStarred ? 1 : 0);
    }
    if (sets.length > 0) {
      params.push(id);
      this.db.query(`UPDATE items SET ${sets.join(", ")} WHERE id = ?`).run(...params);
    }
    return this.getItem(id);
  }

  markAllRead(scope: { feedId?: number; folder?: string }): number {
    if (scope.feedId !== undefined && Number.isFinite(scope.feedId)) {
      return this.db.query(`UPDATE items SET is_read = 1 WHERE feed_id = ? AND is_read = 0`).run(scope.feedId).changes;
    }
    if (scope.folder !== undefined && scope.folder !== "") {
      return this.db
        .query(
          `UPDATE items SET is_read = 1
           WHERE is_read = 0 AND feed_id IN (SELECT id FROM feeds WHERE folder = ?)`,
        )
        .run(scope.folder).changes;
    }
    return this.db.query(`UPDATE items SET is_read = 1 WHERE is_read = 0`).run().changes;
  }

  listUnrankedItemsSince(sinceMs: number | null, limit = 10): ItemDetailRow[] {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    if (sinceMs !== null && Number.isFinite(sinceMs)) {
      return this.db
        .query<ItemDetailRow, [number, number]>(
          `SELECT
            i.id, i.feed_id, f.title AS feed_title, f.site_url AS feed_site_url, f.icon_url AS feed_icon_url,
            i.guid, i.title, i.link, i.author, i.summary, i.content_html, i.published_at, i.fetched_at,
            i.is_read, i.is_starred,
            i.rank_score, i.rank_category, i.rank_summary, i.rank_important, i.ranked_at
           FROM items i
           JOIN feeds f ON f.id = i.feed_id
           WHERE i.rank_score IS NULL AND i.published_at >= ?
           ORDER BY i.published_at DESC
           LIMIT ?`,
        )
        .all(sinceMs, safeLimit);
    }
    return this.db
      .query<ItemDetailRow, [number]>(
        `SELECT
          i.id, i.feed_id, f.title AS feed_title, f.site_url AS feed_site_url, f.icon_url AS feed_icon_url,
          i.guid, i.title, i.link, i.author, i.summary, i.content_html, i.published_at, i.fetched_at,
          i.is_read, i.is_starred,
          i.rank_score, i.rank_category, i.rank_summary, i.rank_important, i.ranked_at
         FROM items i
         JOIN feeds f ON f.id = i.feed_id
         WHERE i.rank_score IS NULL
         ORDER BY i.published_at DESC
         LIMIT ?`,
      )
      .all(safeLimit);
  }

  getPreferences(): UserPreferences {
    const rows = this.db
      .query<{ key: string; value: string; updated_at: number }, []>(
        `SELECT key, value, updated_at FROM settings
         WHERE key IN ('interests', 'auto_summarize', 'auto_summarize_from')`,
      )
      .all();
    const map = new Map(rows.map((r) => [r.key, r]));
    let updatedAt: number | null = null;
    for (const r of rows) {
      if (updatedAt === null || r.updated_at > updatedAt) updatedAt = r.updated_at;
    }
    const rawFrom = map.get("auto_summarize_from")?.value?.trim() ?? "";
    const autoSummarizeFrom = parseAutoSummarizeFromMs(rawFrom) !== null ? rawFrom : "";
    return {
      interests: map.get("interests")?.value ?? "",
      autoSummarize: map.get("auto_summarize")?.value === "true",
      autoSummarizeFrom,
      updatedAt,
    };
  }

  setPreferences(input: {
    interests?: string;
    autoSummarize?: boolean;
    autoSummarizeFrom?: string;
  }): UserPreferences {
    const current = this.getPreferences();
    const now = Date.now();
    const interests = input.interests !== undefined ? input.interests.trim() : current.interests;
    const autoSummarize =
      input.autoSummarize !== undefined ? Boolean(input.autoSummarize) : current.autoSummarize;
    const rawFrom =
      input.autoSummarizeFrom !== undefined
        ? input.autoSummarizeFrom.trim()
        : current.autoSummarizeFrom;
    const autoSummarizeFrom = parseAutoSummarizeFromMs(rawFrom) !== null ? rawFrom : "";

    const upsert = this.db.query(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    const tx = this.db.transaction(() => {
      upsert.run("interests", interests, now);
      upsert.run("auto_summarize", autoSummarize ? "true" : "false", now);
      upsert.run("auto_summarize_from", autoSummarizeFrom, now);
    });
    tx();
    return { interests, autoSummarize, autoSummarizeFrom, updatedAt: now };
  }
}

let sharedStore: RssStore | null = null;

export function getStore(): RssStore {
  if (!sharedStore) sharedStore = new RssStore();
  return sharedStore;
}
