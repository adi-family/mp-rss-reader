#!/usr/bin/env bun
// CLI tool for the `rss-news-ranker` agent — exposes RankNews(id, struct{}) and item lookup
// over the RSS Reader HTTP API (default: http://rss-reader.adi, override via RSS_READER_URL).

export interface RankNewsPayload {
  score: number;
  category: string;
  summary: string;
  important: boolean;
}

const DEFAULT_BASE_URL = "https://rss-reader.adi";

const HELP_TEXT = `rank-news — Rank RSS Reader news items (RankNews(id, { score, category, summary, important }))

USAGE:
  rank-news <id> '<json>'
  rank-news <id> --score <1-10> --category <cat> --summary <text> [--important[=true|false]]
  rank-news list [--filter unranked|unread|all|important|ranked] [--limit <n>]
  rank-news get <id>
  rank-news preferences

RANK PAYLOAD (struct):
  score      number (1-10)   Relevance/quality score (1 = noise, 10 = must-read)
  category   string          Short topic label (e.g. "AI", "Security", "Systems", "Business")
  summary    string          Concise 1-2 sentence takeaway for the reader
  important  boolean         true for high-signal / breaking / must-read items

EXAMPLES:
  rank-news list --filter unranked --limit 20
  rank-news get 42
  rank-news 42 '{"score":9,"category":"Systems","summary":"Major SQLite WAL concurrency improvement.","important":true}'
  rank-news 42 --score 9 --category Systems --summary "Major SQLite WAL concurrency improvement." --important

ENV:
  RSS_READER_URL   Base URL of the RSS Reader dashboard (default: http://rss-reader.adi)`;

export function getBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.RSS_READER_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function validateRankPayload(raw: unknown): RankNewsPayload {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("RankNews payload must be a JSON object: { score, category, summary, important }");
  }
  const obj = raw as Record<string, unknown>;

  const score = typeof obj.score === "number" ? obj.score : Number(obj.score);
  if (!Number.isFinite(score) || score < 1 || score > 10) {
    throw new Error(`Invalid score (${String(obj.score)}): must be a number between 1 and 10`);
  }

  const category = typeof obj.category === "string" ? obj.category.trim() : "";
  if (!category) {
    throw new Error("Invalid category: must be a non-empty string");
  }

  const summary = typeof obj.summary === "string" ? obj.summary.trim() : "";
  if (!summary) {
    throw new Error("Invalid summary: must be a non-empty string");
  }

  if (typeof obj.important !== "boolean") {
    throw new Error(`Invalid important (${String(obj.important)}): must be a boolean`);
  }

  return { score, category, summary, important: obj.important };
}

function parseBoolFlag(val: string | undefined): boolean {
  if (val === undefined) return true;
  const lower = val.toLowerCase();
  if (lower === "true" || lower === "1" || lower === "yes") return true;
  if (lower === "false" || lower === "0" || lower === "no") return false;
  throw new Error(`Invalid boolean value: ${val}`);
}

export function parseRankArgs(args: string[]): { id: number; payload: RankNewsPayload } {
  const idRaw = args[0];
  const id = Number(idRaw);
  if (!idRaw || !Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid item id: ${idRaw ?? "(missing)"}`);
  }

  const rest = args.slice(1);
  if (rest.length === 0) {
    throw new Error("Missing ranking payload. Pass a JSON object or --score/--category/--summary/--important flags.");
  }

  // Positional JSON: rank-news <id> '{"score":8,...}'
  if (!rest[0]!.startsWith("-")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rest[0]!);
    } catch (err) {
      throw new Error(`Invalid JSON payload: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { id, payload: validateRankPayload(parsed) };
  }

  // Flag-based form: --json '{...}' or --score ... --category ... --summary ... --important
  let score: number | undefined;
  let category: string | undefined;
  let summary: string | undefined;
  let important = false;

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (arg === "--json") {
      const val = rest[++i];
      if (!val) throw new Error("--json requires a JSON string");
      return { id, payload: validateRankPayload(JSON.parse(val)) };
    } else if (arg.startsWith("--json=")) {
      return { id, payload: validateRankPayload(JSON.parse(arg.slice("--json=".length))) };
    } else if (arg === "--score") {
      score = Number(rest[++i]);
    } else if (arg.startsWith("--score=")) {
      score = Number(arg.slice("--score=".length));
    } else if (arg === "--category") {
      category = rest[++i];
    } else if (arg.startsWith("--category=")) {
      category = arg.slice("--category=".length);
    } else if (arg === "--summary") {
      summary = rest[++i];
    } else if (arg.startsWith("--summary=")) {
      summary = arg.slice("--summary=".length);
    } else if (arg === "--important") {
      const next = rest[i + 1];
      if (next && !next.startsWith("-")) {
        important = parseBoolFlag(rest[++i]);
      } else {
        important = true;
      }
    } else if (arg.startsWith("--important=")) {
      important = parseBoolFlag(arg.slice("--important=".length));
    } else if (arg === "--no-important") {
      important = false;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return {
    id,
    payload: validateRankPayload({ score, category, summary, important }),
  };
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLocalAdiUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "adi" || host.endsWith(".adi");
  } catch {
    return false;
  }
}

async function apiJson<T>(baseUrl: string, path: string, init?: RequestInit): Promise<T> {
  const url = `${baseUrl}${path}`;
  const reqInit: RequestInit & { tls?: { rejectUnauthorized: boolean } } = { ...init };
  if (isLocalAdiUrl(url)) {
    reqInit.tls = { rejectUnauthorized: false };
  }
  const res = await fetch(url, reqInit);
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const errMsg =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${res.status} ${res.statusText}`;
    throw new Error(`${init?.method ?? "GET"} ${url} failed: ${errMsg}`);
  }
  return data as T;
}

export async function runCli(
  argv: string[],
  opts: { baseUrl?: string; stdout?: (s: string) => void; stderr?: (s: string) => void } = {},
): Promise<number> {
  const out = opts.stdout ?? ((s: string) => console.log(s));
  const err = opts.stderr ?? ((s: string) => console.error(s));
  const baseUrl = (opts.baseUrl ?? getBaseUrl()).replace(/\/+$/, "");

  const cmd = argv[0];
  if (
    !cmd ||
    cmd === "--help" ||
    cmd === "-h" ||
    cmd === "help" ||
    (cmd === "llm" && argv[1] === "help")
  ) {
    out(HELP_TEXT);
    return 0;
  }

  try {
    if (cmd === "preferences" || cmd === "prefs") {
      const prefs = await apiJson<{ interests: string; updatedAt: number | null }>(
        baseUrl,
        "/api/settings",
      );
      out(JSON.stringify(prefs, null, 2));
      return 0;
    }

    if (cmd === "list") {
      let filter = "unranked";
      let limit = "25";
      for (let i = 1; i < argv.length; i++) {
        const arg = argv[i]!;
        if (arg === "--filter") filter = argv[++i] ?? filter;
        else if (arg.startsWith("--filter=")) filter = arg.slice("--filter=".length);
        else if (arg === "--limit") limit = argv[++i] ?? limit;
        else if (arg.startsWith("--limit=")) limit = arg.slice("--limit=".length);
        else throw new Error(`Unknown list option: ${arg}`);
      }
      const qs = new URLSearchParams({ filter, limit });
      const [data, prefs] = await Promise.all([
        apiJson<{
          items: Array<Record<string, unknown>>;
          counts: Record<string, number>;
          hasMore: boolean;
        }>(baseUrl, `/api/items?${qs.toString()}`),
        apiJson<{ interests?: string }>(baseUrl, "/api/settings").catch(() => ({ interests: "" })),
      ]);

      out(
        JSON.stringify(
          {
            ...(prefs.interests ? { reader_interests: prefs.interests } : {}),
            counts: data.counts,
            hasMore: data.hasMore,
            items: data.items.map((it) => ({
              id: it.id,
              feed_title: it.feed_title,
              title: it.title,
              author: it.author,
              summary: it.summary,
              link: it.link,
              published_at: it.published_at,
              rank_score: it.rank_score,
              rank_category: it.rank_category,
              rank_important: Boolean(it.rank_important),
            })),
          },
          null,
          2,
        ),
      );
      return 0;
    }

    if (cmd === "get") {
      const id = Number(argv[1]);
      if (!Number.isInteger(id) || id <= 0) {
        throw new Error(`Invalid item id: ${argv[1] ?? "(missing)"}`);
      }
      const data = await apiJson<{ item: Record<string, unknown> }>(baseUrl, `/api/items/${id}`);
      const item = data.item;
      const contentText =
        typeof item.content_html === "string" ? stripHtml(item.content_html).slice(0, 4000) : "";
      out(
        JSON.stringify(
          {
            id: item.id,
            feed_title: item.feed_title,
            title: item.title,
            author: item.author,
            link: item.link,
            published_at: item.published_at,
            summary: item.summary,
            content_text: contentText,
            rank_score: item.rank_score,
            rank_category: item.rank_category,
            rank_summary: item.rank_summary,
            rank_important: Boolean(item.rank_important),
          },
          null,
          2,
        ),
      );
      return 0;
    }

    // Default: RankNews(id, struct{})
    const { id, payload } = parseRankArgs(argv);
    const data = await apiJson<{ item: Record<string, unknown>; counts: Record<string, number> }>(
      baseUrl,
      `/api/items/${id}/rank`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    out(
      JSON.stringify(
        {
          ok: true,
          id,
          ranking: payload,
          title: data.item.title,
          counts: data.counts,
        },
        null,
        2,
      ),
    );
    return 0;
  } catch (e) {
    err(`rank-news error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (import.meta.main) {
  const code = await runCli(process.argv.slice(2));
  process.exit(code);
}
