// Dashboard frontend — a dependency-free Bun server for the RSS Reader UI.
//
// Everything under `modules/` is discovered at request time, transpiled TS -> browser JS on
// the fly, and mounted by the shell in `index.html`.
//
// One dashboard is one origin: this server owns `/` and the sibling backend owns `/api` on the
// same hostname. Every request the page makes is a relative URL.

import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";

const PORT = Number(process.env.PORT ?? process.env.PORT_HTTP ?? 8091);
const ROOT = import.meta.dir;
const MODULES = join(ROOT, "modules");
const DASHBOARD = basename(join(ROOT, ".."));
const API_PREFIX = "/api";

async function moduleIds(): Promise<string[]> {
  try {
    const entries = await readdir(MODULES);
    return entries
      .filter((f) => f.endsWith(".ts") && !f.startsWith("."))
      .map((f) => f.slice(0, -3))
      .sort();
  } catch {
    return [];
  }
}

const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });

async function moduleSource(id: string): Promise<string | null> {
  if (!/^[A-Za-z0-9._-]+$/.test(id) || id.includes("..")) return null;
  const file = Bun.file(join(MODULES, `${id}.ts`));
  if (!(await file.exists())) return null;
  return transpiler.transformSync(await file.text());
}

const server = Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  async fetch(req) {
    const { pathname } = new URL(req.url);

    if (pathname === "/" || pathname === "/index.html") {
      const shell = await Bun.file(join(ROOT, "index.html")).text();
      const config = {
        dashboard: DASHBOARD,
        modules: await moduleIds(),
      };
      return new Response(
        shell.replace("__ADI_CONFIG__", JSON.stringify(config)),
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }

    if (pathname === "/modules.json") {
      return Response.json({ modules: await moduleIds() });
    }

    if (pathname.startsWith("/modules/")) {
      const id = pathname.slice("/modules/".length).replace(/\.js$/, "");
      const js = await moduleSource(id);
      if (js === null) return new Response("no such module", { status: 404 });
      return new Response(js, {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    if (pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)) {
      return Response.json(
        {
          error: "the backend is served under /api on this dashboard's host",
          hint: "open the dashboard by hostname (its .adi name), not by port",
        },
        { status: 404 },
      );
    }

    const asset = Bun.file(join(ROOT, pathname.replace(/^\/+/, "")));
    if (await asset.exists()) return new Response(asset);
    return new Response("not found", { status: 404 });
  },
});

console.log(
  `dashboard ${DASHBOARD} frontend on http://${server.hostname}:${server.port}`,
);
