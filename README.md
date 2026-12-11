# RSS Reader

A self-hosted RSS, Atom, RDF, and JSON Feed reader built on the **ADI Vite + React 19 + Hono**
dashboard template, paired with the **`rss-news-ranker`** agent and **`rank-news`** CLI tool.

## Bundle Elements

| kind | name | what it is |
| --- | --- | --- |
| dashboard | `rss-reader` | 3-pane RSS/Atom/RDF/JSON Feed reader with SQLite storage (`dashboards/rss-reader/`) |
| tool | `rank-news` | CLI tool (`tools/rank-news.ts`) exposing `RankNews(id, { score, category, summary, important })` and article lookup over the RSS Reader HTTP API |
| agent | `rss-news-ranker` | Backend-less agent (`agents/rss-news-ranker.toml`) wired to `rank-news` to score, categorize, summarize, and flag important articles |

## Features

- **Four feed formats**: RSS 2.0, RSS 1.0 (RDF), Atom 1.0, and JSON Feed 1.0/1.1.
- **Auto-discovery**: paste any blog or website URL and the backend finds its `<link rel="alternate">` feed.
- **3-pane React UI**: Tailwind CSS v4 + shadcn/ui + Lucide icons + TanStack Query + typed Hono RPC (`hc<AppType>("/api")`).
- **AI News Ranking**: score badges (1–10), category pills, concise summaries, an **Important** smart view, and **Newest / Top ranked** sorting.
- **Safe rendering**: strips scripts, iframes, inline styles, and `javascript:` URLs while resolving relative links and images.
- **OPML 2.0**: import existing subscriptions (preserving folders) and export your list anytime.
- **Background refresh**: checks feeds every 15 minutes with conditional GET headers, plus manual refresh on demand.
- **Keyboard shortcuts**: `j`/`k` next/previous article, `m` toggle read, `s` toggle star, `o` open original, `r` refresh, `/` search, `a` add feed.

## Install

```sh
adi-mono marketplace install store/rss-reader --name "RSS Reader"
adi-mono marketplace start rss-reader
```

Or click **Install** on its page in the ADI Store.

### Using `rss-news-ranker`

`rss-news-ranker` ships with **no LLM backend** so it never assumes a specific provider on your machine. Attach any configured LLM backend and run it:

```sh
adi-mono agents save rss-news-ranker --llm <your-llm-backend-id>
adi-mono agents run rss-news-ranker --message "Rank the latest unranked articles"
```

## Development & Testing

```sh
# Unit tests
bun test

# Typecheck backend & frontend + rebuild pre-built dist/
cd dashboards/rss-reader/backend && bun run typecheck
cd dashboards/rss-reader/frontend && bun run typecheck && bun run build
```

## Licence

MIT.
