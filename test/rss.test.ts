import { describe, expect, test } from "bun:test";
import { RssStore } from "../dashboards/rss-reader/backend/src/lib/db.ts";
import { buildOpml, parseOpml } from "../dashboards/rss-reader/backend/src/lib/opml.ts";
import { discoverFeedsFromHtml, parseFeed } from "../dashboards/rss-reader/backend/src/lib/parser.ts";
import { decodeEntities, htmlToExcerpt, sanitizeHtml } from "../dashboards/rss-reader/backend/src/lib/sanitize.ts";

describe("parser", () => {
  test("parses RSS 2.0 with CDATA, content:encoded, and entities", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
        <channel>
          <title>Example &amp; Friends</title>
          <link>https://example.com</link>
          <description>Notes on engineering</description>
          <item>
            <title><![CDATA[Hello <World>]]></title>
            <link>https://example.com/posts/hello</link>
            <guid>post-1</guid>
            <dc:creator>Ada Lovelace</dc:creator>
            <pubDate>Fri, 11 Dec 2026 12:00:00 GMT</pubDate>
            <description>Short summary</description>
            <content:encoded><![CDATA[<p>Full body with <a href="/about">relative link</a>.</p>]]></content:encoded>
          </item>
        </channel>
      </rss>`;

    const feed = parseFeed(xml, "https://example.com/feed.xml");
    expect(feed.format).toBe("rss");
    expect(feed.title).toBe("Example & Friends");
    expect(feed.siteUrl).toBe("https://example.com/");
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]!.title).toBe("Hello <World>");
    expect(feed.items[0]!.author).toBe("Ada Lovelace");
    expect(feed.items[0]!.guid).toBe("post-1");
    expect(feed.items[0]!.summary).toBe("Short summary");
    expect(feed.items[0]!.contentHtml).toContain('href="https://example.com/about"');
    expect(feed.items[0]!.publishedAt).toBe(Date.parse("Fri, 11 Dec 2026 12:00:00 GMT"));
  });

  test("parses Atom 1.0 feed", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Atom Blog</title>
        <link href="https://atom.example/feed.xml" rel="self"/>
        <link href="https://atom.example/" rel="alternate"/>
        <entry>
          <id>urn:uuid:1234</id>
          <title>Entry One</title>
          <link href="/entries/1" rel="alternate"/>
          <updated>2026-12-10T10:30:00Z</updated>
          <author><name>Grace Hopper</name></author>
          <content type="html">&lt;p&gt;Body &lt;b&gt;bold&lt;/b&gt;&lt;/p&gt;</content>
        </entry>
      </feed>`;

    const feed = parseFeed(xml, "https://atom.example/feed.xml");
    expect(feed.format).toBe("atom");
    expect(feed.title).toBe("Atom Blog");
    expect(feed.siteUrl).toBe("https://atom.example/");
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]!.link).toBe("https://atom.example/entries/1");
    expect(feed.items[0]!.author).toBe("Grace Hopper");
    expect(feed.items[0]!.contentHtml).toBe("<p>Body <b>bold</b></p>");
  });

  test("parses JSON Feed 1.1", () => {
    const json = JSON.stringify({
      version: "https://jsonfeed.org/version/1.1",
      title: "JSON Dispatch",
      home_page_url: "https://json.example/",
      items: [
        {
          id: "j-1",
          url: "https://json.example/1",
          title: "First JSON item",
          content_text: "Line one\n\nLine two",
          date_published: "2026-12-09T08:00:00Z",
          authors: [{ name: "Linus" }],
        },
      ],
    });

    const feed = parseFeed(json, "https://json.example/feed.json");
    expect(feed.format).toBe("json");
    expect(feed.title).toBe("JSON Dispatch");
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]!.author).toBe("Linus");
    expect(feed.items[0]!.contentHtml).toContain("<p>Line one</p><p>Line two</p>");
  });

  test("discovers alternate feed links from HTML", () => {
    const html = `<!doctype html><html><head>
      <link rel="stylesheet" href="/style.css">
      <link rel="alternate" type="application/atom+xml" title="Posts" href="/atom.xml">
      <link rel="alternate" type="application/rss+xml" title="Comments" href="https://blog.example/comments.rss">
    </head><body></body></html>`;

    const found = discoverFeedsFromHtml(html, "https://blog.example/post/1");
    expect(found).toHaveLength(2);
    expect(found[0]!.url).toBe("https://blog.example/atom.xml");
    expect(found[1]!.url).toBe("https://blog.example/comments.rss");
  });

  test("rejects non-feed input", () => {
    expect(() => parseFeed("<html><body>not a feed</body></html>")).toThrow();
  });
});

describe("sanitize", () => {
  test("strips script, iframe, inline handlers, and javascript URLs", () => {
    const dirty = `
      <p onclick="alert(1)">Safe text</p>
      <script>evil()</script>
      <iframe src="https://evil.example"></iframe>
      <a href="javascript:alert(2)">Bad link</a>
      <a href="/good">Good link</a>
      <img src="/pic.png" onerror="steal()" alt="Photo">
    `;
    const clean = sanitizeHtml(dirty, "https://site.example/article");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("evil()");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("javascript:");
    expect(clean).toContain('href="https://site.example/good"');
    expect(clean).toContain('target="_blank"');
    expect(clean).toContain('src="https://site.example/pic.png"');
  });

  test("decodes entities and extracts plain text excerpt", () => {
    expect(decodeEntities("A &amp; B &mdash; &#x27;C&#39;")).toBe("A & B — 'C'");
    expect(htmlToExcerpt("<p>Hello <b>world</b>!</p><script>ignore()</script>", 50)).toBe("Hello world!");
  });
});

describe("opml", () => {
  test("round-trips folders and ungrouped feeds", () => {
    const original = [
      { url: "https://a.example/rss", title: "Feed A & Co", siteUrl: "https://a.example", folder: "Tech" },
      { url: "https://b.example/atom", title: "Feed B", siteUrl: "https://b.example", folder: "Tech" },
      { url: "https://c.example/feed", title: "Feed C", siteUrl: "", folder: "" },
    ];
    const xml = buildOpml(original);
    const parsed = parseOpml(xml);
    expect(parsed).toHaveLength(3);
    expect(parsed.find((f) => f.url === "https://a.example/rss")).toEqual(original[0]);
    expect(parsed.find((f) => f.url === "https://c.example/feed")).toEqual(original[2]);
  });
});

describe("db", () => {
  test("stores feeds, deduplicates items, tracks unread/starred, searches, and cascades delete", () => {
    const store = new RssStore(":memory:");
    try {
      const feed = store.createFeed({ url: "https://ex.com/rss", title: "Ex", folder: "News" });
      const first = store.upsertItems(feed.id, [
        {
          guid: "g1",
          title: "Rust 2.0 Released",
          link: "https://ex.com/1",
          author: "Team",
          summary: "Big release",
          contentHtml: "<p>Big release</p>",
          publishedAt: 1000,
        },
        {
          guid: "g2",
          title: "SQLite Tips",
          link: "https://ex.com/2",
          author: "Dev",
          summary: "WAL mode",
          contentHtml: "<p>WAL mode</p>",
          publishedAt: 2000,
        },
      ]);
      expect(first).toEqual({ inserted: 2, updated: 0 });

      // Duplicate upsert updates without duplicating rows
      const second = store.upsertItems(feed.id, [
        {
          guid: "g1",
          title: "Rust 2.0 Released (Edited)",
          link: "https://ex.com/1",
          author: "Team",
          summary: "Big release",
          contentHtml: "<p>Big release</p>",
          publishedAt: 1000,
        },
      ]);
      expect(second).toEqual({ inserted: 0, updated: 1 });
      expect(store.counts()).toEqual({ all: 2, unread: 2, starred: 0, important: 0, unranked: 2 });

      const list = store.listItems({ feedId: feed.id });
      expect(list.items).toHaveLength(2);
      expect(list.items[0]!.guid).toBe("g2"); // newest first

      const itemId = list.items[0]!.id;
      store.setItemState(itemId, { isRead: true, isStarred: true });
      expect(store.counts()).toEqual({ all: 2, unread: 1, starred: 1, important: 0, unranked: 2 });

      const search = store.listItems({ q: "rust" });
      expect(search.items).toHaveLength(1);
      expect(search.items[0]!.title).toContain("Rust");

      expect(store.markAllRead({ folder: "News" })).toBe(1);
      expect(store.counts().unread).toBe(0);

      expect(store.deleteFeed(feed.id)).toBe(true);
      expect(store.counts()).toEqual({ all: 0, unread: 0, starred: 0, important: 0, unranked: 0 });
    } finally {
      store.close();
    }
  });
});
