// HTTP feed fetcher with auto-discovery, conditional GET (ETag / Last-Modified),
// bounded concurrency refresh, and curated starter feeds.

import type { FeedRow, RssStore } from "./db.ts";
import { discoverFeedsFromHtml, parseFeed, type ParsedFeed } from "./parser.ts";

const USER_AGENT = "ADI-RSS-Reader/1.0 (+https://github.com/adi-family/mp-rss-reader)";
const FETCH_TIMEOUT_MS = 12_000;

export const STARTER_FEEDS: Array<{ url: string; title: string; folder: string }> = [
  { url: "https://hnrss.org/frontpage", title: "Hacker News", folder: "Tech" },
  { url: "https://lobste.rs/rss", title: "Lobsters", folder: "Tech" },
  { url: "https://simonwillison.net/atom/everything/", title: "Simon Willison", folder: "Engineering" },
  { url: "https://blog.rust-lang.org/feed.xml", title: "Rust Blog", folder: "Engineering" },
  { url: "https://jvns.ca/atom.xml", title: "Julia Evans", folder: "Engineering" },
];

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Feed URL is required");
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported");
  }
  return parsed.href;
}

async function fetchText(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; contentType: string; text: string; etag: string; lastModified: string; finalUrl: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": USER_AGENT,
        accept: "application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.8, */*;q=0.5",
        ...headers,
      },
    });
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const etag = res.headers.get("etag") ?? "";
    const lastModified = res.headers.get("last-modified") ?? "";
    const text = res.status === 304 ? "" : await res.text();
    return { status: res.status, contentType, text, etag, lastModified, finalUrl: res.url || url };
  } finally {
    clearTimeout(timer);
  }
}

function faviconFor(siteUrl: string, explicitIcon: string): string {
  if (explicitIcon) return explicitIcon;
  try {
    const u = new URL(siteUrl);
    return `${u.origin}/favicon.ico`;
  } catch {
    return "";
  }
}

/** Fetch a URL as a feed, automatically following HTML <link rel="alternate"> if a web page URL was given. */
export async function fetchAndParseFeed(rawUrl: string): Promise<{
  feedUrl: string;
  parsed: ParsedFeed;
  etag: string;
  lastModified: string;
}> {
  const url = normalizeUrl(rawUrl);
  const first = await fetchText(url);
  if (first.status < 200 || first.status >= 300) {
    throw new Error(`HTTP ${first.status} fetching ${url}`);
  }

  try {
    const parsed = parseFeed(first.text, first.finalUrl);
    return { feedUrl: first.finalUrl, parsed, etag: first.etag, lastModified: first.lastModified };
  } catch (directErr) {
    // Try HTML feed auto-discovery.
    const discovered = discoverFeedsFromHtml(first.text, first.finalUrl);
    if (discovered.length === 0) {
      throw directErr;
    }
    const candidate = discovered[0]!;
    const second = await fetchText(candidate.url);
    if (second.status < 200 || second.status >= 300) {
      throw new Error(`HTTP ${second.status} fetching discovered feed ${candidate.url}`);
    }
    const parsed = parseFeed(second.text, second.finalUrl);
    return { feedUrl: second.finalUrl, parsed, etag: second.etag, lastModified: second.lastModified };
  }
}

/** Subscribe to a feed URL (with auto-discovery), save it, and ingest its initial items. */
export async function subscribeFeed(
  store: RssStore,
  input: { url: string; folder?: string; title?: string },
): Promise<{ feed: FeedRow; inserted: number; alreadySubscribed: boolean }> {
  const { feedUrl, parsed, etag, lastModified } = await fetchAndParseFeed(input.url);
  const existing = store.getFeedByUrl(feedUrl);
  if (existing) {
    const { inserted } = store.upsertItems(existing.id, parsed.items);
    const updated = store.updateFeedMeta(existing.id, {
      etag,
      lastModified,
      lastFetchedAt: Date.now(),
      lastError: "",
    })!;
    return { feed: updated, inserted, alreadySubscribed: true };
  }

  const feed = store.createFeed({
    url: feedUrl,
    title: input.title?.trim() || parsed.title || feedUrl,
    siteUrl: parsed.siteUrl,
    description: parsed.description,
    folder: input.folder ?? "",
    iconUrl: faviconFor(parsed.siteUrl || feedUrl, parsed.iconUrl),
  });
  const { inserted } = store.upsertItems(feed.id, parsed.items);
  const updated = store.updateFeedMeta(feed.id, {
    etag,
    lastModified,
    lastFetchedAt: Date.now(),
    lastError: "",
  })!;
  return { feed: updated, inserted, alreadySubscribed: false };
}

export interface RefreshResult {
  feedId: number;
  title: string;
  inserted: number;
  notModified: boolean;
  error?: string;
}

/** Refresh a single feed using conditional GET headers when available. */
export async function refreshFeed(store: RssStore, feed: FeedRow): Promise<RefreshResult> {
  const headers: Record<string, string> = {};
  if (feed.etag) headers["if-none-match"] = feed.etag;
  if (feed.last_modified) headers["if-modified-since"] = feed.last_modified;

  try {
    const res = await fetchText(feed.url, headers);
    if (res.status === 304) {
      store.updateFeedMeta(feed.id, { lastFetchedAt: Date.now(), lastError: "" });
      return { feedId: feed.id, title: feed.title, inserted: 0, notModified: true };
    }
    if (res.status < 200 || res.status >= 300) {
      const msg = `HTTP ${res.status}`;
      store.updateFeedMeta(feed.id, { lastFetchedAt: Date.now(), lastError: msg });
      return { feedId: feed.id, title: feed.title, inserted: 0, notModified: false, error: msg };
    }

    const parsed = parseFeed(res.text, res.finalUrl);
    const { inserted } = store.upsertItems(feed.id, parsed.items);
    store.updateFeedMeta(feed.id, {
      siteUrl: feed.site_url || parsed.siteUrl,
      description: feed.description || parsed.description,
      iconUrl: feed.icon_url || faviconFor(parsed.siteUrl || feed.url, parsed.iconUrl),
      etag: res.etag || feed.etag,
      lastModified: res.lastModified || feed.last_modified,
      lastFetchedAt: Date.now(),
      lastError: "",
    });
    return { feedId: feed.id, title: feed.title, inserted, notModified: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    store.updateFeedMeta(feed.id, { lastFetchedAt: Date.now(), lastError: msg });
    return { feedId: feed.id, title: feed.title, inserted: 0, notModified: false, error: msg };
  }
}

/** Refresh all feeds with bounded concurrency (default 5). */
export async function refreshAllFeeds(store: RssStore, concurrency = 5): Promise<RefreshResult[]> {
  const feeds = store.listFeeds();
  if (feeds.length === 0) return [];

  const results: RefreshResult[] = new Array(feeds.length);
  let cursor = 0;

  async function worker() {
    while (cursor < feeds.length) {
      const idx = cursor++;
      results[idx] = await refreshFeed(store, feeds[idx]!);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, feeds.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
