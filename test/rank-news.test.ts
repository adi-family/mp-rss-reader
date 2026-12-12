import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkSupportingParts, clearInFlightRanking, triggerItemRanking } from "../dashboards/rss-reader/backend/src/lib/adi.ts";
import { RssStore } from "../dashboards/rss-reader/backend/src/lib/db.ts";
import { parseRankArgs, runCli, validateRankPayload } from "../tools/rank-news.ts";

describe("RssStore ranking", () => {
  test("stores ranking fields, updates counts, filters, and sorts by score", () => {
    const store = new RssStore(":memory:");
    const feed = store.createFeed({ url: "https://example.com/feed.xml", title: "Example" });
    store.upsertItems(feed.id, [
      {
        guid: "1",
        title: "Routine update",
        link: "https://example.com/1",
        author: "A",
        summary: "Minor patch",
        contentHtml: "<p>Minor patch</p>",
        publishedAt: 1000,
      },
      {
        guid: "2",
        title: "Major breakthrough",
        link: "https://example.com/2",
        author: "B",
        summary: "Big launch",
        contentHtml: "<p>Big launch</p>",
        publishedAt: 2000,
      },
      {
        guid: "3",
        title: "Unranked story",
        link: "https://example.com/3",
        author: "C",
        summary: "Pending",
        contentHtml: "<p>Pending</p>",
        publishedAt: 3000,
      },
    ]);

    expect(store.counts()).toEqual({ all: 3, unread: 3, starred: 0, important: 0, unranked: 3 });

    const all = store.listItems({ limit: 10 }).items;
    const id1 = all.find((i) => i.guid === "1")!.id;
    const id2 = all.find((i) => i.guid === "2")!.id;

    const ranked1 = store.rankItem(id1, {
      score: 4,
      category: "Release",
      summary: "Small bugfix release.",
      important: false,
    });
    expect(ranked1?.rank_score).toBe(4);
    expect(ranked1?.rank_important).toBe(0);

    const ranked2 = store.rankItem(id2, {
      score: 9,
      category: "Systems",
      summary: "Major architecture breakthrough.",
      important: true,
    });
    expect(ranked2?.rank_score).toBe(9);
    expect(ranked2?.rank_category).toBe("Systems");
    expect(ranked2?.rank_summary).toBe("Major architecture breakthrough.");
    expect(ranked2?.rank_important).toBe(1);
    expect(ranked2?.ranked_at).toBeGreaterThan(0);

    expect(store.counts()).toEqual({ all: 3, unread: 3, starred: 0, important: 1, unranked: 1 });

    expect(store.listItems({ filter: "important" }).items.map((i) => i.guid)).toEqual(["2"]);
    expect(store.listItems({ filter: "unranked" }).items.map((i) => i.guid)).toEqual(["3"]);
    expect(store.listItems({ filter: "ranked" }).items.map((i) => i.guid)).toEqual(["2", "1"]);
    expect(store.listItems({ sort: "score" }).items.map((i) => i.guid)).toEqual(["2", "1", "3"]);

    store.close();
  });
});

describe("rank-news CLI", () => {
  test("parses JSON and flag forms and validates payload", () => {
    expect(
      parseRankArgs([
        "42",
        '{"score":8,"category":"AI","summary":"New open weights model.","important":true}',
      ]),
    ).toEqual({
      id: 42,
      payload: {
        score: 8,
        category: "AI",
        summary: "New open weights model.",
        important: true,
      },
    });

    expect(
      parseRankArgs([
        "7",
        "--score",
        "6",
        "--category",
        "Web",
        "--summary",
        "CSS nesting update.",
        "--important=false",
      ]),
    ).toEqual({
      id: 7,
      payload: {
        score: 6,
        category: "Web",
        summary: "CSS nesting update.",
        important: false,
      },
    });

    expect(() =>
      validateRankPayload({ score: 11, category: "AI", summary: "Too high", important: true }),
    ).toThrow(/score/i);
    expect(() =>
      validateRankPayload({ score: 5, category: "", summary: "Missing cat", important: false }),
    ).toThrow(/category/i);
    expect(() =>
      validateRankPayload({ score: 5, category: "AI", summary: "ok", important: "yes" }),
    ).toThrow(/important/i);
  });

  test("responds to llm help and --help", async () => {
    const out: string[] = [];
    const code1 = await runCli(["llm", "help"], { stdout: (s) => out.push(s) });
    expect(code1).toBe(0);
    expect(out[0]).toContain("RankNews");

    const out2: string[] = [];
    const code2 = await runCli(["--help"], { stdout: (s) => out2.push(s) });
    expect(code2).toBe(0);
    expect(out2[0]).toContain("rank-news");
  });

  describe("end-to-end against HTTP API", () => {
    let tmpDir: string;
    let server: ReturnType<typeof Bun.serve>;
    let baseUrl: string;
    let itemId: number;

    beforeAll(async () => {
      tmpDir = mkdtempSync(join(tmpdir(), "rss-rank-test-"));
      process.env.RSS_DB_PATH = join(tmpDir, "rss.sqlite");
      const { default: app } = await import("../dashboards/rss-reader/backend/src/app.ts");
      const { getStore } = await import("../dashboards/rss-reader/backend/src/lib/db.ts");

      const store = getStore();
      const feed = store.createFeed({ url: "https://news.example/rss", title: "News" });
      store.upsertItems(feed.id, [
        {
          guid: "story-1",
          title: "SQLite 4 Announced",
          link: "https://news.example/1",
          author: "Editor",
          summary: "Big database news",
          contentHtml: "<p>Full body of SQLite 4 announcement.</p>",
          publishedAt: Date.now(),
        },
      ]);
      itemId = store.listItems({}).items[0]!.id;

      server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        fetch(req) {
          const url = new URL(req.url);
          if (url.pathname.startsWith("/api/")) {
            const rewritten = new URL(url.pathname.slice(4) + url.search, url.origin);
            return app.fetch(new Request(rewritten, req));
          }
          return new Response("not found", { status: 404 });
        },
      });
      baseUrl = `http://127.0.0.1:${server.port}`;
    });

    afterAll(() => {
      server?.stop(true);
      if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
    });

    test("list -> get -> rank -> list round-trip", async () => {
      const listOut: string[] = [];
      expect(await runCli(["list", "--filter", "unranked"], { baseUrl, stdout: (s) => listOut.push(s) })).toBe(0);
      const listed = JSON.parse(listOut[0]!);
      expect(listed.items).toHaveLength(1);
      expect(listed.items[0].id).toBe(itemId);

      const getOut: string[] = [];
      expect(await runCli(["get", String(itemId)], { baseUrl, stdout: (s) => getOut.push(s) })).toBe(0);
      const fetched = JSON.parse(getOut[0]!);
      expect(fetched.content_text).toContain("Full body of SQLite 4 announcement");

      const rankOut: string[] = [];
      expect(
        await runCli(
          [
            String(itemId),
            JSON.stringify({
              score: 9,
              category: "Databases",
              summary: "Major SQLite release announced.",
              important: true,
            }),
          ],
          { baseUrl, stdout: (s) => rankOut.push(s) },
        ),
      ).toBe(0);
      const ranked = JSON.parse(rankOut[0]!);
      expect(ranked.ok).toBe(true);
      expect(ranked.counts.important).toBe(1);
      expect(ranked.counts.unranked).toBe(0);
    });
  });
});

describe("checkSupportingParts", () => {
  const mockFetch = (tools: unknown[], agents: unknown[]): typeof fetch =>
    (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/tools")) return Response.json({ tools });
      if (url.endsWith("/api/agents")) return Response.json({ agents });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

  test("reports missing when neither tool nor agent is installed", async () => {
    const res = await checkSupportingParts({
      appUrl: "http://app.test",
      fetchImpl: mockFetch([], []),
    });
    expect(res.reachable).toBe(true);
    expect(res.installed).toBe(false);
    expect(res.ready).toBe(false);
    expect(res.tool.installed).toBe(false);
    expect(res.agent.installed).toBe(false);
  });

  test("reports installed=true, ready=false when agent has no LLM backend yet", async () => {
    const res = await checkSupportingParts({
      appUrl: "http://app.test",
      fetchImpl: mockFetch(
        [{ id: "rank-news", name: "rank-news", runtime: "ts", project: "rss-reader", archived_at: null }],
        [{ name: "rss-news-ranker", project: "rss-reader", bin_tools: ["rank-news"], backends: [], runnable: false }],
      ),
    });
    expect(res.reachable).toBe(true);
    expect(res.installed).toBe(true);
    expect(res.ready).toBe(false);
    expect(res.agent.hasTool).toBe(true);
    expect(res.agent.runnable).toBe(false);
  });

  test("reports ready=true when tool and runnable agent with tool attached are installed", async () => {
    const res = await checkSupportingParts({
      appUrl: "http://app.test",
      fetchImpl: mockFetch(
        [{ id: "rank-news", name: "rank-news", runtime: "ts", project: "rss-reader", archived_at: null }],
        [
          {
            name: "rss-news-ranker",
            project: "rss-reader",
            bin_tools: ["rank-news"],
            backends: [{ backend: "claude" }],
            runnable: true,
          },
        ],
      ),
    });
    expect(res.installed).toBe(true);
    expect(res.ready).toBe(true);
    expect(res.agent.backendsCount).toBe(1);
  });

  test("handles unreachable control panel gracefully", async () => {
    const res = await checkSupportingParts({
      appUrl: "http://app.test",
      fetchImpl: (async () => {
        throw new Error("connection refused");
      }) as unknown as typeof fetch,
    });
    expect(res.reachable).toBe(false);
    expect(res.installed).toBe(false);
    expect(res.ready).toBe(false);
    expect(res.error).toContain("connection refused");
  });

  test("triggerItemRanking launches rss-news-ranker once and deduplicates in-flight calls", async () => {
    const runs: Array<{ name: string; message: string }> = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/tools")) {
        return Response.json({
          tools: [{ id: "rank-news", name: "rank-news", runtime: "ts", project: "rss-reader", archived_at: null }],
        });
      }
      if (url.endsWith("/api/agents")) {
        return Response.json({
          agents: [
            {
              name: "rss-news-ranker",
              project: "rss-reader",
              bin_tools: ["rank-news"],
              backends: [{ backend: "claude" }],
              runnable: true,
            },
          ],
        });
      }
      if (url.endsWith("/api/agents/run")) {
        runs.push(JSON.parse(String(init?.body ?? "{}")));
        return Response.json({ run_id: "run-123" });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const item = {
      id: 999,
      title: "SQLite WAL2",
      feed_title: "Systems",
      author: "Ada",
      link: "https://example.com/wal2",
      summary: "Summary",
      content_html: "<p>Full body</p>",
      rank_score: null,
    };

    clearInFlightRanking(999);
    const first = await triggerItemRanking(item, {
      appUrl: "http://app.test",
      fetchImpl: mockFetch,
      interests: "Rust, SQLite internals; skip crypto",
    });
    expect(first).toEqual({ started: true, agent: "rss-news-ranker", runId: "run-123" });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.name).toBe("rss-news-ranker");
    expect(runs[0]!.message).toContain("rank-news 999");
    expect(runs[0]!.message).toContain("Rust, SQLite internals; skip crypto");

    const second = await triggerItemRanking(item, { appUrl: "http://app.test", fetchImpl: mockFetch });
    expect(second).toEqual({ started: false, reason: "already_running" });
    expect(runs).toHaveLength(1);

    clearInFlightRanking(999);
  });

  test("RssStore persists and retrieves user ranking preferences and filters unranked items by start date", () => {
    const store = new RssStore(":memory:");
    const initial = store.getPreferences();
    expect(initial.interests).toBe("");
    expect(initial.autoSummarize).toBe(false);
    expect(initial.autoSummarizeFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const saved = store.setPreferences({
      interests: "  AI agents and Rust  ",
      autoSummarize: true,
      autoSummarizeFrom: "2026-12-10",
    });
    expect(saved.interests).toBe("AI agents and Rust");
    expect(saved.autoSummarize).toBe(true);
    expect(saved.autoSummarizeFrom).toBe("2026-12-10");
    expect(saved.updatedAt).toBeGreaterThan(0);
    expect(store.getPreferences()).toEqual(saved);

    const feed = store.createFeed({ url: "https://example.com/feed.xml", title: "Example" });
    store.upsertItems(feed.id, [
      {
        guid: "old",
        title: "Old article",
        link: "https://example.com/old",
        author: "",
        summary: "",
        contentHtml: "",
        publishedAt: Date.parse("2026-12-08T12:00:00Z"),
      },
      {
        guid: "recent",
        title: "Recent article",
        link: "https://example.com/recent",
        author: "",
        summary: "",
        contentHtml: "",
        publishedAt: Date.parse("2026-12-11T12:00:00Z"),
      },
    ]);
    const eligible = store.listUnrankedItemsSince(Date.parse("2026-12-10T00:00:00Z"), 10);
    expect(eligible.map((i) => i.guid)).toEqual(["recent"]);
    const allUnranked = store.listUnrankedItemsSince(null, 10);
    expect(allUnranked.map((i) => i.guid)).toEqual(["recent", "old"]);
    store.close();
  });
});
