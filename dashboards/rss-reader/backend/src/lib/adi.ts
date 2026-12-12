// Checks whether the ADI control panel has this dashboard's supporting parts installed:
// the `rank-news` CLI tool and the `rss-news-ranker` agent (plus whether the agent is wired
// to the tool and has an LLM backend configured so it is runnable).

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
  /** True when both the tool and agent are installed. */
  installed: boolean;
  /** True when installed, agent has the tool attached, and agent has a runnable LLM backend. */
  ready: boolean;
  tool: SupportingToolStatus;
  agent: SupportingAgentStatus;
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
  project?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<SupportingPartsStatus> {
  const baseUrl = (opts.appUrl ?? process.env.ADI_APP_URL ?? DEFAULT_APP_URL).replace(/\/+$/, "");
  const toolName = opts.toolName ?? DEFAULT_TOOL_NAME;
  const agentName = opts.agentName ?? DEFAULT_AGENT_NAME;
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

    const installed = tool.installed && agent.installed;
    const ready = installed && agent.hasTool && agent.runnable;

    return {
      checkedAt,
      reachable: true,
      installed,
      ready,
      tool,
      agent,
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
    };
  }
}
