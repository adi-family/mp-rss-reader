import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowUpDown,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flame,
  Inbox,
  LoaderCircle,
  Mail,
  MailOpen,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Feed {
  id: number;
  url: string;
  title: string;
  site_url: string;
  description: string;
  folder: string;
  icon_url: string;
  last_fetched_at: number;
  last_error: string;
  unread_count?: number;
  total_count?: number;
}

interface ItemSummary {
  id: number;
  feed_id: number;
  feed_title: string;
  feed_site_url: string;
  feed_icon_url: string;
  guid: string;
  title: string;
  link: string;
  author: string;
  summary: string;
  published_at: number;
  is_read: number;
  is_starred: number;
  rank_score: number | null;
  rank_category: string;
  rank_summary: string;
  rank_important: number;
  ranked_at: number | null;
}

interface ItemDetail extends ItemSummary {
  content_html: string;
  fetched_at: number;
}

interface Counts {
  all: number;
  unread: number;
  starred: number;
  important: number;
  unranked: number;
}

interface SupportingPartsStatus {
  checkedAt: number;
  reachable: boolean;
  error?: string;
  installed: boolean;
  ready: boolean;
  tool: {
    name: string;
    installed: boolean;
    id: string | null;
    project: string | null;
    runtime: string | null;
  };
  agent: {
    name: string;
    installed: boolean;
    id: string | null;
    project: string | null;
    runnable: boolean;
    running: boolean;
    hasTool: boolean;
    backendsCount: number;
  };
  helperReady?: boolean;
  helperTool?: {
    name: string;
    installed: boolean;
    id: string | null;
    project: string | null;
    runtime: string | null;
  };
  helper?: {
    name: string;
    installed: boolean;
    id: string | null;
    project: string | null;
    runnable: boolean;
    running: boolean;
    hasTool: boolean;
    backendsCount: number;
  };
}

type Scope =
  | { type: "all" }
  | { type: "unread" }
  | { type: "starred" }
  | { type: "important" }
  | { type: "folder"; folder: string }
  | { type: "feed"; feedId: number };

type Filter = "all" | "unread" | "starred" | "important";
type SortOrder = "newest" | "score";

function scoreBadgeClass(score: number, important: boolean): string {
  if (important || score >= 8) {
    return "bg-amber-500/15 text-amber-500 border-amber-500/30";
  }
  if (score >= 6) {
    return "bg-emerald-500/15 text-emerald-500 border-emerald-500/30";
  }
  return "bg-muted text-muted-foreground border-border";
}

function relativeTime(ms: number): string {
  if (!ms) return "";
  const diff = Math.max(0, Date.now() - ms);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function fullDate(ms: number): string {
  if (!ms) return "";
  return new Date(ms).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function initialFor(title: string): string {
  return (title.trim()[0] ?? "R").toUpperCase();
}

export default function RssReader() {
  const qc = useQueryClient();

  // Theme
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("adi.rss.theme");
    return saved ? saved === "dark" : true;
  });
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("adi.rss.theme", dark ? "dark" : "light");
  }, [dark]);

  // Navigation & filter state
  const [scope, setScope] = useState<Scope>({ type: "all" });
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<SortOrder>("newest");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [limit, setLimit] = useState(50);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rankingIds, setRankingIds] = useState<Set<number>>(() => new Set());
  const [mobilePane, setMobilePane] = useState<"feeds" | "list" | "article">("list");
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());

  // Modals & toast
  const [addOpen, setAddOpen] = useState(false);
  const [addUrl, setAddUrl] = useState("");
  const [addFolder, setAddFolder] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  const [editFeed, setEditFeed] = useState<Feed | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editFolder, setEditFolder] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [interestsDraft, setInterestsDraft] = useState("");
  const [autoSummarizeDraft, setAutoSummarizeDraft] = useState(false);
  const [autoSummarizeFromDraft, setAutoSummarizeFromDraft] = useState("");
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const [showAgentDrawer, setShowAgentDrawer] = useState(false);
  const [agentDrawerMounted, setAgentDrawerMounted] = useState(false);
  const [agentDrawerRun, setAgentDrawerRun] = useState<{ agent: string; runId: string } | null>(null);

  const openAgentDrawer = () => {
    setAgentDrawerMounted(true);
    setShowAgentDrawer(true);
  };

  const talkAboutArticleMutation = useMutation({
    mutationFn: async (itemId: number) => {
      const r = await api.items[":id"].chat.$post({ param: { id: String(itemId) } });
      const data = (await r.json()) as {
        started?: boolean;
        agent?: string;
        runId?: string;
        error?: string;
      };
      if (!r.ok || !data.started || !data.agent || !data.runId) {
        throw new Error(data.error ?? "Failed to start conversation");
      }
      return { agent: data.agent, runId: data.runId };
    },
    onSuccess: ({ agent, runId }) => {
      setAgentDrawerRun({ agent, runId });
      setAgentDrawerMounted(true);
      setShowAgentDrawer(true);
    },
    onError: (err) => showToast(err instanceof Error ? err.message : String(err), true),
  });

  // Refresh feeds/items/settings when the embedded ADI messenger finishes an agent run.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data && typeof event.data === "object" && event.data.type === "adi:embed:run-finished") {
        qc.invalidateQueries({ queryKey: ["items"] });
        qc.invalidateQueries({ queryKey: ["feeds"] });
        qc.invalidateQueries({ queryKey: ["settings"] });
        if (selectedId !== null) {
          qc.invalidateQueries({ queryKey: ["item", selectedId] });
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [qc, selectedId]);

  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const readerScrollRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput.trim()), 180);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Reset pagination when scope/filter/sort/query changes
  useEffect(() => {
    setLimit(50);
  }, [scope, filter, sort, debouncedQuery]);

  const effectiveFilter: Filter =
    scope.type === "unread"
      ? "unread"
      : scope.type === "starred"
        ? "starred"
        : scope.type === "important"
          ? "important"
          : filter;

  // Queries
  const feedsQuery = useQuery({
    queryKey: ["feeds"],
    queryFn: async () => {
      const r = await api.feeds.$get();
      if (!r.ok) throw new Error("Failed to load feeds");
      return (await r.json()) as { feeds: Feed[]; counts: Counts };
    },
  });

  const itemsQuery = useQuery({
    queryKey: ["items", scope, effectiveFilter, sort, debouncedQuery, limit],
    queryFn: async () => {
      const query: Record<string, string> = { limit: String(limit) };
      if (scope.type === "feed") query.feedId = String(scope.feedId);
      else if (scope.type === "folder") query.folder = scope.folder;
      if (effectiveFilter !== "all") query.filter = effectiveFilter;
      if (sort !== "newest") query.sort = sort;
      if (debouncedQuery) query.q = debouncedQuery;

      const r = await api.items.$get({ query });
      if (!r.ok) throw new Error("Failed to load items");
      return (await r.json()) as { items: ItemSummary[]; hasMore: boolean; counts: Counts };
    },
  });

  const itemDetailQuery = useQuery({
    queryKey: ["item", selectedId],
    enabled: selectedId !== null,
    refetchInterval: selectedId !== null && rankingIds.has(selectedId) ? 2500 : false,
    queryFn: async () => {
      const r = await api.items[":id"].$get({ param: { id: String(selectedId) } });
      if (!r.ok) throw new Error("Failed to load article");
      return (await r.json()) as { item: ItemDetail };
    },
  });

  const supportingPartsQuery = useQuery({
    queryKey: ["supporting-parts"],
    staleTime: 30_000,
    queryFn: async () => {
      const r = await api["supporting-parts"].$get();
      if (!r.ok) throw new Error("Failed to check supporting parts");
      return (await r.json()) as SupportingPartsStatus;
    },
  });

  const supporting = supportingPartsQuery.data ?? null;

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    staleTime: 60_000,
    queryFn: async () => {
      const r = await api.settings.$get();
      if (!r.ok) throw new Error("Failed to load settings");
      return (await r.json()) as {
        interests: string;
        autoSummarize: boolean;
        autoSummarizeFrom: string;
        updatedAt: number | null;
      };
    },
  });

  const saveSettingsMutation = useMutation({
    mutationFn: async (vars: {
      interests: string;
      autoSummarize: boolean;
      autoSummarizeFrom: string;
    }) => {
      const r = await api.settings.$put({ json: vars });
      if (!r.ok) throw new Error("Failed to save settings");
      return (await r.json()) as {
        interests: string;
        autoSummarize: boolean;
        autoSummarizeFrom: string;
        updatedAt: number | null;
      };
    },
    onSuccess: (data) => {
      qc.setQueryData(["settings"], data);
      setSettingsOpen(false);
      setSettingsError(null);
      showToast("Saved ranking settings");
    },
    onError: (err) => setSettingsError(err instanceof Error ? err.message : String(err)),
  });

  const feeds = feedsQuery.data?.feeds ?? [];
  const counts = itemsQuery.data?.counts ??
    feedsQuery.data?.counts ?? { all: 0, unread: 0, starred: 0, important: 0, unranked: 0 };
  const items = itemsQuery.data?.items ?? [];
  const hasMore = itemsQuery.data?.hasMore ?? false;
  const selectedItem = itemDetailQuery.data?.item ?? null;

  const { groupedFolders, topLevelFeeds, folderNames } = useMemo(() => {
    const map = new Map<string, Feed[]>();
    const ungrouped: Feed[] = [];
    for (const f of feeds) {
      if (!f.folder) {
        ungrouped.push(f);
        continue;
      }
      const list = map.get(f.folder) ?? [];
      list.push(f);
      map.set(f.folder, list);
    }
    const grouped: Array<[string, Feed[]]> = [];
    const singles: Feed[] = [];
    for (const [name, list] of map.entries()) {
      if (list.length > 1) grouped.push([name, list]);
      else if (list.length === 1) singles.push(list[0]!);
    }
    grouped.sort((a, b) => a[0].localeCompare(b[0]));
    const flat = [...singles, ...ungrouped].sort((a, b) => a.title.localeCompare(b.title));
    const names = [...map.keys()].sort((a, b) => a.localeCompare(b));
    return { groupedFolders: grouped, topLevelFeeds: flat, folderNames: names };
  }, [feeds]);

  const invalidateAll = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["feeds"] });
    void qc.invalidateQueries({ queryKey: ["items"] });
  }, [qc]);

  // Clear in-flight ranking indicator once the article's score lands
  useEffect(() => {
    if (selectedItem && selectedItem.rank_score !== null && rankingIds.has(selectedItem.id)) {
      setRankingIds((prev) => {
        if (!prev.has(selectedItem.id)) return prev;
        const next = new Set(prev);
        next.delete(selectedItem.id);
        return next;
      });
      invalidateAll();
    }
  }, [selectedItem, rankingIds, invalidateAll]);

  const triggerRankMutation = useMutation({
    mutationFn: async (id: number) => {
      const r = await api.items[":id"].rank.trigger.$post({
        param: { id: String(id) },
      });
      if (!r.ok) throw new Error("Failed to start ranking");
      return {
        id,
        data: (await r.json()) as { started: boolean; reason?: string; error?: string },
      };
    },
    onSuccess: ({ id, data }) => {
      if (!data.started && data.reason !== "already_running") {
        setRankingIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        if (data.error) showToast(`Ranking failed: ${data.error}`, true);
      }
    },
    onError: (_err, id) => {
      setRankingIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
  });

  // Mutations
  const stateMutation = useMutation({
    mutationFn: async (vars: { id: number; isRead?: boolean; isStarred?: boolean }) => {
      const r = await api.items[":id"].state.$post({
        param: { id: String(vars.id) },
        json: { isRead: vars.isRead, isStarred: vars.isStarred },
      });
      if (!r.ok) throw new Error("Failed to update item");
      return (await r.json()) as { item: ItemDetail; feeds: Feed[]; counts: Counts };
    },
    onSuccess: (data) => {
      qc.setQueryData(["feeds"], { feeds: data.feeds, counts: data.counts });
      qc.setQueryData(["item", data.item.id], { item: data.item });
      void qc.invalidateQueries({ queryKey: ["items"] });
    },
    onError: (err) => showToast(err instanceof Error ? err.message : String(err), true),
  });

  const selectArticle = useCallback(
    (item: ItemSummary) => {
      setSelectedId(item.id);
      setMobilePane("article");
      if (readerScrollRef.current) readerScrollRef.current.scrollTop = 0;
      if (!item.is_read) {
        stateMutation.mutate({ id: item.id, isRead: true });
      }
      const autoEnabled = Boolean(settingsQuery.data?.autoSummarize);
      const fromStr = settingsQuery.data?.autoSummarizeFrom ?? "";
      const fromMs = /^\d{4}-\d{2}-\d{2}$/.test(fromStr)
        ? Date.parse(`${fromStr}T00:00:00.000Z`)
        : null;
      const meetsDateCutoff = fromMs === null || !Number.isFinite(fromMs) || item.published_at >= fromMs;
      if (autoEnabled && meetsDateCutoff && item.rank_score === null && supporting?.ready && !rankingIds.has(item.id)) {
        setRankingIds((prev) => {
          const next = new Set(prev);
          next.add(item.id);
          return next;
        });
        triggerRankMutation.mutate(item.id);
      }
    },
    [
      stateMutation,
      settingsQuery.data?.autoSummarize,
      settingsQuery.data?.autoSummarizeFrom,
      supporting?.ready,
      rankingIds,
      triggerRankMutation,
    ],
  );

  const subscribeMutation = useMutation({
    mutationFn: async (vars: { url: string; folder: string }) => {
      const r = await api.feeds.$post({ json: { url: vars.url, folder: vars.folder } });
      const data = (await r.json()) as {
        error?: string;
        feed?: Feed;
        inserted?: number;
        alreadySubscribed?: boolean;
        feeds?: Feed[];
        counts?: Counts;
      };
      if (!r.ok) throw new Error(data.error ?? "Could not subscribe to feed");
      return data;
    },
    onSuccess: (data) => {
      if (data.feeds && data.counts) {
        qc.setQueryData(["feeds"], { feeds: data.feeds, counts: data.counts });
      }
      setAddOpen(false);
      setAddUrl("");
      setAddFolder("");
      setAddError(null);
      if (data.feed) {
        setScope({ type: "feed", feedId: data.feed.id });
        showToast(
          data.alreadySubscribed
            ? `Already subscribed to ${data.feed.title}`
            : `Subscribed to ${data.feed.title} (${data.inserted ?? 0} items)`,
        );
      }
      invalidateAll();
    },
    onError: (err) => setAddError(err instanceof Error ? err.message : String(err)),
  });

  const starterMutation = useMutation({
    mutationFn: async () => {
      const r = await api.feeds.starter.$post();
      if (!r.ok) throw new Error("Failed to add starter feeds");
      return (await r.json()) as { added: number; feeds: Feed[]; counts: Counts };
    },
    onSuccess: (data) => {
      qc.setQueryData(["feeds"], { feeds: data.feeds, counts: data.counts });
      showToast(`Added ${data.added} starter feed(s)`);
      invalidateAll();
    },
    onError: (err) => showToast(err instanceof Error ? err.message : String(err), true),
  });

  const refreshMutation = useMutation({
    mutationFn: async (feedId?: number) => {
      const r = await api.feeds.refresh.$post({ json: feedId ? { feedId } : {} });
      if (!r.ok) throw new Error("Refresh failed");
      return (await r.json()) as {
        results: Array<{ inserted: number; error?: string }>;
        feeds: Feed[];
        counts: Counts;
      };
    },
    onSuccess: (data) => {
      qc.setQueryData(["feeds"], { feeds: data.feeds, counts: data.counts });
      const newCount = data.results.reduce((s, x) => s + x.inserted, 0);
      const errCount = data.results.filter((x) => x.error).length;
      if (errCount > 0) showToast(`Refreshed: ${newCount} new · ${errCount} error(s)`, true);
      else showToast(newCount > 0 ? `Refreshed: ${newCount} new article(s)` : "All feeds up to date");
      invalidateAll();
    },
    onError: (err) => showToast(err instanceof Error ? err.message : String(err), true),
  });

  const updateFeedMutation = useMutation({
    mutationFn: async (vars: { id: number; title: string; folder: string }) => {
      const r = await api.feeds[":id"].$patch({
        param: { id: String(vars.id) },
        json: { title: vars.title, folder: vars.folder },
      });
      if (!r.ok) throw new Error("Failed to update feed");
      return (await r.json()) as { feeds: Feed[]; counts: Counts };
    },
    onSuccess: (data) => {
      qc.setQueryData(["feeds"], { feeds: data.feeds, counts: data.counts });
      setEditFeed(null);
      showToast("Feed updated");
      invalidateAll();
    },
    onError: (err) => setEditError(err instanceof Error ? err.message : String(err)),
  });

  const deleteFeedMutation = useMutation({
    mutationFn: async (id: number) => {
      const r = await api.feeds[":id"].$delete({ param: { id: String(id) } });
      if (!r.ok) throw new Error("Failed to unsubscribe");
      return { id, data: (await r.json()) as { feeds: Feed[]; counts: Counts } };
    },
    onSuccess: ({ id, data }) => {
      qc.setQueryData(["feeds"], { feeds: data.feeds, counts: data.counts });
      if (scope.type === "feed" && scope.feedId === id) setScope({ type: "all" });
      if (selectedItem?.feed_id === id) setSelectedId(null);
      setEditFeed(null);
      showToast("Unsubscribed");
      invalidateAll();
    },
    onError: (err) => setEditError(err instanceof Error ? err.message : String(err)),
  });

  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      const body: { feedId?: number; folder?: string } = {};
      if (scope.type === "feed") body.feedId = scope.feedId;
      else if (scope.type === "folder") body.folder = scope.folder;
      const r = await api.items["mark-all-read"].$post({ json: body });
      if (!r.ok) throw new Error("Failed to mark read");
      return (await r.json()) as { updated: number; feeds: Feed[]; counts: Counts };
    },
    onSuccess: (data) => {
      qc.setQueryData(["feeds"], { feeds: data.feeds, counts: data.counts });
      showToast(data.updated > 0 ? `Marked ${data.updated} item(s) read` : "Nothing unread");
      invalidateAll();
      if (selectedId !== null) void qc.invalidateQueries({ queryKey: ["item", selectedId] });
    },
    onError: (err) => showToast(err instanceof Error ? err.message : String(err), true),
  });

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      const typing =
        active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable);

      if (ev.key === "Escape") {
        if (showAgentDrawer) setShowAgentDrawer(false);
        else if (addOpen) setAddOpen(false);
        else if (editFeed) setEditFeed(null);
        else if (settingsOpen) setSettingsOpen(false);
        else if (active === searchRef.current) searchRef.current?.blur();
        return;
      }
      if (typing || showAgentDrawer || addOpen || editFeed || settingsOpen) return;

      if (ev.key === "/") {
        ev.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (ev.key === "a") {
        ev.preventDefault();
        setAddError(null);
        setAddOpen(true);
      } else if (ev.key === "r") {
        ev.preventDefault();
        refreshMutation.mutate(scope.type === "feed" ? scope.feedId : undefined);
      } else if (ev.key === "j" || ev.key === "ArrowDown") {
        if (items.length === 0) return;
        ev.preventDefault();
        const idx = items.findIndex((i) => i.id === selectedId);
        const next = items[Math.min(items.length - 1, idx + 1)];
        if (next) selectArticle(next);
      } else if (ev.key === "k" || ev.key === "ArrowUp") {
        if (items.length === 0) return;
        ev.preventDefault();
        const idx = items.findIndex((i) => i.id === selectedId);
        const prev = items[Math.max(0, idx <= 0 ? 0 : idx - 1)];
        if (prev) selectArticle(prev);
      } else if (ev.key === "m" && selectedItem) {
        ev.preventDefault();
        stateMutation.mutate({ id: selectedItem.id, isRead: !selectedItem.is_read });
      } else if (ev.key === "s" && selectedItem) {
        ev.preventDefault();
        stateMutation.mutate({ id: selectedItem.id, isStarred: !selectedItem.is_starred });
      } else if (ev.key === "o" && selectedItem?.link) {
        ev.preventDefault();
        window.open(selectedItem.link, "_blank", "noopener,noreferrer");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showAgentDrawer, addOpen, editFeed, settingsOpen, items, refreshMutation, scope, selectArticle, selectedId, selectedItem, stateMutation]);

  const listTitle = useMemo(() => {
    if (scope.type === "all") return "All items";
    if (scope.type === "unread") return "Unread";
    if (scope.type === "starred") return "Starred";
    if (scope.type === "important") return "Important";
    if (scope.type === "folder") return scope.folder;
    return feeds.find((f) => f.id === scope.feedId)?.title ?? "Feed";
  }, [feeds, scope]);

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!addUrl.trim()) return;
    setAddError(null);
    subscribeMutation.mutate({ url: addUrl.trim(), folder: addFolder.trim() });
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editFeed || !editTitle.trim()) return;
    setEditError(null);
    updateFeedMutation.mutate({ id: editFeed.id, title: editTitle.trim(), folder: editFolder.trim() });
  };

  const toggleFolder = (name: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const renderFeedRow = (f: Feed) => {
    const active = scope.type === "feed" && scope.feedId === f.id;
    return (
      <div key={f.id} className="group flex items-center">
        <button
          type="button"
          onClick={() => {
            setScope({ type: "feed", feedId: f.id });
            setMobilePane("list");
          }}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-2.5 md:px-2 md:py-1.5 text-left text-[14px] md:text-[13px] transition-colors",
            active
              ? "bg-accent text-foreground font-medium"
              : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          )}
        >
          {f.icon_url ? (
            <img
              src={f.icon_url}
              alt=""
              className="size-4 md:size-3.5 shrink-0 rounded-[3px] bg-muted object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
          ) : (
            <span className="grid size-4 md:size-3.5 shrink-0 place-items-center rounded-[3px] bg-accent text-[10px] md:text-[9px] font-semibold text-foreground">
              {initialFor(f.title)}
            </span>
          )}
          <span className="truncate flex-1">{f.title}</span>
          {f.last_error && (
            <span
              className="size-1.5 shrink-0 rounded-full bg-destructive"
              title={f.last_error}
            />
          )}
          {(f.unread_count ?? 0) > 0 && (
            <span className="rounded-full bg-foreground/5 px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
              {f.unread_count}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setEditFeed(f);
            setEditTitle(f.title);
            setEditFolder(f.folder);
            setEditError(null);
          }}
          title="Edit or unsubscribe"
          aria-label={`Edit ${f.title}`}
          className="rounded p-2 md:p-1 text-muted-foreground md:opacity-0 transition-opacity hover:bg-accent hover:text-foreground md:group-hover:opacity-100 focus:opacity-100"
        >
          <MoreHorizontal className="size-4 md:size-3.5" />
        </button>
      </div>
    );
  };

  const selectedIndex = useMemo(
    () => (selectedId === null ? -1 : items.findIndex((i) => i.id === selectedId)),
    [items, selectedId],
  );
  const prevItem = selectedIndex > 0 ? items[selectedIndex - 1] : null;
  const nextItem = selectedIndex >= 0 && selectedIndex < items.length - 1 ? items[selectedIndex + 1] : null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      {/* Top header */}
      <header className="flex h-12 md:h-11 shrink-0 items-center justify-between gap-2 border-b bg-secondary px-3 md:px-4">
        <div className="flex min-w-0 items-center gap-2">
          {/* Mobile navigation trigger */}
          {mobilePane === "article" ? (
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden -ml-1.5 gap-1 px-2"
              onClick={() => setMobilePane("list")}
            >
              <ArrowLeft className="size-4" />
              <span className="truncate max-w-[160px]">{listTitle}</span>
            </Button>
          ) : mobilePane === "feeds" ? (
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden -ml-1.5 gap-1.5 px-2"
              onClick={() => setMobilePane("list")}
            >
              <Rss className="size-4 text-primary" />
              <span className="font-semibold">Feeds</span>
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden -ml-1.5 gap-1.5 px-2"
              onClick={() => setMobilePane("feeds")}
              aria-label="Open feeds"
            >
              <Menu className="size-4" />
              <span className="font-semibold truncate max-w-[170px]">{listTitle}</span>
            </Button>
          )}

          {/* Desktop brand */}
          <div className="hidden md:flex items-center gap-2.5">
            <Rss className="size-4 text-primary" />
            <span className="text-sm font-semibold tracking-tight">RSS Reader</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              · {feeds.length} {feeds.length === 1 ? "feed" : "feeds"}
              {counts.unread > 0 ? ` · ${counts.unread} unread` : ""}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {supporting?.reachable && supporting.helper?.installed && (
            supporting.helper.runnable ? (
              <button
                type="button"
                onClick={openAgentDrawer}
                title={`Talk with ${supporting.helper.id ?? supporting.helper.name}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent cursor-pointer"
              >
                <MessageSquare className="size-3.5 text-primary" />
                <span className="hidden sm:inline">Talk with Agent</span>
              </button>
            ) : (
              <a
                href={`https://app.adi/settings/agents?agent=${encodeURIComponent(supporting.helper.id ?? supporting.helper.name)}`}
                target="_blank"
                rel="noopener noreferrer"
                title={`Attach an LLM backend to ${supporting.helper.name} in ADI Settings`}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-500 transition-colors hover:bg-accent"
              >
                <span className="size-1.5 rounded-full bg-amber-500" />
                Setup Helper
              </a>
            )
          )}
          {supporting?.reachable && supporting.installed && (
            <a
              href={`https://app.adi/settings/agents?agent=${encodeURIComponent(supporting.agent.id ?? supporting.agent.name)}`}
              target="_blank"
              rel="noopener noreferrer"
              title={[
                `Tool (${supporting.tool.name}): installed`,
                `Agent (${supporting.agent.name}): ${
                  !supporting.agent.hasTool
                    ? "installed (tool not attached)"
                    : supporting.agent.runnable
                      ? "ready"
                      : "installed (attach an LLM backend)"
                }`,
              ].join("\n")}
              className={cn(
                "hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-accent",
                supporting.ready
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-500",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  supporting.ready ? "bg-emerald-500" : "bg-amber-500",
                )}
              />
              {supporting.ready
                ? "Ranker ready"
                : !supporting.agent.hasTool
                  ? "Ranker tool unlinked"
                  : "Ranker needs LLM Backend"}
            </a>
          )}
          {mobilePane === "list" && (
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden size-8"
              disabled={refreshMutation.isPending}
              onClick={() =>
                refreshMutation.mutate(scope.type === "feed" ? scope.feedId : undefined)
              }
              aria-label="Refresh feeds"
            >
              <RefreshCw
                className={cn("size-4", refreshMutation.isPending && "animate-spin")}
              />
            </Button>
          )}
          {mobilePane === "feeds" && (
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden h-8 px-2.5 text-xs"
              onClick={() => setMobilePane("list")}
            >
              Done
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="relative size-8 md:size-7"
            onClick={() => {
              setInterestsDraft(settingsQuery.data?.interests ?? "");
              setAutoSummarizeDraft(Boolean(settingsQuery.data?.autoSummarize));
              setAutoSummarizeFromDraft(settingsQuery.data?.autoSummarizeFrom ?? "");
              setSettingsError(null);
              setSettingsOpen(true);
            }}
            title="Ranking settings & interests"
            aria-label="Settings"
          >
            <Settings className="size-4 md:size-3.5" />
            {(settingsQuery.data?.interests || settingsQuery.data?.autoSummarize) && (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 md:size-7"
            onClick={() => setDark((d) => !d)}
            title={dark ? "Switch to light mode" : "Switch to dark mode"}
            aria-label="Toggle theme"
          >
            {dark ? <Sun className="size-4 md:size-3.5" /> : <Moon className="size-4 md:size-3.5" />}
          </Button>
        </div>
      </header>

      {/* 3-pane desktop / single-pane drill-down mobile */}
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[248px_350px_1fr]">
        {/* Left Sidebar */}
        <aside
          className={cn(
            "min-h-0 flex-col bg-secondary md:flex md:border-r",
            mobilePane === "feeds" ? "flex" : "hidden",
          )}
        >
          <div className="flex items-center gap-1.5 border-b p-2.5">
            <Button
              size="sm"
              className="flex-1 gap-1.5"
              onClick={() => {
                setAddError(null);
                setAddOpen(true);
              }}
            >
              <Plus className="size-3.5" />
              Add feed
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-8"
              disabled={refreshMutation.isPending}
              onClick={() =>
                refreshMutation.mutate(scope.type === "feed" ? scope.feedId : undefined)
              }
              title="Refresh feeds (r)"
              aria-label="Refresh feeds"
            >
              <RefreshCw
                className={cn("size-3.5", refreshMutation.isPending && "animate-spin")}
              />
            </Button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {/* Smart views */}
            <div className="space-y-0.5">
              {(
                [
                  { id: "all", label: "All items", count: counts.all, icon: Inbox },
                  { id: "unread", label: "Unread", count: counts.unread, icon: Mail },
                  { id: "important", label: "Important", count: counts.important, icon: Flame },
                  { id: "starred", label: "Starred", count: counts.starred, icon: Star },
                ] as const
              ).map(({ id, label, count, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setScope({ type: id });
                    if (id === "all") setFilter("all");
                    setMobilePane("list");
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2.5 py-2.5 md:px-2 md:py-1.5 text-left text-[14px] md:text-[13px] transition-colors",
                    scope.type === id
                      ? "bg-accent font-medium text-foreground"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="flex-1 truncate">{label}</span>
                  <span className="rounded-full bg-foreground/5 px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                    {count}
                  </span>
                </button>
              ))}
            </div>

            {/* Feeds */}
            <div className="mt-4 flex items-center justify-between px-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              <span>Feeds</span>
              <span className="tabular-nums">{feeds.length}</span>
            </div>

            {feeds.length === 0 ? (
              <div className="px-2 py-2 text-xs leading-relaxed text-muted-foreground">
                <p>No feeds yet. Add any RSS/Atom URL or load starter feeds to explore.</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2.5 w-full gap-1.5"
                  disabled={starterMutation.isPending}
                  onClick={() => starterMutation.mutate()}
                >
                  <Sparkles className="size-3.5" />
                  {starterMutation.isPending ? "Loading…" : "Load starter feeds"}
                </Button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {groupedFolders.map(([folder, list]) => {
                  const collapsed = collapsedFolders.has(folder);
                  const unread = list.reduce((s, f) => s + (f.unread_count ?? 0), 0);
                  const active = scope.type === "folder" && scope.folder === folder;
                  return (
                    <div key={folder}>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => toggleFolder(folder)}
                          aria-label={`Toggle ${folder}`}
                          className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                          {collapsed ? (
                            <ChevronRight className="size-3" />
                          ) : (
                            <ChevronDown className="size-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setScope({ type: "folder", folder });
                            setMobilePane("list");
                          }}
                          className={cn(
                            "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2.5 md:px-1.5 md:py-1.5 text-left text-[14px] md:text-[13px] transition-colors",
                            active
                              ? "bg-accent font-medium text-foreground"
                              : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                          )}
                        >
                          <span className="flex-1 truncate">{folder}</span>
                          {unread > 0 && (
                            <span className="rounded-full bg-foreground/5 px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                              {unread}
                            </span>
                          )}
                        </button>
                      </div>
                      {!collapsed && (
                        <div className="pl-4 space-y-0.5">{list.map(renderFeedRow)}</div>
                      )}
                    </div>
                  );
                })}
                {topLevelFeeds.map(renderFeedRow)}
              </div>
            )}
          </div>

          {/* Supporting parts notice when agent/tool is not installed */}
          {supporting?.reachable && !supporting.installed && (
            <div className="border-t p-2.5 text-xs text-muted-foreground">
              <p className="font-medium text-foreground/85">AI features are not available</p>
              <p className="mt-0.5 leading-relaxed">
                Install{" "}
                {[!supporting.agent.installed && supporting.agent.name, !supporting.tool.installed && supporting.tool.name]
                  .filter(Boolean)
                  .join(" and ")}{" "}
                from{" "}
                <a
                  href="https://app.adi/marketplace/adi/rss-reader"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2"
                >
                  Marketplace
                </a>
                .
              </p>
            </div>
          )}
        </aside>

        {/* Middle Pane: Article List */}
        <section
          className={cn(
            "min-h-0 flex-col bg-background md:flex md:border-r",
            mobilePane === "list" ? "flex" : "hidden",
          )}
        >
          <div className="space-y-2 border-b p-3 md:p-2.5">
            <div className="hidden md:flex items-center justify-between gap-2">
              <h2 className="truncate text-sm font-semibold">{listTitle}</h2>
              <div className="flex items-center gap-1">
                <Button
                  variant={sort === "score" ? "secondary" : "ghost"}
                  size="sm"
                  className={cn(
                    "h-7 gap-1 px-2 text-xs",
                    sort === "score" ? "text-foreground" : "text-muted-foreground",
                  )}
                  onClick={() => setSort((s) => (s === "newest" ? "score" : "newest"))}
                  title={sort === "score" ? "Sorted by rank score (click for newest)" : "Sorted by newest (click for top ranked)"}
                >
                  <ArrowUpDown className="size-3" />
                  {sort === "score" ? "Top ranked" : "Newest"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                  disabled={markAllReadMutation.isPending}
                  onClick={() => markAllReadMutation.mutate()}
                  title="Mark all in view as read"
                >
                  <CheckCheck className="size-3.5" />
                  Mark read
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchRef}
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search… (/)"
                  className="h-9 md:h-7 w-full rounded-md border border-input bg-secondary/60 pr-2 pl-8 text-sm md:text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex flex-1 sm:flex-none rounded-md border bg-secondary p-0.5 text-xs md:text-[11px]">
                  {(["all", "unread", "starred"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        setFilter(f);
                        if (scope.type === "unread" || scope.type === "starred" || scope.type === "important") {
                          setScope({ type: f });
                        }
                      }}
                      className={cn(
                        "flex-1 sm:flex-none rounded px-2.5 py-1.5 md:px-2 md:py-1 capitalize transition-colors",
                        effectiveFilter === f
                          ? "bg-accent font-medium text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <Button
                  variant={sort === "score" ? "secondary" : "ghost"}
                  size="sm"
                  className="md:hidden h-8 gap-1 px-2 text-xs text-muted-foreground shrink-0"
                  onClick={() => setSort((s) => (s === "newest" ? "score" : "newest"))}
                  aria-label="Toggle sort order"
                >
                  <ArrowUpDown className="size-3.5" />
                  {sort === "score" ? "Top" : "New"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="md:hidden h-8 gap-1 px-2 text-xs text-muted-foreground shrink-0"
                  disabled={markAllReadMutation.isPending}
                  onClick={() => markAllReadMutation.mutate()}
                >
                  <CheckCheck className="size-3.5" />
                  Mark read
                </Button>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {items.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
                <p className="text-sm font-medium text-muted-foreground">
                  {feeds.length === 0 ? "Welcome to RSS Reader" : "No articles match"}
                </p>
                <p className="max-w-[30ch] text-xs leading-relaxed text-muted-foreground">
                  {feeds.length === 0
                    ? "Subscribe to blogs, newsletters, or news feeds to start reading."
                    : debouncedQuery
                      ? "Try a different search query or clear the filter."
                      : "You're all caught up here."}
                </p>
                {feeds.length === 0 && (
                  <Button
                    size="sm"
                    className="mt-2 gap-1.5"
                    disabled={starterMutation.isPending}
                    onClick={() => starterMutation.mutate()}
                  >
                    <Sparkles className="size-3.5" />
                    {starterMutation.isPending ? "Loading…" : "Load starter feeds"}
                  </Button>
                )}
              </div>
            ) : (
              <>
                {items.map((item) => {
                  const selected = item.id === selectedId;
                  const read = item.is_read === 1;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectArticle(item)}
                      className={cn(
                        "block w-full border-b px-3.5 py-3 text-left transition-colors",
                        selected ? "bg-accent" : "hover:bg-accent/50",
                      )}
                    >
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        {!read && (
                          <span className="size-1.5 shrink-0 rounded-full bg-primary" />
                        )}
                        <span className="flex-1 truncate font-medium text-foreground/75">
                          {item.feed_title}
                        </span>
                        {item.rank_score !== null && (
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                              scoreBadgeClass(item.rank_score, item.rank_important === 1),
                            )}
                            title={item.rank_category ? `${item.rank_category} · score ${item.rank_score}/10` : `Score ${item.rank_score}/10`}
                          >
                            {item.rank_important === 1 && <Flame className="size-2.5" />}
                            {item.rank_score}
                          </span>
                        )}
                        {item.is_starred === 1 && (
                          <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />
                        )}
                        <span className="shrink-0 tabular-nums">
                          {relativeTime(item.published_at)}
                        </span>
                      </div>
                      <div
                        className={cn(
                          "line-clamp-2 text-[13.5px] leading-snug",
                          read ? "font-normal text-muted-foreground" : "font-semibold text-foreground",
                        )}
                      >
                        {item.title}
                      </div>
                      {(item.rank_category || item.rank_summary || item.summary) && (
                        <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {item.rank_category && (
                            <span className="mr-1.5 inline-block rounded bg-foreground/5 px-1.5 py-0.5 text-[10px] font-medium text-foreground/80">
                              {item.rank_category}
                            </span>
                          )}
                          {item.rank_summary || item.summary}
                        </div>
                      )}
                    </button>
                  );
                })}
                {hasMore && (
                  <div className="flex justify-center p-3">
                    <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + 50)}>
                      Load more
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Right Pane: Reading View */}
        <section
          className={cn(
            "min-h-0 flex-col bg-background md:flex",
            mobilePane === "article" ? "flex" : "hidden",
          )}
        >
          {selectedItem ? (
            <>
              <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-3 md:px-5">
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1.5 px-2 text-muted-foreground"
                    onClick={() =>
                      stateMutation.mutate({
                        id: selectedItem.id,
                        isRead: !selectedItem.is_read,
                      })
                    }
                    title="Toggle read (m)"
                  >
                    {selectedItem.is_read ? (
                      <>
                        <Mail className="size-3.5" />
                        <span className="hidden sm:inline">Mark unread</span>
                      </>
                    ) : (
                      <>
                        <MailOpen className="size-3.5" />
                        <span className="hidden sm:inline">Mark read</span>
                      </>
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn(
                      "gap-1.5 px-2",
                      selectedItem.is_starred ? "text-amber-400" : "text-muted-foreground",
                    )}
                    onClick={() =>
                      stateMutation.mutate({
                        id: selectedItem.id,
                        isStarred: !selectedItem.is_starred,
                      })
                    }
                    title="Toggle star (s)"
                  >
                    <Star
                      className={cn(
                        "size-3.5",
                        selectedItem.is_starred && "fill-amber-400 text-amber-400",
                      )}
                    />
                    <span className="hidden sm:inline">
                      {selectedItem.is_starred ? "Starred" : "Star"}
                    </span>
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex md:hidden items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      disabled={!prevItem}
                      onClick={() => prevItem && selectArticle(prevItem)}
                      aria-label="Previous article"
                    >
                      <ChevronLeft className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      disabled={!nextItem}
                      onClick={() => nextItem && selectArticle(nextItem)}
                      aria-label="Next article"
                    >
                      <ChevronRight className="size-4" />
                    </Button>
                  </div>
                  {supporting?.reachable && supporting.helper?.installed && supporting.helper.runnable && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 px-2.5"
                      disabled={talkAboutArticleMutation.isPending}
                      onClick={() => talkAboutArticleMutation.mutate(selectedItem.id)}
                      title={`Start a conversation with ${supporting.helper.id ?? supporting.helper.name} about this article`}
                    >
                      {talkAboutArticleMutation.isPending ? (
                        <LoaderCircle className="size-3.5 animate-spin text-primary" />
                      ) : (
                        <MessageSquare className="size-3.5 text-primary" />
                      )}
                      <span className="hidden sm:inline">Talk about this article</span>
                      <span className="sm:hidden">Discuss</span>
                    </Button>
                  )}
                  {selectedItem.link && (
                    <Button variant="outline" size="sm" asChild className="gap-1.5 px-2.5">
                      <a
                        href={selectedItem.link}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="hidden sm:inline">Open original</span>
                        <span className="sm:hidden">Open</span>
                        <ExternalLink className="size-3.5" />
                      </a>
                    </Button>
                  )}
                </div>
              </div>

              <div
                ref={readerScrollRef}
                className="min-h-0 flex-1 overflow-y-auto px-4 py-5 pb-20 md:px-8 md:py-7"
              >
                <article className="mx-auto max-w-[70ch]">
                  <div className="mb-2.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-primary">{selectedItem.feed_title}</span>
                    {selectedItem.author && <span>· {selectedItem.author}</span>}
                    <span>· {fullDate(selectedItem.published_at)}</span>
                  </div>
                  <h1 className="mb-5 text-xl md:text-2xl font-semibold leading-tight tracking-tight">
                    {selectedItem.link ? (
                      <a
                        href={selectedItem.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline underline-offset-4"
                      >
                        {selectedItem.title}
                      </a>
                    ) : (
                      selectedItem.title
                    )}
                  </h1>
                  {selectedItem.rank_score !== null ? (
                    <div className="mb-5 rounded-lg border bg-secondary/50 p-3.5 text-xs">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold tabular-nums",
                            scoreBadgeClass(selectedItem.rank_score, selectedItem.rank_important === 1),
                          )}
                        >
                          {selectedItem.rank_important === 1 && <Flame className="size-3" />}
                          {selectedItem.rank_score}/10
                        </span>
                        {selectedItem.rank_important === 1 && (
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 font-medium text-amber-500">
                            Important
                          </span>
                        )}
                        {selectedItem.rank_category && (
                          <span className="rounded bg-foreground/5 px-2 py-0.5 font-medium text-foreground/80">
                            {selectedItem.rank_category}
                          </span>
                        )}
                      </div>
                      {selectedItem.rank_summary && (
                        <p className="leading-relaxed text-foreground/90">
                          {selectedItem.rank_summary}
                        </p>
                      )}
                    </div>
                  ) : (
                    rankingIds.has(selectedItem.id) && (
                      <div className="mb-5 flex items-center gap-2 rounded-lg border bg-secondary/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                        <LoaderCircle className="size-3.5 animate-spin text-primary" />
                        <span>Ranking article with {supporting?.agent.name ?? "rss-news-ranker"}…</span>
                      </div>
                    )
                  )}
                  <div
                    className="rss-prose"
                    dangerouslySetInnerHTML={{
                      __html:
                        selectedItem.content_html ||
                        (selectedItem.summary
                          ? `<p>${selectedItem.summary}</p>`
                          : `<p style="color:var(--muted-foreground)">No article body provided by feed. Open the original link to read.</p>`),
                    }}
                  />
                </article>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-8 text-center">
              <h3 className="text-sm font-semibold text-foreground/80">
                Select an article to read
              </h3>
              <p className="max-w-[36ch] text-xs leading-relaxed text-muted-foreground">
                Pick any story from the list, or navigate with keyboard shortcuts.
              </p>
              <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-left text-xs text-muted-foreground">
                {[
                  ["j", "Next article"],
                  ["k", "Previous article"],
                  ["m", "Toggle read"],
                  ["s", "Toggle star"],
                  ["o", "Open original"],
                  ["r", "Refresh feeds"],
                  ["/", "Search"],
                  ["a", "Add feed"],
                ].map(([key, desc]) => (
                  <div key={key} className="flex items-center gap-2">
                    <kbd className="inline-block min-w-5 rounded border bg-card px-1.5 py-0.5 text-center font-mono text-[11px] text-foreground">
                      {key}
                    </kbd>
                    <span>{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Add Feed Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddOpen(false);
          }}
        >
          <form
            onSubmit={handleAddSubmit}
            className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5 shadow-lg"
          >
            <h3 className="text-base font-semibold">Add feed</h3>
            <div className="space-y-1.5">
              <label htmlFor="rss-url" className="text-xs font-medium text-muted-foreground">
                Feed or website URL
              </label>
              <input
                id="rss-url"
                type="text"
                autoFocus
                required
                value={addUrl}
                onChange={(e) => setAddUrl(e.target.value)}
                placeholder="https://simonwillison.net or https://hnrss.org/frontpage"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
              <p className="text-[11.5px] text-muted-foreground">
                Supports RSS 2.0, Atom, RDF, JSON Feed, and automatic feed discovery.
              </p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="rss-folder" className="text-xs font-medium text-muted-foreground">
                Folder (optional)
              </label>
              <input
                id="rss-folder"
                type="text"
                list="rss-folders-list"
                value={addFolder}
                onChange={(e) => setAddFolder(e.target.value)}
                placeholder="e.g. Tech, Engineering, News"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            {addError && <p className="text-xs text-destructive">{addError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={subscribeMutation.isPending}>
                {subscribeMutation.isPending ? "Fetching…" : "Subscribe"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Feed Modal */}
      {editFeed && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditFeed(null);
          }}
        >
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5 shadow-lg"
          >
            <h3 className="text-base font-semibold">Edit feed</h3>
            <div className="space-y-1.5">
              <label htmlFor="edit-title" className="text-xs font-medium text-muted-foreground">
                Title
              </label>
              <input
                id="edit-title"
                type="text"
                autoFocus
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-folder" className="text-xs font-medium text-muted-foreground">
                Folder
              </label>
              <input
                id="edit-folder"
                type="text"
                list="rss-folders-list"
                value={editFolder}
                onChange={(e) => setEditFolder(e.target.value)}
                placeholder="Leave blank for ungrouped"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">Feed URL</div>
              <div className="break-all font-mono text-[11px] text-muted-foreground">
                {editFeed.url}
              </div>
            </div>
            {editError && <p className="text-xs text-destructive">{editError}</p>}
            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="gap-1.5"
                disabled={deleteFeedMutation.isPending}
                onClick={() => deleteFeedMutation.mutate(editFeed.id)}
              >
                <Trash2 className="size-3.5" />
                Unsubscribe
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setEditFeed(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={updateFeedMutation.isPending}>
                  Save
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}

      <datalist id="rss-folders-list">
        {folderNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* Settings Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveSettingsMutation.mutate({
                interests: interestsDraft,
                autoSummarize: autoSummarizeDraft,
                autoSummarizeFrom: autoSummarizeFromDraft,
              });
            }}
            className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5 shadow-lg"
          >
            <div>
              <h3 className="text-base font-semibold">Ranking settings</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Tell <span className="font-mono">rss-news-ranker</span> what topics you care about and what to downrank.
              </p>
            </div>

            {/* 1. Enable / disable automatic summarization & analysis */}
            <label
              htmlFor="rss-auto-summarize"
              className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2.5"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-foreground">
                  Automatic summarization &amp; analysis
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  Automatically summarize, categorize, and rank articles using{" "}
                  <span className="font-mono">rss-news-ranker</span>.
                </p>
              </div>
              <input
                id="rss-auto-summarize"
                type="checkbox"
                checked={autoSummarizeDraft}
                onChange={(e) => setAutoSummarizeDraft(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-primary cursor-pointer"
              />
            </label>

            {/* 2. Start date from which articles are automatically summarized & analyzed */}
            <div className={cn("space-y-1.5", !autoSummarizeDraft && "opacity-60")}>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="rss-auto-summarize-from"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Automatically summarize &amp; analyze articles from
                </label>
                {autoSummarizeFromDraft && (
                  <button
                    type="button"
                    onClick={() => setAutoSummarizeFromDraft("")}
                    className="text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-4 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                id="rss-auto-summarize-from"
                type="date"
                value={autoSummarizeFromDraft}
                onChange={(e) => setAutoSummarizeFromDraft(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Only articles published on or after this date will be automatically summarized and analyzed. Leave blank to include all dates.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="rss-interests" className="text-xs font-medium text-muted-foreground">
                  What are you interested in?
                </label>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {interestsDraft.length} / 4000
                </span>
              </div>
              <textarea
                id="rss-interests"
                rows={5}
                maxLength={4000}
                value={interestsDraft}
                onChange={(e) => setInterestsDraft(e.target.value)}
                placeholder={
                  "e.g. Rust, distributed systems, AI agents, local-first software, practical engineering postmortems.\nSkip: crypto hype, routine funding rounds, clickbait."
                }
                className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-relaxed focus:border-primary focus:outline-none"
              />
            </div>
            {settingsError && <p className="text-xs text-destructive">{settingsError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => setSettingsOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saveSettingsMutation.isPending}>
                {saveSettingsMutation.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Embedded ADI Messenger Drawer */}
      {agentDrawerMounted && (() => {
        const helperId = agentDrawerRun?.agent ?? supporting?.helper?.id ?? "rss-news-helper";
        const embedParams = new URLSearchParams({ agents: helperId });
        if (agentDrawerRun) {
          embedParams.set("run", agentDrawerRun.runId);
          embedParams.set("activeAgent", agentDrawerRun.agent);
        }
        const embedUrl = `https://app.adi/embed/messanger/full?${embedParams.toString()}`;
        const iframeKey = agentDrawerRun ? `${agentDrawerRun.agent}:${agentDrawerRun.runId}` : "default";
        return (
          <div
            className={cn(
              "fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs",
              !showAgentDrawer && "hidden",
            )}
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowAgentDrawer(false);
            }}
          >
            <div className="flex h-full w-full max-w-4xl flex-col border-l border-border bg-card shadow-2xl">
              <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <MessageSquare className="size-4 text-primary" />
                  <span>Talk with Agent</span>
                  <span className="font-normal text-muted-foreground">
                    · {helperId}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <a
                    href={embedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded p-1.5 text-muted-foreground hover:text-foreground"
                    title="Open in new tab"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowAgentDrawer(false)}
                    className="rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Close"
                    aria-label="Close agent chat"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>
              <iframe
                key={iframeKey}
                src={embedUrl}
                title="RSS News Helper Messenger"
                className="flex-1 w-full border-0 bg-background"
                allow="clipboard-read; clipboard-write; microphone"
              />
            </div>
          </div>
        );
      })()}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "pointer-events-none fixed bottom-4 left-4 z-50 rounded-md border bg-card px-3.5 py-2 text-xs shadow-md",
            toast.err ? "border-destructive/50 text-destructive" : "text-foreground",
          )}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
