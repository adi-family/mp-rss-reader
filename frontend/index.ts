// Marketplace hive entrypoint (`bun run frontend/index.ts`).
// Serves the pre-built Vite + React production bundle from `frontend/dist/` on `$PORT`
// with SPA fallback so first start is instant and requires no frontend `bun install`.

import { existsSync } from "node:fs";
import { join, normalize } from "node:path";

const PORT = Number(process.env.PORT ?? process.env.PORT_HTTP ?? 8091);
const ROOT = import.meta.dir;
const DIST = join(ROOT, "dist");
const API_PREFIX = "/api";

if (!existsSync(join(DIST, "index.html"))) {
  console.log("rss-reader frontend: building dist/ on first start...");
  const build = Bun.spawnSync(["bun", "run", "build"], {
    cwd: ROOT,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (build.exitCode !== 0) {
    throw new Error(`frontend build failed with exit code ${build.exitCode}`);
  }
}

const server = Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  async fetch(req) {
    const { pathname } = new URL(req.url);

    if (pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)) {
      return Response.json(
        {
          error: "the backend is served under /api on this dashboard's host",
          hint: "open the dashboard by hostname (its .adi name), not by port",
        },
        { status: 404 },
      );
    }

    const rel = normalize(pathname).replace(/^(\.\.[/\\])+/, "").replace(/^\/+/, "");
    if (rel) {
      const candidate = Bun.file(join(DIST, rel));
      if (await candidate.exists()) {
        const headers: Record<string, string> = {};
        if (rel.startsWith("assets/")) {
          headers["cache-control"] = "public, max-age=31536000, immutable";
        }
        return new Response(candidate, { headers });
      }
    }

    return new Response(Bun.file(join(DIST, "index.html")), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
      },
    });
  },
});

console.log(`rss-reader frontend on http://${server.hostname}:${server.port}`);
