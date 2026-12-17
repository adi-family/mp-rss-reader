# RSS Reader

A fast, self-hosted RSS, Atom, RDF, and JSON Feed reader with local SQLite storage and an optional AI news-ranking agent (`rss-news-ranker`) that scores, categorizes, summarizes, and flags important stories tailored to your interests.

## What's Included

| Kind | Name | Purpose |
| --- | --- | --- |
| Dashboard | `rss-reader` | 3-pane React + Hono reader with local SQLite storage, AI score badges, Important view, Top-ranked sort, and Ranking Settings |
| Tool | `rank-news` | CLI tool (`tools/rank-news.ts`) exposing `RankNews(id, { score, category, summary, important })`, article lookup, and reader interests |
| Agent | `rss-news-ranker` | Backend-less news-ranking agent (`agents/rss-news-ranker.toml`) wired to `rank-news` — attach any LLM backend you prefer |

## Highlights

- **Universal feed support** — RSS 2.0, RSS 1.0 (RDF), Atom 1.0, and JSON Feed 1.0/1.1, with automatic `<link rel="alternate">` discovery from any site URL.
- **AI-powered triage** — `rss-news-ranker` scores articles 1–10, tags categories, writes 1–2 sentence takeaways, and flags must-read items with an **Important** badge.
- **Talk with Agent** — Open the built-in **Talk with Agent** slide-over drawer to chat directly with `rss-news-ranker` via the embedded ADI messenger and see feed updates live.
- **Biased to your interests** — Configure what you care about (and what to downrank) in **Ranking settings** so the agent ranks for *your* taste.
- **Clean 3-pane reading** — Dark & light themes, sanitized HTML rendering, folders, instant search, starring, mobile drill-down layout, and full keyboard navigation (`j`/`k`, `m`, `s`, `o`, `r`, `/`, `a`).
- **Local-first storage** — Everything lives in a local SQLite database (`data/rss.sqlite` via `bun:sqlite`) with conditional GET (`ETag` / `Last-Modified`) refreshes.

## Getting Started

1. Install this bundle from the ADI Marketplace (into a new project, e.g. **RSS Reader**).
2. Open `https://rss-reader.adi/` and subscribe to feeds (or click **Load starter feeds**).
3. Attach any configured LLM backend to `rss-news-ranker` from **Settings → Agents** (or run `adi-mono agents save rss-news-ranker --llm <backend-id>`).
4. Open **Ranking settings** (gear icon) to describe your interests — articles rank automatically as you read or in batch runs.

## Licence

MIT.
