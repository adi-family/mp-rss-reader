// Dashboard backend — a dependency-free Bun server for the RSS Reader dashboard.
//
// Every `routes/*.ts` becomes an endpoint. A route file default-exports a handler and may
// export `method` and `path` to override the defaults; `routes/foo.ts` serves `GET /foo`
// unless it says otherwise.
//
// The hive runner injects $PORT (the port allocated for `<dashboard>/backend`). This service
// shares the frontend's host, claiming the `/api` prefix (`proxy.path` in hive.yaml), so the
// page calls it same-origin with relative URLs.

import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { getStore } from "./lib/db.ts";
import { refreshAllFeeds } from "./lib/fetcher.ts";

const PORT = Number(process.env.PORT ?? process.env.PORT_HTTP ?? 8092);
const ROOT = import.meta.dir;
const ROUTES = join(ROOT, "routes");
const DASHBOARD = basename(join(ROOT, ".."));
const API_PREFIX = "/api";
const REFRESH_INTERVAL_MS = 15 * 60 * 1000;

function routePath(pathname: string): string {
  if (pathname === API_PREFIX) return "/";
  if (pathname.startsWith(`${API_PREFIX}/`)) return pathname.slice(API_PREFIX.length);
  return pathname;
}

type Handler = (req: Request, ctx: RouteContext) => Response | Promise<Response>;

export interface RouteContext {
  params: string[];
  url: URL;
  dashboard: string;
}

interface Route {
  method: string;
  path: string;
  handler: Handler;
  source: string;
}

async function loadRoutes(): Promise<Route[]> {
  let files: string[];
  try {
    files = await readdir(ROUTES);
  } catch {
    return [];
  }

  const routes: Route[] = [];
  for (const file of files.sort()) {
    if (!file.endsWith(".ts") || file.startsWith(".")) continue;
    const name = file.slice(0, -3);
    try {
      const mod = await import(`${join(ROUTES, file)}?v=${Bun.nanoseconds()}`);
      const handler = mod.default ?? mod.handler;
      if (typeof handler !== "function") {
        console.warn(`route ${file}: no default export function; skipped`);
        continue;
      }
      routes.push({
        method: (mod.method ?? "GET").toUpperCase(),
        path: mod.path ?? `/${name}`,
        handler,
        source: file,
      });
    } catch (err) {
      console.warn(`route ${file}: failed to load — ${err}`);
    }
  }
  return routes;
}

let routes = await loadRoutes();

function match(method: string, pathname: string): [Route, string[]] | null {
  const candidates = routes
    .filter((r) => r.method === method)
    .filter((r) => pathname === r.path || pathname.startsWith(`${r.path}/`))
    .sort((a, b) => b.path.length - a.path.length);

  const route = candidates[0];
  if (!route) return null;
  const rest = pathname.slice(route.path.length).replace(/^\/+/, "");
  return [route, rest ? rest.split("/") : []];
}

// Initialize SQLite eagerly so startup errors surface immediately.
const store = getStore();

// Periodically refresh feeds in the background while the backend is running.
const bgTimer = setInterval(() => {
  refreshAllFeeds(store).catch((err) => {
    console.warn("background feed refresh failed:", err);
  });
}, REFRESH_INTERVAL_MS);
bgTimer.unref();

const server = Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url);
    const pathname = routePath(url.pathname);

    if (pathname === "/health") {
      return Response.json({
        ok: true,
        dashboard: DASHBOARD,
        port: PORT,
        routes: routes.length,
        feeds: store.listFeeds().length,
      });
    }

    if (pathname === "/_reload") {
      routes = await loadRoutes();
      return Response.json({ reloaded: routes.map((r) => `${r.method} ${r.path}`) });
    }

    if (pathname === "/_routes") {
      return Response.json({
        routes: routes.map((r) => ({ method: r.method, path: r.path, source: r.source })),
      });
    }

    const hit = match(req.method, pathname);
    if (!hit) return new Response("not found", { status: 404 });

    const [route, params] = hit;
    try {
      return await route.handler(req, { params, url, dashboard: DASHBOARD });
    } catch (err) {
      console.error(`route ${route.source} threw:`, err);
      return Response.json({ error: String(err) }, { status: 500 });
    }
  },
});

console.log(
  `dashboard ${DASHBOARD} backend on http://${server.hostname}:${server.port} (${routes.length} route(s))`,
);
