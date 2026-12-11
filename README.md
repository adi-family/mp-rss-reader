# RSS Reader

A self-hosted, dependency-free RSS, Atom, RDF, and JSON Feed reader built as an ADI dashboard.

All subscriptions and articles live in a local SQLite database (`data/rss.sqlite` via `bun:sqlite`)
with conditional HTTP fetching (`ETag` / `Last-Modified`), automatic feed discovery from website
URLs, HTML sanitization, folders, full-text search, starring, OPML 2.0 import/export, and keyboard
navigation.

## Features

- **Four feed formats**: RSS 2.0, RSS 1.0 (RDF), Atom 1.0, and JSON Feed 1.0/1.1.
- **Auto-discovery**: paste any blog or website URL and the backend finds its `<link rel="alternate">` feed.
- **3-pane editorial UI**: feeds & folders sidebar, searchable/filterable article list, and a clean reading column.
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

## Structure

- `backend/index.ts` — Bun HTTP server mounted at `/api`, with periodic background refresh.
- `backend/lib/parser.ts` — Zero-dependency RSS 2.0 / RDF / Atom 1.0 / JSON Feed parser and HTML auto-discovery.
- `backend/lib/sanitize.ts` — Allowlist HTML sanitizer, entity decoder, and excerpt extractor.
- `backend/lib/opml.ts` — OPML 2.0 parser and generator.
- `backend/lib/db.ts` — SQLite storage (`bun:sqlite`) in `data/rss.sqlite` (gitignored).
- `backend/lib/fetcher.ts` — Conditional GET fetcher, concurrency-limited refresh, and starter feeds.
- `backend/routes/*.ts` — REST endpoints (`/feeds`, `/items`, `/item`, `/items-state`, `/opml`).
- `frontend/index.ts` & `frontend/index.html` — ADI dashboard shell with on-demand TS transpilation.
- `frontend/modules/reader.ts` — 3-pane RSS Reader interface.

## Testing

```sh
bun test
```

## Licence

MIT.
