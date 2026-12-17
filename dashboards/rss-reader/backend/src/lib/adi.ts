// Checks whether the ADI control panel has this dashboard's supporting parts installed:
// the `rank-news` CLI tool and the `rss-news-ranker` agent (plus whether the agent is wired
// to the tool and has an LLM backend configured so it is runnable).

import { parseAutoSummarizeFromMs, type ItemDetailRow, type RssStore } from "./db";

export interface SupportingToolStatus {
  name: string;
  installed: boolean;
  id: string | null;
  project: string | null;
  runtime: string | null;
}

export interface SupportingAgentStatus {
  name: string;
  installed: boolean;
  id: string | null;
  project: string | null;
  runnable: boolean;
  running: boolean;
  hasTool: boolean;
  backendsCount: number;
}

export interface SupportingPartsStatus {
  checkedAt: number;
  reachable: boolean;
  error?: string;
  /** True when both the ranker tool and ranker agent are installed. */
  installed: boolean;
  /** True when installed, ranker agent has the tool attached, and has a runnable LLM backend. */
  ready: boolean;
  tool: SupportingToolStatus;
  agent: SupportingAgentStatus;
  /** True when rss-news-helper is installed, has rss-helper attached, and has a runnable LLM backend. */
  helperReady: boolean;
  helperTool: SupportingToolStatus;
  helper: SupportingAgentStatus;
}

interface AdiToolRow {
  id: string;
  name?: string | null;
  bin_name?: string | null;
  runtime?: string | null;
  project?: string | null;
  archived_at?: number | null;
}

interface AdiAgentRow {
  name: string;
  project?: string | null;
  bin_tools?: string[];
  backends?: unknown[];
  runnable?: boolean;
  running?: boolean;
}

const DEFAULT_APP_URL = "https://app.adi";
const DEFAULT_TOOL_NAME = "rank-news";
const DEFAULT_AGENT_NAME = "rss-news-ranker";
const DEFAULT_HELPER_TOOL_NAME = "rss-helper";
const DEFAULT_HELPER_AGENT_NAME = "rss-news-helper";

export function isLocalAdiUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "adi" || host.endsWith(".adi");
  } catch {
    return false;
  }
}

async function fetchJson<T>(url: string, fetchImpl: typeof fetch): Promise<T> {
  const init: RequestInit & { tls?: { rejectUnauthorized: boolean } } = {
    signal: AbortSignal.timeout(4000),
    headers: { accept: "application/json" },
  };
  if (isLocalAdiUrl(url)) {
    init.tls = { rejectUnauthorized: false };
  }
  const res = await fetchImpl(url, init);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return (await res.json()) as T;
}

function pickTool(tools: AdiToolRow[], toolName: string, preferredProject?: string): AdiToolRow | null {
  const active = tools.filter((t) => t.archived_at == null);
  const matches = active.filter(
    (t) =>
      t.id === toolName ||
      t.bin_name === toolName ||
      t.name === toolName ||
      t.id.startsWith(`${toolName}-`),
  );
  if (matches.length === 0) return null;
  if (preferredProject) {
    const sameProject = matches.find((t) => t.project === preferredProject);
    if (sameProject) return sameProject;
  }
  return matches.find((t) => t.id === toolName) ?? matches[0] ?? null;
}

function pickAgent(agents: AdiAgentRow[], agentName: string, preferredProject?: string): AdiAgentRow | null {
  const matches = agents.filter(
    (a) => a.name === agentName || a.name.startsWith(`${agentName}-`),
  );
  if (matches.length === 0) return null;
  if (preferredProject) {
    const sameProject = matches.find((a) => a.project === preferredProject);
    if (sameProject) return sameProject;
  }
  return matches.find((a) => a.name === agentName) ?? matches[0] ?? null;
}

export async function checkSupportingParts(opts: {
  appUrl?: string;
  toolName?: string;
  agentName?: string;
  helperToolName?: string;
  helperAgentName?: string;
  project?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<SupportingPartsStatus> {
  const baseUrl = (opts.appUrl ?? process.env.ADI_APP_URL ?? DEFAULT_APP_URL).replace(/\/+$/, "");
  const toolName = opts.toolName ?? DEFAULT_TOOL_NAME;
  const agentName = opts.agentName ?? DEFAULT_AGENT_NAME;
  const helperToolName = opts.helperToolName ?? DEFAULT_HELPER_TOOL_NAME;
  const helperAgentName = opts.helperAgentName ?? DEFAULT_HELPER_AGENT_NAME;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const checkedAt = Date.now();

  try {
    const [toolsRes, agentsRes] = await Promise.all([
      fetchJson<{ tools?: AdiToolRow[] }>(`${baseUrl}/api/tools`, fetchImpl),
      fetchJson<{ agents?: AdiAgentRow[] }>(`${baseUrl}/api/agents`, fetchImpl),
    ]);

    const tools = Array.isArray(toolsRes.tools) ? toolsRes.tools : [];
    const agents = Array.isArray(agentsRes.agents) ? agentsRes.agents : [];

    const matchedAgent = pickAgent(agents, agentName, opts.project);
    const preferredProject = opts.project ?? matchedAgent?.project ?? undefined;
    const matchedTool = pickTool(tools, toolName, preferredProject);

    const matchedHelper = pickAgent(agents, helperAgentName, preferredProject);
    const helperProject = preferredProject ?? matchedHelper?.project ?? undefined;
    const matchedHelperTool = pickTool(tools, helperToolName, helperProject);

    const tool: SupportingToolStatus = matchedTool
      ? {
          name: toolName,
          installed: true,
          id: matchedTool.id,
          project: matchedTool.project ?? null,
          runtime: matchedTool.runtime ?? null,
        }
      : {
          name: toolName,
          installed: false,
          id: null,
          project: null,
          runtime: null,
        };

    const binTools = matchedAgent?.bin_tools ?? [];
    const hasTool = Boolean(
      matchedAgent &&
        ((matchedTool && binTools.includes(matchedTool.id)) || binTools.includes(toolName)),
    );

    const agent: SupportingAgentStatus = matchedAgent
      ? {
          name: agentName,
          installed: true,
          id: matchedAgent.name,
          project: matchedAgent.project ?? null,
          runnable: Boolean(matchedAgent.runnable),
          running: Boolean(matchedAgent.running),
          hasTool,
          backendsCount: Array.isArray(matchedAgent.backends) ? matchedAgent.backends.length : 0,
        }
      : {
          name: agentName,
          installed: false,
          id: null,
          project: null,
          runnable: false,
          running: false,
          hasTool: false,
          backendsCount: 0,
        };

    const helperTool: SupportingToolStatus = matchedHelperTool
      ? {
          name: helperToolName,
          installed: true,
          id: matchedHelperTool.id,
          project: matchedHelperTool.project ?? null,
          runtime: matchedHelperTool.runtime ?? null,
        }
      : {
          name: helperToolName,
          installed: false,
          id: null,
          project: null,
          runtime: null,
        };

    const helperBinTools = matchedHelper?.bin_tools ?? [];
    const helperHasTool = Boolean(
      matchedHelper &&
        ((matchedHelperTool && helperBinTools.includes(matchedHelperTool.id)) ||
          helperBinTools.includes(helperToolName)),
    );

    const helper: SupportingAgentStatus = matchedHelper
      ? {
          name: helperAgentName,
          installed: true,
          id: matchedHelper.name,
          project: matchedHelper.project ?? null,
          runnable: Boolean(matchedHelper.runnable),
          running: Boolean(matchedHelper.running),
          hasTool: helperHasTool,
          backendsCount: Array.isArray(matchedHelper.backends) ? matchedHelper.backends.length : 0,
        }
      : {
          name: helperAgentName,
          installed: false,
          id: null,
          project: null,
          runnable: false,
          running: false,
          hasTool: false,
          backendsCount: 0,
        };

    const installed = tool.installed && agent.installed;
    const ready = installed && agent.hasTool && agent.runnable;
    const helperReady = helperTool.installed && helper.installed && helper.hasTool && helper.runnable;

    return {
      checkedAt,
      reachable: true,
      installed,
      ready,
      tool,
      agent,
      helperReady,
      helperTool,
      helper,
    };
  } catch (err) {
    return {
      checkedAt,
      reachable: false,
      error: err instanceof Error ? err.message : String(err),
      installed: false,
      ready: false,
      tool: {
        name: toolName,
        installed: false,
        id: null,
        project: null,
        runtime: null,
      },
      agent: {
        name: agentName,
        installed: false,
        id: null,
        project: null,
        runnable: false,
        running: false,
        hasTool: false,
        backendsCount: 0,
      },
      helperReady: false,
      helperTool: {
        name: helperToolName,
        installed: false,
        id: null,
        project: null,
        runtime: null,
      },
      helper: {
        name: helperAgentName,
        installed: false,
        id: null,
        project: null,
        runnable: false,
        running: false,
        hasTool: false,
        backendsCount: 0,
      },
    };
  }
}

export interface TriggerRankingResult {
  started: boolean;
  reason?: "already_ranked" | "already_running" | "not_ready" | "error";
  agent?: string;
  runId?: string;
  error?: string;
}

const IN_FLIGHT_TTL_MS = 2 * 60 * 1000;
const inFlightRankings = new Map<number, number>();

export function clearInFlightRanking(itemId: number): void {
  inFlightRankings.delete(itemId);
}

function stripHtmlForPrompt(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function triggerItemRanking(
  item: Pick<
    ItemDetailRow,
    "id" | "title" | "feed_title" | "author" | "link" | "summary" | "content_html" | "rank_score"
  >,
  opts: {
    appUrl?: string;
    fetchImpl?: typeof fetch;
    skipInFlightCheck?: boolean;
    interests?: string;
  } = {},
): Promise<TriggerRankingResult> {
  if (item.rank_score !== null) {
    inFlightRankings.delete(item.id);
    return { started: false, reason: "already_ranked" };
  }

  const now = Date.now();
  if (!opts.skipInFlightCheck) {
    const prev = inFlightRankings.get(item.id);
    if (prev !== undefined && now - prev < IN_FLIGHT_TTL_MS) {
      return { started: false, reason: "already_running" };
    }
  }

  const baseUrl = (opts.appUrl ?? process.env.ADI_APP_URL ?? DEFAULT_APP_URL).replace(/\/+$/, "");
  const fetchImpl = opts.fetchImpl ?? fetch;

  const status = await checkSupportingParts({ appUrl: baseUrl, fetchImpl });
  if (!status.ready || !status.agent.id) {
    return { started: false, reason: "not_ready" };
  }

  inFlightRankings.set(item.id, now);

  const excerpt = (stripHtmlForPrompt(item.content_html || "") || item.summary || "").slice(0, 3500);
  const interests = opts.interests?.trim() ?? "";
  const message = [
    `Rank RSS article #${item.id} and save it with the \`rank-news\` tool.`,
    ...(interests
      ? [
          "",
          "Reader interests (strongly bias score and `important` toward these topics/preferences, and downrank topics the reader wants to skip):",
          interests,
        ]
      : []),
    "",
    `ID: ${item.id}`,
    `Feed: ${item.feed_title}`,
    `Title: ${item.title}`,
    ...(item.author ? [`Author: ${item.author}`] : []),
    ...(item.link ? [`Link: ${item.link}`] : []),
    "",
    excerpt ? `Content:\n${excerpt}` : "Content: (title only)",
    "",
    `Call \`rank-news ${item.id} '{"score":<1-10>,"category":"<1-2 words>","summary":"<1-2 sentences>","important":<true|false>}'\` and stop.`,
  ].join("\n");

  const url = `${baseUrl}/api/agents/run`;
  const init: RequestInit & { tls?: { rejectUnauthorized: boolean } } = {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      name: status.agent.id,
      message,
    }),
  };
  if (isLocalAdiUrl(url)) {
    init.tls = { rejectUnauthorized: false };
  }

  try {
    const res = await fetchImpl(url, init);
    const data = (await res.json().catch(() => ({}))) as {
      run_id?: string;
      id?: string;
      error?: string;
    };
    if (!res.ok) {
      inFlightRankings.delete(item.id);
      return {
        started: false,
        reason: "error",
        error: data.error ?? `HTTP ${res.status}`,
      };
    }
    return {
      started: true,
      agent: status.agent.id,
      runId: data.run_id ?? data.id,
    };
  } catch (err) {
    inFlightRankings.delete(item.id);
    return {
      started: false,
      reason: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface StartArticleChatResult {
  started: boolean;
  reason?: "not_ready" | "error";
  agent?: string;
  runId?: string;
  error?: string;
}

export async function startArticleChat(
  item: Pick<
    ItemDetailRow,
    | "id"
    | "title"
    | "feed_title"
    | "author"
    | "link"
    | "summary"
    | "content_html"
    | "rank_score"
    | "rank_category"
    | "rank_summary"
  >,
  opts: {
    appUrl?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<StartArticleChatResult> {
  const baseUrl = (opts.appUrl ?? process.env.ADI_APP_URL ?? DEFAULT_APP_URL).replace(/\/+$/, "");
  const fetchImpl = opts.fetchImpl ?? fetch;

  const status = await checkSupportingParts({ appUrl: baseUrl, fetchImpl });
  if (!status.helper.installed || !status.helper.runnable || !status.helper.id) {
    return {
      started: false,
      reason: "not_ready",
      error: "rss-news-helper is not ready — attach an LLM backend in ADI Settings → Agents.",
    };
  }

  const excerpt = (stripHtmlForPrompt(item.content_html || "") || item.summary || "").slice(0, 3000);
  const message = [
    `Let's talk about RSS article #${item.id}: "${item.title}"`,
    "",
    `Feed: ${item.feed_title}`,
    ...(item.author ? [`Author: ${item.author}`] : []),
    ...(item.link ? [`Link: ${item.link}`] : []),
    ...(item.rank_score !== null
      ? [`Rank: ${item.rank_score}/10${item.rank_category ? ` (${item.rank_category})` : ""}`]
      : []),
    ...(item.rank_summary ? [`AI Takeaway: ${item.rank_summary}`] : []),
    "",
    excerpt ? `Excerpt:\n${excerpt}` : "Content: (title only)",
    "",
    "Give me a concise breakdown of the key points and interesting angles, and let's discuss it (you can also fetch full details or edit anything in RSS Reader with `rss-helper`).",
  ].join("\n");

  const url = `${baseUrl}/api/agents/run`;
  const init: RequestInit & { tls?: { rejectUnauthorized: boolean } } = {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      name: status.helper.id,
      message,
      launched_by: "human",
    }),
  };
  if (isLocalAdiUrl(url)) {
    init.tls = { rejectUnauthorized: false };
  }

  try {
    const res = await fetchImpl(url, init);
    const data = (await res.json().catch(() => ({}))) as {
      run_id?: string;
      id?: string;
      error?: string;
    };
    const runId = data.run_id ?? data.id;
    if (!res.ok || !runId) {
      return {
        started: false,
        reason: "error",
        error: data.error ?? `HTTP ${res.status}`,
      };
    }
    return {
      started: true,
      agent: status.helper.id,
      runId,
    };
  } catch (err) {
    return {
      started: false,
      reason: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

let autoSweepInProgress = false;

/**
 * Sweep unranked items published on/after `autoSummarizeFrom` when `autoSummarize` is enabled,
 * triggering `rss-news-ranker` in small batches.
 */
export async function runAutoSummarizeSweep(
  store: RssStore,
  opts: {
    appUrl?: string;
    fetchImpl?: typeof fetch;
    batchLimit?: number;
  } = {},
): Promise<{ triggered: number; skipped: number }> {
  const prefs = store.getPreferences();
  if (!prefs.autoSummarize) {
    return { triggered: 0, skipped: 0 };
  }
  if (autoSweepInProgress) {
    return { triggered: 0, skipped: 0 };
  }
  autoSweepInProgress = true;
  try {
    const sinceMs = parseAutoSummarizeFromMs(prefs.autoSummarizeFrom);
    const items = store.listUnrankedItemsSince(sinceMs, opts.batchLimit ?? 5);
    let triggered = 0;
    let skipped = 0;
    for (const item of items) {
      const res = await triggerItemRanking(item, {
        appUrl: opts.appUrl,
        fetchImpl: opts.fetchImpl,
        interests: prefs.interests,
      });
      if (res.started) {
        triggered++;
      } else {
        skipped++;
        if (res.reason === "not_ready") break;
      }
    }
    return { triggered, skipped };
  } finally {
    autoSweepInProgress = false;
  }
}
