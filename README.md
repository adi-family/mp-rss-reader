# RSS Reader

A self-hosted RSS, Atom, RDF, and JSON Feed reader built on the **ADI Vite + React 19 + Hono**
dashboard template (`adi-family/dashboard-vite-react`).

All subscriptions and articles live in a local SQLite database (`data/rss.sqlite` via `bun:sqlite`)
with conditional HTTP fetching (`ETag` / `Last-Modified`), automatic feed discovery from website
URLs, HTML sanitization, folders, full-text search, starring, OPML 2.0 import/export, light/dark
theme toggle, and keyboard navigation.

## Features

- **Four feed formats**: RSS 2.0, RSS 1.0 (RDF), Atom 1.0, and JSON Feed 1.0/1.1.
- **Auto-discovery**: paste any blog or website URL and the backend finds its `<link rel="alternate">` feed.
- **3-pane React UI**: Tailwind CSS v4 + shadcn/ui + Lucide icons + TanStack Query + typed Hono RPC (`hc<AppType>("/api")`).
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

## Stack & Structure

- `frontend/` — Vite 8 + React 19 + Tailwind CSS v4 + shadcn/ui + TanStack Query + Hono RPC client; pre-built `frontend/dist/` served by `frontend/index.ts`.
- `backend/` — Hono + Zod typed API (`backend/src/app.ts`, `backend/src/routes/rss.ts`), SQLite store (`bun:sqlite`), zero-dependency RSS/Atom/RDF/JSON Feed parser, HTML sanitizer, OPML 2.0 import/export, and conditional GET fetcher; booted via `backend/index.ts`.
- `test/rss.test.ts` — Unit tests for parsing, auto-discovery, sanitization, OPML round-trip, and SQLite storage.

## Development & Testing

```sh
# Unit tests
bun test

# Typecheck backend & frontend
cd backend && bun run typecheck
cd frontend && bun run typecheck && bun run build
```

## Licence

MIT.
