// RSS Reader — 3-pane editorial feed reader UI.
// Sidebar (smart views, folders, feeds, OPML) · Article list (search, filters, refresh) · Reading pane.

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
  unread_count: number;
  total_count: number;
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
}

interface ItemDetail extends ItemSummary {
  content_html: string;
  fetched_at: number;
}

interface Counts {
  all: number;
  unread: number;
  starred: number;
}

interface Ctx {
  dashboard: string;
  api: {
    base: string;
    get<T = unknown>(path: string): Promise<T>;
    post<T = unknown>(path: string, body?: unknown): Promise<T>;
    patch<T = unknown>(path: string, body?: unknown): Promise<T>;
    delete<T = unknown>(path: string): Promise<T>;
  };
  root(): HTMLElement;
}

const STYLE = `
.rss-wrap {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 248px 360px 1fr;
  background: var(--bg);
  color: var(--ink);
  font-size: var(--fs-ui);
}
@media (max-width: 1080px) {
  .rss-wrap { grid-template-columns: 210px 300px 1fr; }
}
@media (max-width: 820px) {
  .rss-wrap { grid-template-columns: 1fr; grid-template-rows: auto 42vh 1fr; overflow-y: auto; }
  .rss-side { max-height: 220px; border-right: 0; border-bottom: 1px solid var(--line); }
  .rss-list { border-right: 0; border-bottom: 1px solid var(--line); }
}

/* Sidebar */
.rss-side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg-side);
  border-right: 1px solid var(--line);
}
.rss-side__top {
  padding: 12px;
  display: flex;
  gap: 6px;
  border-bottom: 1px solid var(--line);
}
.rss-side__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
}
.rss-side__foot {
  padding: 8px 10px;
  border-top: 1px solid var(--line);
  display: flex;
  gap: 6px;
  align-items: center;
}
.rss-section-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 8px 5px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ink-3);
}
.rss-nav-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--r);
  background: transparent;
  color: var(--ink-2);
  font: 500 13px/1.3 var(--sans);
  cursor: pointer;
  text-align: left;
}
.rss-nav-item:hover { background: var(--bg-hover); color: var(--ink); }
.rss-nav-item.is-active { background: var(--bg-active); color: var(--ink); }
.rss-nav-item__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rss-badge {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-3);
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: rgba(255,255,255,.05);
}
.rss-nav-item.is-active .rss-badge { color: var(--ink-2); }
.rss-feed-icon {
  width: 15px;
  height: 15px;
  border-radius: 3px;
  object-fit: contain;
  flex-shrink: 0;
  background: var(--bg-raise);
}
.rss-feed-fallback {
  width: 15px;
  height: 15px;
  border-radius: 3px;
  flex-shrink: 0;
  background: var(--bg-active);
  color: var(--ink-2);
  font-size: 10px;
  font-weight: 600;
  display: inline-grid;
  place-items: center;
}
.rss-err-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--err);
  flex-shrink: 0;
}
.rss-folder-head {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
}
.rss-folder-toggle {
  width: 20px;
  height: 20px;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  display: inline-grid;
  place-items: center;
  border-radius: var(--r-sm);
  padding: 0;
}
.rss-folder-toggle:hover { color: var(--ink); background: var(--bg-hover); }
.rss-folder-children { padding-left: 14px; }
.rss-feed-row {
  position: relative;
  display: flex;
  align-items: center;
}
.rss-feed-row .rss-feed-edit {
  opacity: 0;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  padding: 4px;
  border-radius: var(--r-sm);
  display: inline-grid;
  place-items: center;
}
.rss-feed-row:hover .rss-feed-edit,
.rss-feed-row:focus-within .rss-feed-edit { opacity: 1; }
.rss-feed-row .rss-feed-edit:hover { color: var(--ink); background: var(--bg-hover); }

/* Buttons & inputs */
.rss-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--r);
  border: 1px solid var(--line-strong);
  background: var(--bg-raise);
  color: var(--ink);
  font: 500 12.5px/1 var(--sans);
  cursor: pointer;
  white-space: nowrap;
}
.rss-btn:hover:not(:disabled) { background: var(--bg-active); }
.rss-btn:disabled { opacity: 0.5; cursor: default; }
.rss-btn--primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.rss-btn--primary:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}
.rss-btn--ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ink-2);
}
.rss-btn--ghost:hover:not(:disabled) { background: var(--bg-hover); color: var(--ink); }
.rss-btn--danger { color: var(--err); border-color: rgba(226,92,92,.3); }
.rss-btn--danger:hover:not(:disabled) { background: rgba(226,92,92,.12); }
.rss-btn--icon { width: 30px; padding: 0; }
.rss-input {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--r);
  border: 1px solid var(--line-strong);
  background: var(--bg);
  color: var(--ink);
  font: 400 13px/1 var(--sans);
  outline: none;
}
.rss-input:focus { border-color: var(--accent); }

/* Middle Pane: Article list */
.rss-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--line);
  background: var(--bg);
}
.rss-list__bar {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.rss-list__title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.rss-list__title {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rss-list__controls {
  display: flex;
  align-items: center;
  gap: 6px;
}
.rss-pills {
  display: inline-flex;
  background: var(--bg-side);
  border: 1px solid var(--line);
  border-radius: var(--r);
  padding: 2px;
  gap: 2px;
}
.rss-pill {
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font: 500 12px/1 var(--sans);
  padding: 5px 8px;
  border-radius: var(--r-sm);
  cursor: pointer;
}
.rss-pill:hover { color: var(--ink-2); }
.rss-pill.is-active { background: var(--bg-active); color: var(--ink); }
.rss-list__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.rss-item {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  border-bottom: 1px solid var(--line);
  background: transparent;
  color: var(--ink);
  padding: 12px 14px;
  cursor: pointer;
  font-family: var(--sans);
}
.rss-item:hover { background: var(--bg-hover); }
.rss-item.is-selected { background: var(--bg-active); }
.rss-item__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-3);
  margin-bottom: 4px;
}
.rss-item__unread-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
}
.rss-item__feed {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink-2);
}
.rss-item__time { font-variant-numeric: tabular-nums; flex-shrink: 0; }
.rss-item__star { color: var(--warn); font-size: 12px; flex-shrink: 0; }
.rss-item__title {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--ink);
  margin-bottom: 4px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.rss-item.is-read .rss-item__title { font-weight: 450; color: var(--ink-2); }
.rss-item__summary {
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--ink-3);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.rss-list__more {
  padding: 12px;
  display: flex;
  justify-content: center;
}

/* Right Pane: Reading view */
.rss-reader {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg);
}
.rss-reader__bar {
  height: 46px;
  flex-shrink: 0;
  padding: 0 20px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.rss-reader__bar-left, .rss-reader__bar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.rss-reader__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 28px 36px 80px;
}
.rss-article {
  max-width: 70ch;
  margin: 0 auto;
}
.rss-article__kicker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink-3);
  margin-bottom: 10px;
}
.rss-article__feed { color: var(--accent); font-weight: 500; }
.rss-article__title {
  margin: 0 0 18px;
  font-size: 24px;
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.015em;
  color: var(--ink);
}
.rss-article__title a { color: inherit; text-decoration: none; }
.rss-article__title a:hover { text-decoration: underline; text-underline-offset: 4px; }
.rss-prose {
  font-size: 15px;
  line-height: 1.72;
  color: var(--ink);
  word-wrap: break-word;
}
.rss-prose p { margin: 0 0 1.1em; }
.rss-prose h1, .rss-prose h2, .rss-prose h3, .rss-prose h4 {
  margin: 1.5em 0 0.6em;
  line-height: 1.3;
  color: var(--ink);
}
.rss-prose h1 { font-size: 1.35em; }
.rss-prose h2 { font-size: 1.2em; }
.rss-prose h3 { font-size: 1.05em; }
.rss-prose a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
.rss-prose a:hover { color: var(--accent-hover); }
.rss-prose img, .rss-prose video {
  max-width: 100%;
  height: auto;
  border-radius: var(--r);
  margin: 12px 0;
  display: block;
}
.rss-prose figure { margin: 16px 0; }
.rss-prose figcaption { font-size: 12.5px; color: var(--ink-3); margin-top: 6px; }
.rss-prose blockquote {
  margin: 16px 0;
  padding: 2px 0 2px 16px;
  border-left: 2px solid var(--line-strong);
  color: var(--ink-2);
}
.rss-prose pre {
  background: var(--bg-side);
  border: 1px solid var(--line);
  border-radius: var(--r);
  padding: 12px 14px;
  overflow-x: auto;
  font-family: var(--mono);
  font-size: 13px;
  line-height: 1.55;
  color: var(--code);
}
.rss-prose code {
  font-family: var(--mono);
  font-size: 0.9em;
  background: var(--bg-raise);
  padding: 1px 5px;
  border-radius: var(--r-sm);
  color: var(--code);
}
.rss-prose pre code { background: none; padding: 0; }
.rss-prose ul, .rss-prose ol { padding-left: 22px; margin: 0 0 1.1em; }
.rss-prose li { margin-bottom: 0.35em; }
.rss-prose hr { border: 0; border-top: 1px solid var(--line); margin: 24px 0; }
.rss-prose table { border-collapse: collapse; width: 100%; margin: 16px 0; font-size: 13.5px; }
.rss-prose th, .rss-prose td { border: 1px solid var(--line); padding: 6px 10px; text-align: left; }
.rss-prose th { background: var(--bg-side); }

/* Empty states */
.rss-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 32px;
  color: var(--ink-3);
  gap: 10px;
}
.rss-empty h3 { margin: 0; font-size: 15px; font-weight: 600; color: var(--ink-2); }
.rss-empty p { margin: 0; font-size: 13px; max-width: 38ch; line-height: 1.5; }
.rss-shortcuts {
  margin-top: 10px;
  display: grid;
  grid-template-columns: repeat(2, auto);
  gap: 6px 18px;
  font-size: 12px;
  text-align: left;
  color: var(--ink-3);
}
.rss-kbd {
  display: inline-block;
  min-width: 20px;
  text-align: center;
  padding: 1px 5px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line-strong);
  background: var(--bg-raise);
  color: var(--ink-2);
  font-family: var(--mono);
  font-size: 11px;
  margin-right: 6px;
}

/* Modal & toast */
.rss-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.58);
  display: grid;
  place-items: center;
  padding: 16px;
}
.rss-modal-backdrop[hidden] { display: none; }
.rss-modal {
  width: 100%;
  max-width: 440px;
  background: var(--bg-raise);
  border: 1px solid var(--line-strong);
  border-radius: var(--r-lg);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.rss-modal h3 { margin: 0; font-size: 15px; font-weight: 600; color: var(--ink); }
.rss-field { display: flex; flex-direction: column; gap: 5px; }
.rss-field label { font-size: 12px; color: var(--ink-2); font-weight: 500; }
.rss-field__hint { font-size: 11.5px; color: var(--ink-3); }
.rss-modal__actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.rss-modal__error { font-size: 12.5px; color: var(--err); }
.rss-toast {
  position: fixed;
  left: 18px;
  bottom: 16px;
  z-index: 1100;
  padding: 8px 14px;
  border-radius: var(--r);
  border: 1px solid var(--line-strong);
  background: var(--bg-raise);
  color: var(--ink);
  font-size: 12.5px;
  pointer-events: none;
  opacity: 0;
  transform: translateY(6px);
  transition: opacity 140ms ease, transform 140ms ease;
}
.rss-toast.is-open { opacity: 1; transform: translateY(0); }
.rss-toast.is-err { border-color: rgba(226,92,92,.45); color: var(--err); }
`;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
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
  const ch = title.trim()[0];
  return ch ? ch.toUpperCase() : "R";
}

export default async function mount(ctx: Ctx) {
  const styleEl = document.createElement("style");
  styleEl.textContent = STYLE;
  document.head.append(styleEl);

  const root = ctx.root();
  root.innerHTML = `
    <div class="rss-wrap">
      <aside class="rss-side" aria-label="Feeds">
        <div class="rss-side__top">
          <button class="rss-btn rss-btn--primary" type="button" data-add-feed style="flex:1">+ Add feed</button>
          <button class="rss-btn rss-btn--icon" type="button" data-refresh-all title="Refresh all feeds (r)" aria-label="Refresh all feeds">
            <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
          </button>
        </div>
        <div class="rss-side__scroll" data-side-list></div>
        <div class="rss-side__foot">
          <button class="rss-btn rss-btn--ghost" type="button" data-import-opml style="flex:1;font-size:12px">Import OPML</button>
          <a class="rss-btn rss-btn--ghost" href="/api/opml" download="rss-subscriptions.opml" style="flex:1;font-size:12px;text-decoration:none">Export OPML</a>
          <input type="file" accept=".opml,.xml,text/xml,application/xml" data-opml-input hidden />
        </div>
      </aside>

      <section class="rss-list" aria-label="Articles">
        <div class="rss-list__bar">
          <div class="rss-list__title-row">
            <div class="rss-list__title" data-list-title>All items</div>
            <button class="rss-btn rss-btn--ghost" type="button" data-mark-all-read title="Mark all in view as read" style="height:26px;font-size:12px;padding:0 8px">Mark read</button>
          </div>
          <div class="rss-list__controls">
            <input class="rss-input" type="search" placeholder="Search articles… (/)" data-search style="height:28px" />
            <div class="rss-pills" role="tablist" aria-label="Filter">
              <button class="rss-pill is-active" type="button" data-filter="all">All</button>
              <button class="rss-pill" type="button" data-filter="unread">Unread</button>
              <button class="rss-pill" type="button" data-filter="starred">Starred</button>
            </div>
          </div>
        </div>
        <div class="rss-list__scroll" data-item-list></div>
      </section>

      <section class="rss-reader" aria-label="Article">
        <div class="rss-reader__bar" data-reader-bar hidden>
          <div class="rss-reader__bar-left">
            <button class="rss-btn rss-btn--ghost" type="button" data-toggle-read title="Toggle read (m)"></button>
            <button class="rss-btn rss-btn--ghost" type="button" data-toggle-star title="Toggle star (s)"></button>
          </div>
          <div class="rss-reader__bar-right">
            <a class="rss-btn" target="_blank" rel="noopener noreferrer" data-open-original style="text-decoration:none">Open original ↗</a>
          </div>
        </div>
        <div class="rss-reader__scroll" data-reader-body></div>
      </section>
    </div>

    <div class="rss-modal-backdrop" data-add-modal hidden>
      <form class="rss-modal" data-add-form>
        <h3>Add feed</h3>
        <div class="rss-field">
          <label for="rss-url-input">Feed or website URL</label>
          <input id="rss-url-input" class="rss-input" type="text" name="url" placeholder="https://simonwillison.net or https://hnrss.org/frontpage" required />
          <div class="rss-field__hint">Supports RSS 2.0, Atom, RDF, JSON Feed, and automatic feed discovery from site URLs.</div>
        </div>
        <div class="rss-field">
          <label for="rss-folder-input">Folder (optional)</label>
          <input id="rss-folder-input" class="rss-input" type="text" name="folder" list="rss-folders-datalist" placeholder="e.g. Tech, Engineering, News" />
          <datalist id="rss-folders-datalist"></datalist>
        </div>
        <div class="rss-modal__error" data-add-error hidden></div>
        <div class="rss-modal__actions">
          <button class="rss-btn rss-btn--ghost" type="button" data-close-modal>Cancel</button>
          <button class="rss-btn rss-btn--primary" type="submit" data-add-submit>Subscribe</button>
        </div>
      </form>
    </div>

    <div class="rss-modal-backdrop" data-edit-modal hidden>
      <form class="rss-modal" data-edit-form>
        <h3>Edit feed</h3>
        <input type="hidden" name="id" />
        <div class="rss-field">
          <label for="rss-edit-title">Title</label>
          <input id="rss-edit-title" class="rss-input" type="text" name="title" required />
        </div>
        <div class="rss-field">
          <label for="rss-edit-folder">Folder</label>
          <input id="rss-edit-folder" class="rss-input" type="text" name="folder" list="rss-folders-datalist" placeholder="Leave blank for ungrouped" />
        </div>
        <div class="rss-field">
          <label>Feed URL</label>
          <div data-edit-url style="font-family:var(--mono);font-size:11.5px;color:var(--ink-3);word-break:break-all"></div>
        </div>
        <div class="rss-modal__error" data-edit-error hidden></div>
        <div class="rss-modal__actions" style="justify-content:space-between">
          <button class="rss-btn rss-btn--danger" type="button" data-delete-feed>Unsubscribe</button>
          <div style="display:flex;gap:8px">
            <button class="rss-btn rss-btn--ghost" type="button" data-close-modal>Cancel</button>
            <button class="rss-btn rss-btn--primary" type="submit">Save</button>
          </div>
        </div>
      </form>
    </div>

    <div class="rss-toast" data-toast role="status" aria-live="polite"></div>
  `;

  // DOM refs
  const sideList = root.querySelector<HTMLElement>("[data-side-list]")!;
  const itemList = root.querySelector<HTMLElement>("[data-item-list]")!;
  const listTitle = root.querySelector<HTMLElement>("[data-list-title]")!;
  const searchInput = root.querySelector<HTMLInputElement>("[data-search]")!;
  const readerBar = root.querySelector<HTMLElement>("[data-reader-bar]")!;
  const readerBody = root.querySelector<HTMLElement>("[data-reader-body]")!;
  const toggleReadBtn = root.querySelector<HTMLButtonElement>("[data-toggle-read]")!;
  const toggleStarBtn = root.querySelector<HTMLButtonElement>("[data-toggle-star]")!;
  const openOrigLink = root.querySelector<HTMLAnchorElement>("[data-open-original]")!;
  const refreshAllBtn = root.querySelector<HTMLButtonElement>("[data-refresh-all]")!;
  const markAllBtn = root.querySelector<HTMLButtonElement>("[data-mark-all-read]")!;
  const addModal = root.querySelector<HTMLElement>("[data-add-modal]")!;
  const addForm = root.querySelector<HTMLFormElement>("[data-add-form]")!;
  const addError = root.querySelector<HTMLElement>("[data-add-error]")!;
  const addSubmit = root.querySelector<HTMLButtonElement>("[data-add-submit]")!;
  const editModal = root.querySelector<HTMLElement>("[data-edit-modal]")!;
  const editForm = root.querySelector<HTMLFormElement>("[data-edit-form]")!;
  const editError = root.querySelector<HTMLElement>("[data-edit-error]")!;
  const editUrl = root.querySelector<HTMLElement>("[data-edit-url]")!;
  const foldersDatalist = root.querySelector<HTMLDataListElement>("#rss-folders-datalist")!;
  const opmlInput = root.querySelector<HTMLInputElement>("[data-opml-input]")!;
  const toastEl = root.querySelector<HTMLElement>("[data-toast]")!;

  // State
  let feeds: Feed[] = [];
  let counts: Counts = { all: 0, unread: 0, starred: 0 };
  let items: ItemSummary[] = [];
  let hasMore = false;
  let scope: { type: "all" } | { type: "unread" } | { type: "starred" } | { type: "folder"; folder: string } | { type: "feed"; feedId: number } = { type: "all" };
  let filter: "all" | "unread" | "starred" = "all";
  let query = "";
  let selectedId: number | null = null;
  let selectedDetail: ItemDetail | null = null;
  let busyRefresh = false;
  const collapsedFolders = new Set<string>();
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  function toast(msg: string, isErr = false) {
    toastEl.textContent = msg;
    toastEl.classList.toggle("is-err", isErr);
    toastEl.classList.add("is-open");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-open"), 3200);
  }

  function updateFolderDatalist() {
    const folders = [...new Set(feeds.map((f) => f.folder).filter(Boolean))].sort();
    foldersDatalist.innerHTML = folders.map((f) => `<option value="${esc(f)}"></option>`).join("");
  }

  function renderSidebar() {
    updateFolderDatalist();
    const isSmart = (t: string) => scope.type === t;

    const smartHtml = `
      <button class="rss-nav-item ${isSmart("all") ? "is-active" : ""}" type="button" data-scope="all">
        <span class="rss-nav-item__label">All items</span>
        <span class="rss-badge">${counts.all}</span>
      </button>
      <button class="rss-nav-item ${isSmart("unread") ? "is-active" : ""}" type="button" data-scope="unread">
        <span class="rss-nav-item__label">Unread</span>
        <span class="rss-badge">${counts.unread}</span>
      </button>
      <button class="rss-nav-item ${isSmart("starred") ? "is-active" : ""}" type="button" data-scope="starred">
        <span class="rss-nav-item__label">Starred</span>
        <span class="rss-badge">${counts.starred}</span>
      </button>
    `;

    const ungrouped = feeds.filter((f) => !f.folder);
    const byFolder = new Map<string, Feed[]>();
    for (const f of feeds) {
      if (!f.folder) continue;
      const list = byFolder.get(f.folder) ?? [];
      list.push(f);
      byFolder.set(f.folder, list);
    }

    const renderFeedRow = (f: Feed) => {
      const active = scope.type === "feed" && scope.feedId === f.id;
      const iconHtml = f.icon_url
        ? `<img class="rss-feed-icon" src="${esc(f.icon_url)}" alt="" onerror="this.style.display='none'" />`
        : `<span class="rss-feed-fallback">${esc(initialFor(f.title))}</span>`;
      const errDot = f.last_error ? `<span class="rss-err-dot" title="${esc(f.last_error)}"></span>` : "";
      const badge = f.unread_count > 0 ? `<span class="rss-badge">${f.unread_count}</span>` : "";
      return `
        <div class="rss-feed-row">
          <button class="rss-nav-item ${active ? "is-active" : ""}" type="button" data-feed-id="${f.id}">
            ${iconHtml}
            <span class="rss-nav-item__label">${esc(f.title)}</span>
            ${errDot}
            ${badge}
          </button>
          <button class="rss-feed-edit" type="button" data-edit-feed="${f.id}" title="Edit or unsubscribe" aria-label="Edit ${esc(f.title)}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
          </button>
        </div>
      `;
    };

    let feedsHtml = `<div class="rss-section-label"><span>Feeds</span><span>${feeds.length}</span></div>`;
    if (feeds.length === 0) {
      feedsHtml += `
        <div style="padding:10px 8px;font-size:12.5px;color:var(--ink-3);line-height:1.5">
          No feeds yet. Add any RSS/Atom URL or load starter feeds to explore.
          <div style="margin-top:8px">
            <button class="rss-btn" type="button" data-load-starter style="width:100%">Load starter feeds</button>
          </div>
        </div>
      `;
    } else {
      for (const [folder, list] of [...byFolder.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const unread = list.reduce((sum, f) => sum + (f.unread_count || 0), 0);
        const collapsed = collapsedFolders.has(folder);
        const active = scope.type === "folder" && scope.folder === folder;
        feedsHtml += `
          <div class="rss-folder-head">
            <button class="rss-folder-toggle" type="button" data-toggle-folder="${esc(folder)}" aria-label="Toggle folder">
              ${collapsed ? "▸" : "▾"}
            </button>
            <button class="rss-nav-item ${active ? "is-active" : ""}" type="button" data-folder="${esc(folder)}" style="padding-left:4px">
              <span class="rss-nav-item__label">${esc(folder)}</span>
              ${unread > 0 ? `<span class="rss-badge">${unread}</span>` : ""}
            </button>
          </div>
          ${collapsed ? "" : `<div class="rss-folder-children">${list.map(renderFeedRow).join("")}</div>`}
        `;
      }
      feedsHtml += ungrouped.map(renderFeedRow).join("");
    }

    sideList.innerHTML = smartHtml + feedsHtml;
  }

  function currentListTitle(): string {
    if (scope.type === "all") return "All items";
    if (scope.type === "unread") return "Unread";
    if (scope.type === "starred") return "Starred";
    if (scope.type === "folder") return scope.folder;
    const f = feeds.find((x) => x.id === scope.feedId);
    return f ? f.title : "Feed";
  }

  function renderFilterPills() {
    const pills = root.querySelectorAll<HTMLButtonElement>("[data-filter]");
    const effective = scope.type === "unread" ? "unread" : scope.type === "starred" ? "starred" : filter;
    pills.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.filter === effective);
    });
  }

  function renderItems() {
    listTitle.textContent = currentListTitle();
    renderFilterPills();

    if (items.length === 0) {
      itemList.innerHTML = `
        <div class="rss-empty">
          <h3>${feeds.length === 0 ? "Welcome to RSS Reader" : "No articles match"}</h3>
          <p>${
            feeds.length === 0
              ? "Subscribe to your favorite blogs, newsletters, or news feeds to start reading."
              : query
                ? "Try a different search query or clear the filter."
                : "You're all caught up here."
          }</p>
          ${
            feeds.length === 0
              ? `<button class="rss-btn rss-btn--primary" type="button" data-load-starter>Load starter feeds</button>`
              : ""
          }
        </div>
      `;
      return;
    }

    const rowsHtml = items
      .map((item) => {
        const selected = item.id === selectedId;
        const read = item.is_read === 1;
        return `
          <button class="rss-item ${selected ? "is-selected" : ""} ${read ? "is-read" : ""}" type="button" data-item-id="${item.id}">
            <div class="rss-item__meta">
              ${read ? "" : `<span class="rss-item__unread-dot" aria-label="Unread"></span>`}
              <span class="rss-item__feed">${esc(item.feed_title)}</span>
              ${item.is_starred ? `<span class="rss-item__star" title="Starred">★</span>` : ""}
              <span class="rss-item__time">${esc(relativeTime(item.published_at))}</span>
            </div>
            <div class="rss-item__title">${esc(item.title)}</div>
            ${item.summary ? `<div class="rss-item__summary">${esc(item.summary)}</div>` : ""}
          </button>
        `;
      })
      .join("");

    const moreHtml = hasMore
      ? `<div class="rss-list__more"><button class="rss-btn" type="button" data-load-more>Load more</button></div>`
      : "";
    itemList.innerHTML = rowsHtml + moreHtml;
  }

  function renderReader() {
    if (!selectedDetail) {
      readerBar.hidden = true;
      readerBody.innerHTML = `
        <div class="rss-empty" style="height:100%">
          <h3>Select an article to read</h3>
          <p>Pick any story from the list, or navigate with keyboard shortcuts.</p>
          <div class="rss-shortcuts">
            <div><span class="rss-kbd">j</span>Next article</div>
            <div><span class="rss-kbd">k</span>Previous article</div>
            <div><span class="rss-kbd">m</span>Toggle read</div>
            <div><span class="rss-kbd">s</span>Toggle star</div>
            <div><span class="rss-kbd">o</span>Open original</div>
            <div><span class="rss-kbd">r</span>Refresh feeds</div>
            <div><span class="rss-kbd">/</span>Search</div>
            <div><span class="rss-kbd">a</span>Add feed</div>
          </div>
        </div>
      `;
      return;
    }

    const item = selectedDetail;
    readerBar.hidden = false;
    toggleReadBtn.textContent = item.is_read ? "Mark unread" : "Mark read";
    toggleStarBtn.textContent = item.is_starred ? "★ Starred" : "☆ Star";
    toggleStarBtn.style.color = item.is_starred ? "var(--warn)" : "";
    if (item.link) {
      openOrigLink.href = item.link;
      openOrigLink.hidden = false;
    } else {
      openOrigLink.hidden = true;
    }

    const titleHtml = item.link
      ? `<a href="${esc(item.link)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`
      : esc(item.title);
    const bodyHtml = item.content_html || (item.summary ? `<p>${esc(item.summary)}</p>` : `<p style="color:var(--ink-3)">No article body provided by feed. Open the original link to read.</p>`);

    readerBody.innerHTML = `
      <article class="rss-article">
        <div class="rss-article__kicker">
          <span class="rss-article__feed">${esc(item.feed_title)}</span>
          ${item.author ? `<span>· ${esc(item.author)}</span>` : ""}
          <span>· ${esc(fullDate(item.published_at))}</span>
        </div>
        <h1 class="rss-article__title">${titleHtml}</h1>
        <div class="rss-prose">${bodyHtml}</div>
      </article>
    `;
    readerBody.scrollTop = 0;
  }

  async function loadFeeds() {
    const res = await ctx.api.get<{ feeds: Feed[]; counts: Counts }>("/feeds");
    feeds = res.feeds;
    counts = res.counts;
    renderSidebar();
  }

  async function loadItems(append = false) {
    const params = new URLSearchParams();
    if (scope.type === "feed") params.set("feedId", String(scope.feedId));
    else if (scope.type === "folder") params.set("folder", scope.folder);

    const effectiveFilter = scope.type === "unread" ? "unread" : scope.type === "starred" ? "starred" : filter;
    if (effectiveFilter !== "all") params.set("filter", effectiveFilter);
    if (query.trim()) params.set("q", query.trim());
    params.set("limit", "50");
    if (append) params.set("offset", String(items.length));

    const res = await ctx.api.get<{ items: ItemSummary[]; hasMore: boolean; counts: Counts }>(`/items?${params}`);
    items = append ? [...items, ...res.items] : res.items;
    hasMore = res.hasMore;
    counts = res.counts;
    renderSidebar();
    renderItems();
  }

  async function selectItem(id: number) {
    selectedId = id;
    renderItems();
    try {
      const res = await ctx.api.get<{ item: ItemDetail }>(`/item/${id}`);
      selectedDetail = res.item;
      renderReader();

      if (!selectedDetail.is_read) {
        const updated = await ctx.api.post<{ item: ItemDetail; feeds: Feed[]; counts: Counts }>("/items-state", {
          id,
          isRead: true,
        });
        selectedDetail = updated.item;
        feeds = updated.feeds;
        counts = updated.counts;
        const idx = items.findIndex((i) => i.id === id);
        if (idx >= 0) items[idx] = { ...items[idx]!, is_read: 1 };
        renderSidebar();
        renderItems();
        renderReader();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function toggleRead() {
    if (!selectedDetail) return;
    const nextRead = !selectedDetail.is_read;
    const res = await ctx.api.post<{ item: ItemDetail; feeds: Feed[]; counts: Counts }>("/items-state", {
      id: selectedDetail.id,
      isRead: nextRead,
    });
    selectedDetail = res.item;
    feeds = res.feeds;
    counts = res.counts;
    const idx = items.findIndex((i) => i.id === res.item.id);
    if (idx >= 0) items[idx] = { ...items[idx]!, is_read: res.item.is_read };
    renderSidebar();
    renderItems();
    renderReader();
  }

  async function toggleStar() {
    if (!selectedDetail) return;
    const nextStar = !selectedDetail.is_starred;
    const res = await ctx.api.post<{ item: ItemDetail; feeds: Feed[]; counts: Counts }>("/items-state", {
      id: selectedDetail.id,
      isStarred: nextStar,
    });
    selectedDetail = res.item;
    feeds = res.feeds;
    counts = res.counts;
    const idx = items.findIndex((i) => i.id === res.item.id);
    if (idx >= 0) items[idx] = { ...items[idx]!, is_starred: res.item.is_starred };
    renderSidebar();
    renderItems();
    renderReader();
  }

  async function refreshFeeds(feedId?: number) {
    if (busyRefresh) return;
    busyRefresh = true;
    refreshAllBtn.disabled = true;
    toast(feedId ? "Refreshing feed…" : "Refreshing feeds…");
    try {
      const res = await ctx.api.post<{
        results: Array<{ inserted: number; error?: string }>;
        feeds: Feed[];
        counts: Counts;
      }>("/feeds", { action: "refresh", feedId });
      feeds = res.feeds;
      counts = res.counts;
      const newCount = res.results.reduce((s, r) => s + r.inserted, 0);
      const errCount = res.results.filter((r) => r.error).length;
      if (errCount > 0) {
        toast(`Refreshed: ${newCount} new · ${errCount} feed error(s)`, true);
      } else {
        toast(newCount > 0 ? `Refreshed: ${newCount} new article(s)` : "All feeds up to date");
      }
      await loadItems();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), true);
    } finally {
      busyRefresh = false;
      refreshAllBtn.disabled = false;
    }
  }

  async function loadStarterFeeds() {
    toast("Subscribing to starter feeds…");
    try {
      const res = await ctx.api.post<{ added: number; feeds: Feed[]; counts: Counts }>("/feeds", { action: "starter" });
      feeds = res.feeds;
      counts = res.counts;
      toast(`Added ${res.added} starter feed(s)`);
      await loadItems();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), true);
    }
  }

  function openAddModal() {
    addForm.reset();
    addError.hidden = true;
    addModal.hidden = false;
    (addForm.elements.namedItem("url") as HTMLInputElement).focus();
  }

  function openEditModal(feedId: number) {
    const f = feeds.find((x) => x.id === feedId);
    if (!f) return;
    editError.hidden = true;
    (editForm.elements.namedItem("id") as HTMLInputElement).value = String(f.id);
    (editForm.elements.namedItem("title") as HTMLInputElement).value = f.title;
    (editForm.elements.namedItem("folder") as HTMLInputElement).value = f.folder;
    editUrl.textContent = f.url;
    editModal.hidden = false;
    (editForm.elements.namedItem("title") as HTMLInputElement).focus();
  }

  function closeModals() {
    addModal.hidden = true;
    editModal.hidden = true;
  }

  // Event listeners
  root.querySelector("[data-add-feed]")!.addEventListener("click", openAddModal);
  refreshAllBtn.addEventListener("click", () =>
    refreshFeeds(scope.type === "feed" ? scope.feedId : undefined),
  );

  markAllBtn.addEventListener("click", async () => {
    const payload: Record<string, unknown> = { action: "markAllRead" };
    if (scope.type === "feed") payload.feedId = scope.feedId;
    else if (scope.type === "folder") payload.folder = scope.folder;
    const res = await ctx.api.post<{ updated: number; feeds: Feed[]; counts: Counts }>("/items-state", payload);
    feeds = res.feeds;
    counts = res.counts;
    if (selectedDetail) selectedDetail = { ...selectedDetail, is_read: 1 };
    toast(res.updated > 0 ? `Marked ${res.updated} item(s) read` : "Nothing unread");
    await loadItems();
    renderReader();
  });

  sideList.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement;
    const starterBtn = target.closest<HTMLElement>("[data-load-starter]");
    if (starterBtn) {
      loadStarterFeeds();
      return;
    }
    const editBtn = target.closest<HTMLElement>("[data-edit-feed]");
    if (editBtn) {
      openEditModal(Number(editBtn.dataset.editFeed));
      return;
    }
    const toggleBtn = target.closest<HTMLElement>("[data-toggle-folder]");
    if (toggleBtn) {
      const folder = toggleBtn.dataset.toggleFolder!;
      if (collapsedFolders.has(folder)) collapsedFolders.delete(folder);
      else collapsedFolders.add(folder);
      renderSidebar();
      return;
    }
    const scopeBtn = target.closest<HTMLElement>("[data-scope]");
    if (scopeBtn) {
      const s = scopeBtn.dataset.scope as "all" | "unread" | "starred";
      scope = { type: s };
      if (s === "all") filter = "all";
      loadItems();
      return;
    }
    const folderBtn = target.closest<HTMLElement>("[data-folder]");
    if (folderBtn) {
      scope = { type: "folder", folder: folderBtn.dataset.folder! };
      loadItems();
      return;
    }
    const feedBtn = target.closest<HTMLElement>("[data-feed-id]");
    if (feedBtn) {
      scope = { type: "feed", feedId: Number(feedBtn.dataset.feedId) };
      loadItems();
    }
  });

  root.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.filter as "all" | "unread" | "starred";
      filter = next;
      if (scope.type === "unread" || scope.type === "starred") {
        scope = { type: next };
      }
      loadItems();
    });
  });

  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadItems(), 180);
  });

  itemList.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement;
    if (target.closest("[data-load-starter]")) {
      loadStarterFeeds();
      return;
    }
    if (target.closest("[data-load-more]")) {
      loadItems(true);
      return;
    }
    const row = target.closest<HTMLElement>("[data-item-id]");
    if (row) selectItem(Number(row.dataset.itemId));
  });

  toggleReadBtn.addEventListener("click", toggleRead);
  toggleStarBtn.addEventListener("click", toggleStar);

  // Modals
  root.querySelectorAll("[data-close-modal]").forEach((btn) => btn.addEventListener("click", closeModals));
  addModal.addEventListener("click", (ev) => {
    if (ev.target === addModal) closeModals();
  });
  editModal.addEventListener("click", (ev) => {
    if (ev.target === editModal) closeModals();
  });

  addForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const url = (addForm.elements.namedItem("url") as HTMLInputElement).value.trim();
    const folder = (addForm.elements.namedItem("folder") as HTMLInputElement).value.trim();
    if (!url) return;
    addError.hidden = true;
    addSubmit.disabled = true;
    addSubmit.textContent = "Fetching…";
    try {
      const res = await ctx.api.post<{ feed: Feed; inserted: number; alreadySubscribed: boolean; feeds: Feed[]; counts: Counts }>(
        "/feeds",
        { url, folder },
      );
      feeds = res.feeds;
      counts = res.counts;
      closeModals();
      scope = { type: "feed", feedId: res.feed.id };
      toast(
        res.alreadySubscribed
          ? `Already subscribed to ${res.feed.title}`
          : `Subscribed to ${res.feed.title} (${res.inserted} items)`,
      );
      await loadItems();
    } catch (err) {
      addError.textContent = err instanceof Error ? err.message : String(err);
      addError.hidden = false;
    } finally {
      addSubmit.disabled = false;
      addSubmit.textContent = "Subscribe";
    }
  });

  editForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const id = Number((editForm.elements.namedItem("id") as HTMLInputElement).value);
    const title = (editForm.elements.namedItem("title") as HTMLInputElement).value.trim();
    const folder = (editForm.elements.namedItem("folder") as HTMLInputElement).value.trim();
    try {
      const res = await ctx.api.patch<{ feeds: Feed[]; counts: Counts }>(`/feeds/${id}`, { title, folder });
      feeds = res.feeds;
      counts = res.counts;
      closeModals();
      toast("Feed updated");
      renderSidebar();
      await loadItems();
    } catch (err) {
      editError.textContent = err instanceof Error ? err.message : String(err);
      editError.hidden = false;
    }
  });

  root.querySelector("[data-delete-feed]")!.addEventListener("click", async () => {
    const id = Number((editForm.elements.namedItem("id") as HTMLInputElement).value);
    try {
      const res = await ctx.api.delete<{ feeds: Feed[]; counts: Counts }>(`/feeds/${id}`);
      feeds = res.feeds;
      counts = res.counts;
      if (scope.type === "feed" && scope.feedId === id) scope = { type: "all" };
      if (selectedDetail?.feed_id === id) {
        selectedId = null;
        selectedDetail = null;
        renderReader();
      }
      closeModals();
      toast("Unsubscribed");
      await loadItems();
    } catch (err) {
      editError.textContent = err instanceof Error ? err.message : String(err);
      editError.hidden = false;
    }
  });

  // OPML import
  root.querySelector("[data-import-opml]")!.addEventListener("click", () => opmlInput.click());
  opmlInput.addEventListener("change", async () => {
    const file = opmlInput.files?.[0];
    opmlInput.value = "";
    if (!file) return;
    toast("Importing OPML…");
    try {
      const xml = await file.text();
      const res = await ctx.api.post<{ imported: number; skipped: number; feeds: Feed[]; counts: Counts }>("/opml", { xml });
      feeds = res.feeds;
      counts = res.counts;
      toast(`Imported ${res.imported} feed(s)${res.skipped ? ` (${res.skipped} already subscribed)` : ""}`);
      await loadItems();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), true);
    }
  });

  // Keyboard shortcuts
  addEventListener("keydown", (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const active = document.activeElement;
    const typing = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || (active as HTMLElement).isContentEditable);

    if (ev.key === "Escape") {
      if (!addModal.hidden || !editModal.hidden) {
        closeModals();
      } else if (active === searchInput) {
        searchInput.blur();
      }
      return;
    }
    if (typing || !addModal.hidden || !editModal.hidden) return;

    if (ev.key === "/") {
      ev.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (ev.key === "a") {
      ev.preventDefault();
      openAddModal();
    } else if (ev.key === "r") {
      ev.preventDefault();
      refreshFeeds(scope.type === "feed" ? scope.feedId : undefined);
    } else if (ev.key === "j" || ev.key === "ArrowDown") {
      if (items.length === 0) return;
      ev.preventDefault();
      const idx = items.findIndex((i) => i.id === selectedId);
      const next = items[Math.min(items.length - 1, idx + 1)];
      if (next) selectItem(next.id);
    } else if (ev.key === "k" || ev.key === "ArrowUp") {
      if (items.length === 0) return;
      ev.preventDefault();
      const idx = items.findIndex((i) => i.id === selectedId);
      const prev = items[Math.max(0, idx <= 0 ? 0 : idx - 1)];
      if (prev) selectItem(prev.id);
    } else if (ev.key === "m") {
      ev.preventDefault();
      toggleRead();
    } else if (ev.key === "s") {
      ev.preventDefault();
      toggleStar();
    } else if (ev.key === "o" && selectedDetail?.link) {
      ev.preventDefault();
      window.open(selectedDetail.link, "_blank", "noopener,noreferrer");
    }
  });

  // Initial load
  renderReader();
  await loadFeeds();
  await loadItems();
}
