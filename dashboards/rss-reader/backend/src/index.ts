// Dashboard backend — Hono on Bun.
// Strips the `/api` mount prefix the front door forwards requests with, and refreshes feeds every 15m.

import app from "./app";
import { runAutoSummarizeSweep } from "./lib/adi";
import { getStore } from "./lib/db";
import { refreshAllFeeds } from "./lib/fetcher";

const PORT = Number(process.env.PORT ?? process.env.PORT_HTTP ?? 8092);
const API_PREFIX = "/api";
const REFRESH_INTERVAL_MS = 15 * 60 * 1000;
const AUTO_SUMMARIZE_INTERVAL_MS = 2 * 60 * 1000;

function withoutApiPrefix(pathname: string): string {
  if (pathname === API_PREFIX) return "/";
  if (pathname.startsWith(`${API_PREFIX}/`)) return pathname.slice(API_PREFIX.length);
  return pathname;
}

const store = getStore();
const bgTimer = setInterval(() => {
  refreshAllFeeds(store)
    .then(() => runAutoSummarizeSweep(store))
    .catch((err) => {
      console.warn("background feed refresh failed:", err);
    });
}, REFRESH_INTERVAL_MS);
bgTimer.unref();

const summarizeTimer = setInterval(() => {
  runAutoSummarizeSweep(store).catch((err) => {
    console.warn("background auto-summarize sweep failed:", err);
  });
}, AUTO_SUMMARIZE_INTERVAL_MS);
summarizeTimer.unref();

Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    const rewritten = new URL(req.url);
    rewritten.pathname = withoutApiPrefix(url.pathname);
    return app.fetch(new Request(rewritten.toString(), req));
  },
});

console.log(`rss-reader backend on http://127.0.0.1:${PORT}`);
