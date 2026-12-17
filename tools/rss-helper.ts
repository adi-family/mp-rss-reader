#!/usr/bin/env bun
// CLI tool for the `rss-news-helper` agent — full control over RSS Reader via HTTP API
// and direct SQLite access (`data/rss.sqlite`).

import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DEFAULT_BASE_URL = "https://rss-reader.adi";

const HELP_TEXT = `rss-helper — Full RSS Reader CLI + SQLite tool for the rss-news-helper agent

USAGE:
  # Feeds
  rss-helper feeds list
  rss-helper feeds add <url> [--folder <name>] [--title <title>]
  rss-helper feeds edit <id> [--title <title>] [--folder <name>]
  rss-helper feeds delete <id>
  rss-helper feeds refresh [--feed-id <id>]

  # Articles / Items
  rss-helper items list [--filter all|unread|starred|important|unranked|ranked] [--sort newest|score]
                        [--feed-id <id>] [--folder <name>] [--category <cat>] [--q <query>]
                        [--limit <n>] [--offset <n>]
  rss-helper items get <id>
  rss-helper items state <id> [--read true|false] [--starred true|false]
  rss-helper items mark-all-read [--feed-id <id>] [--folder <name>]
  rss-helper items rank <id> '<json>'

  # Settings / Preferences
  rss-helper settings get
  rss-helper settings set [--interests <text>] [--auto-summarize true|false] [--auto-summarize-from <YYYY-MM-DD>]

  # Direct SQLite access (feeds, items, settings tables)
  rss-helper schema
  rss-helper sql "<SQL statement>"

ENV:
  RSS_READER_URL   Base URL of the RSS Reader dashboard (default: https://rss-reader.adi)
  RSS_DB_PATH      Path to rss.sqlite (auto-discovered from ~/.adi/mono/dashboards/rss-reader/data/rss.sqlite)`;

export function getBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.RSS_READER_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function resolveDbPath(env: Record<string, string | undefined> = process.env): string {
  if (env.RSS_DB_PATH?.trim()) return env.RSS_DB_PATH.trim();
  const candidates = [
    join(homedir(), ".adi", "mono", "dashboards", "rss-reader", "data", "rss.sqlite"),
    join(import.meta.dir, "..", "data", "rss.sqlite"),
    join(import.meta.dir, "..", "dashboards", "rss-reader", "data", "rss.sqlite"),
    join(process.cwd(), "data", "rss.sqlite"),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return candidates[0]!;
}

function isLocalAdiUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "adi" || host.endsWith(".adi");
  } catch {
    return false;
  }
}

async function apiFetch(
  path: string,
  init: RequestInit = {},
  env: Record<string, string | undefined> = process.env,
): Promise<unknown> {
  const url = `${getBaseUrl(env)}${path}`;
  const reqInit: RequestInit & { tls?: { rejectUnauthorized: boolean } } = {
    ...init,
    headers: {
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  };
  if (isLocalAdiUrl(url)) {
    reqInit.tls = { rejectUnauthorized: false };
  }
  const res = await fetch(url, reqInit);
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // keep raw text
  }
  if (!res.ok) {
    const msg =
      typeof data === "object" && data && "error" in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${res.status}: ${text.slice(0, 300)}`;
    throw new Error(msg);
  }
  return data;
}

function parseBool(val: string | undefined, flag: string): boolean {
  if (val === undefined) return true;
  const lower = val.toLowerCase();
  if (lower === "true" || lower === "1" || lower === "yes") return true;
  if (lower === "false" || lower === "0" || lower === "no") return false;
  throw new Error(`Invalid boolean for ${flag}: ${val}`);
}

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string> } {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = "true";
        }
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function requireId(raw: string | undefined, label: string): number {
  const id = Number(raw);
  if (!raw || !Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid ${label} id: ${raw ?? "(missing)"}`);
  }
  return id;
}

export function runSql(sql: string, dbPath: string): unknown {
  const trimmed = sql.trim();
  if (!trimmed) throw new Error("SQL statement cannot be empty");
  const db = new Database(dbPath, { readwrite: true, create: false });
  try {
    db.exec("PRAGMA foreign_keys = ON;");
    const stmt = db.query(trimmed);
    const upper = trimmed.replace(/^\/\*[\s\S]*?\*\/\s*/g, "").toUpperCase();
    const returnsRows =
      upper.startsWith("SELECT") ||
      upper.startsWith("PRAGMA") ||
      upper.startsWith("WITH") ||
      upper.startsWith("EXPLAIN") ||
      /\bRETURNING\b/.test(upper);
    if (returnsRows) {
      const rows = stmt.all();
      return { ok: true, db: dbPath, rowCount: rows.length, rows };
    }
    const result = stmt.run();
    return {
      ok: true,
      db: dbPath,
      changes: result.changes,
      lastInsertRowid: result.lastInsertRowid,
    };
  } finally {
    db.close();
  }
}

export function getSchema(dbPath: string): unknown {
  const db = new Database(dbPath, { readonly: true });
  try {
    const tables = db
      .query<{ name: string; sql: string }, []>(
        `SELECT name, sql FROM sqlite_master WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name`,
      )
      .all();
    return { ok: true, db: dbPath, objects: tables };
  } finally {
    db.close();
  }
}

export async function runCli(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): Promise<{ output: string; exitCode: number }> {
  const [cmd, sub, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h" || cmd === "llm") {
    return { output: HELP_TEXT, exitCode: 0 };
  }

  try {
    if (cmd === "schema") {
      const data = getSchema(resolveDbPath(env));
      return { output: JSON.stringify(data, null, 2), exitCode: 0 };
    }

    if (cmd === "sql") {
      const sql = [sub, ...rest].filter((s) => s !== undefined).join(" ").trim();
      const data = runSql(sql, resolveDbPath(env));
      return { output: JSON.stringify(data, null, 2), exitCode: 0 };
    }

    if (cmd === "feeds") {
      if (!sub || sub === "list") {
        const data = await apiFetch("/api/feeds", {}, env);
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "add") {
        const { positional, flags } = parseFlags(rest);
        const url = positional[0];
        if (!url) throw new Error("Usage: rss-helper feeds add <url> [--folder <name>] [--title <title>]");
        const data = await apiFetch(
          "/api/feeds",
          {
            method: "POST",
            body: JSON.stringify({
              url,
              ...(flags.folder !== undefined ? { folder: flags.folder } : {}),
              ...(flags.title !== undefined ? { title: flags.title } : {}),
            }),
          },
          env,
        );
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "edit") {
        const { positional, flags } = parseFlags(rest);
        const id = requireId(positional[0], "feed");
        const data = await apiFetch(
          `/api/feeds/${id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              ...(flags.title !== undefined ? { title: flags.title } : {}),
              ...(flags.folder !== undefined ? { folder: flags.folder } : {}),
            }),
          },
          env,
        );
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "delete") {
        const id = requireId(rest[0], "feed");
        const data = await apiFetch(`/api/feeds/${id}`, { method: "DELETE" }, env);
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "refresh") {
        const { flags } = parseFlags(rest);
        const feedId = flags["feed-id"] ? requireId(flags["feed-id"], "feed") : undefined;
        const data = await apiFetch(
          "/api/feeds/refresh",
          {
            method: "POST",
            body: JSON.stringify(feedId !== undefined ? { feedId } : {}),
          },
          env,
        );
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      throw new Error(`Unknown feeds subcommand: ${sub}`);
    }

    if (cmd === "items") {
      if (!sub || sub === "list") {
        const { flags } = parseFlags(rest);
        const qs = new URLSearchParams();
        if (flags.filter) qs.set("filter", flags.filter);
        if (flags.sort) qs.set("sort", flags.sort);
        if (flags["feed-id"]) qs.set("feedId", flags["feed-id"]);
        if (flags.folder) qs.set("folder", flags.folder);
        if (flags.category) qs.set("category", flags.category);
        if (flags.q) qs.set("q", flags.q);
        if (flags.limit) qs.set("limit", flags.limit);
        if (flags.offset) qs.set("offset", flags.offset);
        const query = qs.toString();
        const data = await apiFetch(`/api/items${query ? `?${query}` : ""}`, {}, env);
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "get") {
        const id = requireId(rest[0], "item");
        const data = await apiFetch(`/api/items/${id}`, {}, env);
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "state") {
        const { positional, flags } = parseFlags(rest);
        const id = requireId(positional[0], "item");
        const body: { isRead?: boolean; isStarred?: boolean } = {};
        if (flags.read !== undefined) body.isRead = parseBool(flags.read, "--read");
        if (flags.starred !== undefined) body.isStarred = parseBool(flags.starred, "--starred");
        const data = await apiFetch(
          `/api/items/${id}/state`,
          { method: "POST", body: JSON.stringify(body) },
          env,
        );
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "mark-all-read") {
        const { flags } = parseFlags(rest);
        const body: { feedId?: number; folder?: string } = {};
        if (flags["feed-id"]) body.feedId = requireId(flags["feed-id"], "feed");
        if (flags.folder !== undefined) body.folder = flags.folder;
        const data = await apiFetch(
          "/api/items/mark-all-read",
          { method: "POST", body: JSON.stringify(body) },
          env,
        );
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "rank") {
        const id = requireId(rest[0], "item");
        const jsonRaw = rest[1];
        if (!jsonRaw) throw new Error("Usage: rss-helper items rank <id> '{\"score\":8,\"category\":\"AI\",\"summary\":\"...\",\"important\":true}'");
        const payload = JSON.parse(jsonRaw);
        const data = await apiFetch(
          `/api/items/${id}/rank`,
          { method: "POST", body: JSON.stringify(payload) },
          env,
        );
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      throw new Error(`Unknown items subcommand: ${sub}`);
    }

    if (cmd === "settings") {
      if (!sub || sub === "get") {
        const data = await apiFetch("/api/settings", {}, env);
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      if (sub === "set") {
        const { flags } = parseFlags(rest);
        const body: { interests?: string; autoSummarize?: boolean; autoSummarizeFrom?: string } = {};
        if (flags.interests !== undefined) body.interests = flags.interests;
        if (flags["auto-summarize"] !== undefined) {
          body.autoSummarize = parseBool(flags["auto-summarize"], "--auto-summarize");
        }
        if (flags["auto-summarize-from"] !== undefined) {
          body.autoSummarizeFrom = flags["auto-summarize-from"];
        }
        const data = await apiFetch(
          "/api/settings",
          { method: "PUT", body: JSON.stringify(body) },
          env,
        );
        return { output: JSON.stringify(data, null, 2), exitCode: 0 };
      }
      throw new Error(`Unknown settings subcommand: ${sub}`);
    }

    throw new Error(`Unknown command: ${cmd}. Run \`rss-helper --help\` for usage.`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { output: JSON.stringify({ ok: false, error: msg }, null, 2), exitCode: 1 };
  }
}

if (import.meta.main) {
  const { output, exitCode } = await runCli(process.argv.slice(2));
  if (exitCode === 0) {
    console.log(output);
  } else {
    console.error(output);
  }
  process.exit(exitCode);
}
