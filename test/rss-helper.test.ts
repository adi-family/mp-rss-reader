import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkSupportingParts, startArticleChat } from "../dashboards/rss-reader/backend/src/lib/adi.ts";
import { RssStore } from "../dashboards/rss-reader/backend/src/lib/db.ts";
import { getSchema, runCli, runSql } from "../tools/rss-helper.ts";

describe("rss-helper CLI & SQLite", () => {
  test("responds to --help and llm", async () => {
    const help = await runCli(["--help"]);
    expect(help.exitCode).toBe(0);
    expect(help.output).toContain("rss-helper sql");

    const llm = await runCli(["llm"]);
    expect(llm.exitCode).toBe(0);
    expect(llm.output).toContain("rss-helper schema");
  });

  test("inspects schema and runs SELECT and UPDATE against SQLite", () => {
    const dir = mkdtempSync(join(tmpdir(), "rss-helper-test-"));
    const dbPath = join(dir, "rss.sqlite");
    try {
      const store = new RssStore(dbPath);
      const feed = store.createFeed({
        url: "https://example.com/feed.xml",
        title: "Example Feed",
        folder: "Tech",
      });
      store.upsertItems(feed.id, [
        {
          guid: "item-1",
          title: "SQLite Tips",
          link: "https://example.com/1",
          author: "Ada",
          summary: "Fast local DB.",
          contentHtml: "<p>Fast local DB.</p>",
          publishedAt: Date.now(),
        },
      ]);
      store.close();

      const schema = getSchema(dbPath) as { ok: boolean; objects: Array<{ name: string }> };
      expect(schema.ok).toBe(true);
      expect(schema.objects.map((o) => o.name)).toContain("feeds");
      expect(schema.objects.map((o) => o.name)).toContain("items");
      expect(schema.objects.map((o) => o.name)).toContain("settings");

      const updated = runSql("UPDATE feeds SET folder = 'Engineering' WHERE title = 'Example Feed'", dbPath) as {
        ok: boolean;
        changes: number;
      };
      expect(updated.ok).toBe(true);
      expect(updated.changes).toBe(1);

      const selected = runSql("SELECT title, folder FROM feeds", dbPath) as {
        ok: boolean;
        rowCount: number;
        rows: Array<{ title: string; folder: string }>;
      };
      expect(selected.ok).toBe(true);
      expect(selected.rowCount).toBe(1);
      expect(selected.rows[0]?.folder).toBe("Engineering");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("checkSupportingParts reports both rss-news-ranker and rss-news-helper", async () => {
    const mockFetch = (async (url: string | URL | Request) => {
      const s = String(url);
      if (s.endsWith("/api/tools")) {
        return new Response(
          JSON.stringify({
            tools: [
              { id: "rank-news", bin_name: "rank-news", project: "rss-reader" },
              { id: "rss-helper", bin_name: "rss-helper", project: "rss-reader" },
            ],
          }),
          { status: 200 },
        );
      }
      if (s.endsWith("/api/agents")) {
        return new Response(
          JSON.stringify({
            agents: [
              {
                name: "rss-news-ranker",
                project: "rss-reader",
                bin_tools: ["rank-news"],
                backends: [{ id: "anthropic" }],
                runnable: true,
              },
              {
                name: "rss-news-helper",
                project: "rss-reader",
                bin_tools: ["rss-helper", "rank-news"],
                backends: [{ id: "anthropic" }],
                runnable: true,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const status = await checkSupportingParts({ appUrl: "https://app.adi", fetchImpl: mockFetch });
    expect(status.ready).toBe(true);
    expect(status.helperReady).toBe(true);
    expect(status.helper.installed).toBe(true);
    expect(status.helper.id).toBe("rss-news-helper");
    expect(status.helper.hasTool).toBe(true);
    expect(status.helperTool.installed).toBe(true);
  });

  test("startArticleChat launches a human conversation with rss-news-helper and returns runId", async () => {
    let postedBody: Record<string, unknown> | null = null;
    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const s = String(url);
      if (s.endsWith("/api/tools")) {
        return new Response(
          JSON.stringify({ tools: [{ id: "rss-helper", bin_name: "rss-helper", project: "rss-reader" }] }),
          { status: 200 },
        );
      }
      if (s.endsWith("/api/agents")) {
        return new Response(
          JSON.stringify({
            agents: [
              {
                name: "rss-news-helper",
                project: "rss-reader",
                bin_tools: ["rss-helper"],
                backends: [{ id: "anthropic" }],
                runnable: true,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (s.endsWith("/api/agents/run") && init?.method === "POST") {
        postedBody = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ run_id: "run-article-42" }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const res = await startArticleChat(
      {
        id: 42,
        title: "SQLite WAL Deep Dive",
        feed_title: "Systems Blog",
        author: "Ada",
        link: "https://example.com/wal",
        summary: "How WAL works.",
        content_html: "<p>Write-ahead logging details.</p>",
        rank_score: 9,
        rank_category: "Systems",
        rank_summary: "Clear breakdown of SQLite WAL internals.",
      },
      { appUrl: "https://app.adi", fetchImpl: mockFetch },
    );

    expect(res.started).toBe(true);
    expect(res.agent).toBe("rss-news-helper");
    expect(res.runId).toBe("run-article-42");
    expect(postedBody?.name).toBe("rss-news-helper");
    expect(postedBody?.launched_by).toBe("human");
    expect(String(postedBody?.message)).toContain("SQLite WAL Deep Dive");
    expect(String(postedBody?.message)).toContain("#42");
  });
});
