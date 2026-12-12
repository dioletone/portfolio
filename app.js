"use strict";

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Split the YYYY-MM-DD string rather than using Date, so timezones can't shift the day.
function formatDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return day + " " + MONTHS[month - 1] + " " + year;
}

// Calendar day of a full ISO timestamp in the visitor's local time zone.
function formatLocalDate(timestamp) {
  const d = new Date(timestamp);
  return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
}

// Newest first; ISO dates compare as strings. Undated entries go last, in their original order.
function byStartedDesc(a, b) {
  const x = a.started || "";
  const y = b.started || "";
  if (x === y) return 0;
  return x < y ? 1 : -1;
}

function tagUnion(projects) {
  return [...new Set(projects.flatMap((p) => p.tags))].sort();
}

// A null tag means "All".
function hasTag(project, tag) {
  return tag === null || project.tags.includes(tag);
}

// Unknown or missing tags fall back to All.
function resolveTag(value, tags) {
  return tags.includes(value) ? value : null;
}

// Thumbnail grid. COLS is a multiple of the dither period (4) and the noise spacing (6),
// so the pattern wraps and can shift one step on hover without leaving a gap.
const COLS = 24;
const ROWS = 9;
const CELL = 10;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// FNV-1a hash of the name seeds a mulberry32 generator: same name, same image.
function seededRandom(text) {
  let seed = 0x811c9dc5;
  for (const ch of text) seed = Math.imul(seed ^ ch.codePointAt(0), 0x01000193);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth random field (bilinear between lattice points), ordered-dithered into squares.
function thumbnailPath(name) {
  const random = seededRandom(name);
  const lattice = Array.from({ length: 4 }, () => Array.from({ length: 4 }, random));
  const mix = (a, b, t) => a + (b - a) * t;
  let d = "";
  for (let y = 0; y < ROWS; y++) {
    const row = Math.floor(y / 4);
    // One extra column (a copy of the first) fills the gap left by the hover shift.
    for (let x = 0; x <= COLS; x++) {
      const wx = x % COLS;
      const col = Math.floor(wx / 6);
      const at = (r) => mix(lattice[r][col], lattice[r][(col + 1) % 4], (wx % 6) / 6);
      const value = mix(at(row), at(row + 1), (y % 4) / 4);
      if (value > (BAYER[(y % 4) * 4 + (wx % 4)] + 0.5) / 16) {
        d += "M" + (x * CELL + 1) + " " + (y * CELL + 1) + "h8v8h-8z";
      }
    }
  }
  return d;
}

function thumbnail(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "thumb");
  svg.setAttribute("viewBox", "0 0 " + COLS * CELL + " " + ROWS * CELL);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", thumbnailPath(name));
  svg.append(path);
  return svg;
}

function projectLink(text, href, label) {
  const a = el("a", null, text + " →");
  a.href = href;
  a.setAttribute("aria-label", label);
  return a;
}

function setStat(key, text, href) {
  const stat = document.getElementById("stat-" + key);
  if (!href) {
    stat.textContent = text;
    return;
  }
  const link = el("a", null, text);
  link.href = href;
  stat.replaceChildren(link);
}

const REPO_URL = "https://github.com/dioletone/portfolio/";
const MERGED_PRS_URL = REPO_URL + "pulls?q=is%3Apr+is%3Amerged";
const UNMERGED_PRS_URL = REPO_URL + "pulls?q=is%3Apr+is%3Aclosed+is%3Aunmerged";
const CLOSED_ISSUES_URL = REPO_URL + "issues?q=is%3Aissue+is%3Aclosed+reason%3Acompleted";

// The card's element id, so a #fragment can link to one project.
function projectId(name) {
  return "project-" + name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

// The card named by the URL fragment, if any. A malformed escape names no card.
function linkedCard() {
  let id;
  try {
    id = decodeURIComponent((location.hash || "").slice(1));
  } catch {
    return undefined;
  }
  return cards.find((card) => card.li.id === id);
}

let activeTag = null;
// One { project, li } per card, so filtering can hide cards without rebuilding (and losing focus).
let cards = [];

// `value` is the button's tag, or null for All.
// `count`, when given, is shown after the label and read out by screen readers.
function tagButton(label, value, count) {
  const button = el("button", "tag", count === undefined ? label : label + " " + count);
  button.type = "button";
  if (count !== undefined) button.setAttribute("aria-label", label + ", " + count + (count === 1 ? " project" : " projects"));
  if (value !== null) button.dataset.tag = value;
  button.setAttribute("aria-pressed", String(value === activeTag));
  // Pressing an already pressed tag releases it, back to All.
  button.addEventListener("click", () => applyTag(value === activeTag ? null : value));
  return button;
}

// What a screen reader hears after the filter changes; a null tag means "All".
function filterStatus(count, tag) {
  return count + (count === 1 ? " project" : " projects") + (tag === null ? " shown" : " tagged " + tag);
}

// `announce` is false on the first render, so page load stays quiet.
function applyTag(tag, announce = true) {
  activeTag = tag;
  let visible = 0;
  for (const { project, li } of cards) {
    li.hidden = !hasTag(project, tag);
    if (!li.hidden) visible++;
  }
  for (const button of document.querySelectorAll("button.tag")) {
    button.setAttribute("aria-pressed", String((button.dataset.tag ?? null) === tag));
  }
  document.getElementById("projects-empty").hidden = visible > 0;
  document.getElementById("project-count").textContent = "(" + visible + ")";
  if (announce) document.getElementById("filter-status").textContent = filterStatus(visible, tag);

  // Keep the view shareable without adding history entries; the hash is left as it is.
  const url = new URL(location.href);
  if (tag === null) url.searchParams.delete("tag");
  else url.searchParams.set("tag", tag);
  if (url.href !== location.href) history.replaceState(history.state, "", url);
}

// Copies this page's URL with the hash set to the card's id (any ?tag= is kept) and says how it went.
function copyLinkButton(name, id) {
  const button = el("button", "copy-link", "Copy link");
  button.setAttribute("type", "button");
  button.setAttribute("aria-label", "Copy link to " + name);
  button.addEventListener("click", async () => {
    const status = document.getElementById("filter-status");
    try {
      const url = new URL(location.href);
      url.hash = id;
      await navigator.clipboard.writeText(url.href);
      status.textContent = "Link copied";
    } catch {
      status.textContent = "Could not copy the link";
    }
  });
  return button;
}

function render(projects) {
  const list = document.getElementById("projects");
  list.replaceChildren();
  cards = [];
  for (const p of [...projects].sort(byStartedDesc)) {
    const li = el("li", "project");
    const body = el("div", "project-body");
    li.id = projectId(p.name);
    const anchor = el("a", null, p.name);
    anchor.href = "#" + li.id;
    const heading = el("h3");
    heading.append(anchor);
    body.append(heading, el("p", "summary", p.summary));
    const meta = el("div", "meta");
    meta.append(el("span", "status status-" + p.status, p.status));
    if (p.started) {
      const date = el("time", null, formatDate(p.started));
      date.dateTime = p.started;
      meta.append(date);
    }
    const tags = el("ul", "tags");
    for (const t of p.tags) {
      const chip = el("li");
      chip.append(tagButton(t, t));
      tags.append(chip);
    }
    meta.append(tags);
    body.append(meta);
    if (p.url || p.repo) {
      const links = el("p", "links");
      if (p.url) links.append(projectLink("Visit", p.url, "Visit " + p.name));
      if (p.repo) links.append(projectLink("Source", p.repo, "Source for " + p.name));
      body.append(links);
    }
    body.append(copyLinkButton(p.name, li.id));
    li.append(thumbnail(p.name), body);
    list.append(li);
    cards.push({ project: p, li });
  }
  const empty = el("li", "empty", "No projects match this tag.");
  empty.id = "projects-empty";
  list.append(empty);

  const tags = tagUnion(projects);
  const filter = document.getElementById("tag-filter");
  filter.replaceChildren(tagButton("All", null, projects.length),
    ...tags.map((t) => tagButton(t, t, projects.filter((p) => hasTag(p, t)).length)));
  filter.hidden = false;
  const tag = resolveTag(new URLSearchParams(location.search).get("tag"), tags);
  const linked = linkedCard();
  // A shared link to a card must show it, even if ?tag= would hide it.
  applyTag(linked && !hasTag(linked.project, tag) ? null : tag, false);
  setStat("projects", String(projects.length));
  // The list renders after load, so the browser's own jump to the fragment has already missed.
  // Navigating to it again (no reload, no history entry) is what makes the card match :target.
  if (linked) location.replace(location.href);
  linked?.li.scrollIntoView();
}

// Following a #project-… link later: a card the tag filter hides is revealed, not left unseen.
function showLinkedCard() {
  const linked = linkedCard();
  if (!linked) return;
  if (linked.li.hidden) applyTag(null);
  linked.li.scrollIntoView();
}
globalThis.addEventListener?.("hashchange", showLinkedCard);

// True while projects.json is being fetched, and for good once it has rendered.
let projectsBusy = false;

function loadProjects() {
  projectsBusy = true;
  fetch("projects.json")
    .then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(render)
    .catch(() => {
      projectsBusy = false;
      const retry = retryButton(() => {
        if (!projectsBusy) loadProjects();
      });
      const row = el("li", "empty", "Could not load the project list.");
      row.append(retry);
      document.getElementById("projects").replaceChildren(row);
    });
}
loadProjects();

// Recent activity comes from the public, unauthenticated GitHub API (60 requests an hour per IP).
const API = "https://api.github.com/repos/dioletone/portfolio/";
const CACHE_MS = 10 * 60 * 1000;
const PAGE = 50;

// Returns { items, full } for one list endpoint. `full` means there may be more than one page.
// Only the fields the page needs are kept, so the cached copy stays small.
// If the fetch fails (often the rate limit) an expired cache entry is returned instead,
// marked { stale: true, at }; it only throws when nothing is cached.
function githubList(query, pick) {
  return cachedGithub(query, API + query, (raw) => ({ items: raw.map(pick).filter(Boolean), full: raw.length === PAGE }));
}

// Exact number of issues closed as completed (pull requests excluded) from the search endpoint, which
// reports total_count; one item per page is enough. Returns { total } with the same stale fallback.
const SEARCH_CLOSED_ISSUES =
  "search/issues?q=" +
  encodeURIComponent("repo:dioletone/portfolio is:issue is:closed reason:completed") +
  "&per_page=1";
function githubIssueCount() {
  return githubSearchCount(SEARCH_CLOSED_ISSUES);
}

// Exact number of merged pull requests, the same way.
const SEARCH_MERGED_PRS =
  "search/issues?q=" + encodeURIComponent("repo:dioletone/portfolio is:pr is:merged") + "&per_page=1";
function githubMergedCount() {
  return githubSearchCount(SEARCH_MERGED_PRS);
}

// Exact number of open issues, the same way.
const SEARCH_OPEN_ISSUES =
  "search/issues?q=" + encodeURIComponent("repo:dioletone/portfolio is:issue is:open") + "&per_page=1";
function githubOpenCount() {
  return githubSearchCount(SEARCH_OPEN_ISSUES);
}

function githubSearchCount(query) {
  return cachedGithub(query, API.slice(0, API.indexOf("/repos/") + 1) + query, (raw) => {
    if (!Number.isInteger(raw.total_count)) throw new Error("unexpected response");
    return { total: raw.total_count };
  });
}

async function cachedGithub(query, url, build) {
  const key = "gh:" + query;
  // Storage can be blocked or full; the page then just fetches every time.
  let hit = null;
  try {
    hit = JSON.parse(sessionStorage.getItem(key));
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  } catch {}
  let data;
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      const error = new Error("HTTP " + response.status);
      error.resetAt = rateLimitReset(response);
      throw error;
    }
    data = build(await response.json());
  } catch (error) {
    if (hit && hit.data && typeof hit.at === "number") return { ...hit.data, stale: true, at: hit.at };
    throw error;
  }
  try {
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
  } catch {}
  return data;
}

// When a rate-limited response says the limit resets (ms timestamp), or null for any other failure.
function rateLimitReset({ status, headers }) {
  if ((status !== 403 && status !== 429) || headers?.get("x-ratelimit-remaining") !== "0") return null;
  const seconds = Number(headers.get("x-ratelimit-reset"));
  return Number.isInteger(seconds) && seconds > 0 ? seconds * 1000 : null;
}

// "+" marks a lower bound: only the first page is read.
function countText(list) {
  return list.items.length + (list.full ? "+" : "");
}

function relativeTime(iso) {
  const seconds = (Date.parse(iso) - Date.now()) / 1000;
  // A visitor clock running slow puts fresh timestamps slightly ahead of it.
  if (seconds > 0 && seconds <= 300) return "just now";
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

// Time from opened to merged, in the largest unit that fits: "12 min", "3 h", "2 d".
// Null when either timestamp is missing or unreadable, or they are out of order.
function formatDuration(from, to) {
  const ms = Date.parse(to) - Date.parse(from);
  return ms >= 0 ? formatSpan(ms) : null;
}

// A non-negative number of milliseconds in the same units.
function formatSpan(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return minutes + " min";
  const hours = Math.round(minutes / 60);
  return hours < 24 ? hours + " h" : Math.round(minutes / 1440) + " d";
}

let unavailable = false;
let oldestStale = Infinity;
let latestReset = 0;

// With several rate-limited requests the latest reset is named: only then is everything available again.
function showUnavailable(error) {
  unavailable = true;
  latestReset = Math.max(latestReset, error?.resetAt ?? 0);
  const note = document.getElementById("stats-note");
  note.textContent = latestReset
    ? "GitHub rate limit reached; try again after " + localTime(latestReset) + "."
    : "Some GitHub data is unavailable (error or rate limit). Try again later.";
  // A known reset time is covered by the scheduled retry. Writing textContent above drops any earlier button.
  if (!latestReset) {
    note.append(retryButton(() => {
      if (loadedAt !== Infinity) loadGithub();
    }));
  }
  note.hidden = false;
}

function retryButton(onclick) {
  const button = el("button", "tag retry", "Try again");
  button.type = "button";
  button.onclick = onclick;
  return button;
}

// HH:MM in the visitor's local time zone.
function localTime(ms) {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
}

function staleNote(at) {
  return "Showing cached GitHub data from " + relativeTime(new Date(at).toISOString()) + "; it may be out of date.";
}

// Called with every list result; only cached fallbacks change the note. Missing data wins
// over stale data, and with two stale lists the older one is reported.
function noteIfStale(list) {
  if (!list.stale || unavailable) return;
  oldestStale = Math.min(oldestStale, list.at);
  const note = document.getElementById("stats-note");
  note.textContent = staleNote(oldestStale);
  note.hidden = false;
}

// Relative text for the eye, exact date in the tooltip, machine-readable timestamp in datetime.
function showLastMerge(merged, url) {
  const time = el("time", null, relativeTime(merged));
  time.dateTime = merged;
  time.title = formatLocalDate(merged);
  const link = el("a");
  link.href = url;
  link.append(time);
  document.getElementById("stat-last").replaceChildren(link);
  keepCurrent(time);
}

// Recompute relative texts (time elements and the cached-data note) and roll the chart over on a
// new local day; no refetch, tooltips of existing times untouched.
// One timer serves them all.
let liveTimes = [];
let liveTimer = null;
// What the chart was last rendered from, and on which local day.
let chartPulls = null;
let chartDay = "";
function refreshTimes() {
  if (chartPulls && new Date(Date.now()).toDateString() !== chartDay) renderChart(chartPulls);
  // A reload replaces rows; forget the times that left the page.
  liveTimes = liveTimes.filter((time) => time.isConnected !== false);
  for (const time of liveTimes) time.textContent = relativeTime(time.dateTime);
  if (unavailable || oldestStale === Infinity) return;
  // The note is a live region: write only a changed age, so it is not re-announced.
  const note = document.getElementById("stats-note");
  const text = staleNote(oldestStale);
  if (note.textContent !== text) note.textContent = text;
}
function keepCurrent(time) {
  liveTimes.push(time);
  if (liveTimer !== null) return;
  liveTimer = setInterval(() => {
    if (!document.hidden) refreshTimes();
  }, 60000);
}

const CHART_DAYS = 14;

// Merges per local calendar day for the last CHART_DAYS days, oldest first, today last.
// `merged` is an array of ISO timestamps; `now` is a ms timestamp.
function mergesPerDay(merged, now) {
  const today = new Date(now);
  // Day starts built from calendar fields, so a DST change can't shift a bucket.
  const starts = Array.from({ length: CHART_DAYS + 1 }, (_, i) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - (CHART_DAYS - 1) + i).getTime());
  const counts = new Array(CHART_DAYS).fill(0);
  for (const iso of merged) {
    const t = Date.parse(iso);
    for (let i = 0; i < CHART_DAYS; i++) {
      if (t >= starts[i] && t < starts[i + 1]) {
        counts[i]++;
        break;
      }
    }
  }
  return counts;
}

// Consecutive local days with a merge, ending today, or yesterday while today has none yet.
// `full` means older merges may be unread, so a run reaching an unread day is only a lower bound.
function mergeStreak(merged, now, full) {
  const merges = new Set(merged.map((iso) => new Date(iso).toDateString()));
  const today = new Date(now);
  const dayStart = (ago) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago);
  const has = (ago) => merges.has(dayStart(ago).toDateString());
  const first = has(0) ? 0 : 1;
  let ago = first;
  while (has(ago)) ago++;
  // dayStart(ago - 1) is the end of the day that stopped the count.
  const atLeast = full && dayStart(ago - 1).getTime() <= Math.min(...merged.map((iso) => Date.parse(iso)));
  return { days: ago - first, atLeast };
}

// Median opened-to-merged time in ms; an even count averages the middle two.
// Entries without a usable pair of timestamps are ignored; null when none is left.
function medianMs(prs) {
  const spans = prs
    .map((pr) => Date.parse(pr.merged) - Date.parse(pr.created))
    .filter((ms) => ms >= 0)
    .sort((a, b) => a - b);
  if (!spans.length) return null;
  const mid = Math.floor(spans.length / 2);
  return spans.length % 2 ? spans[mid] : (spans[mid - 1] + spans[mid]) / 2;
}

function renderChart(pulls) {
  const now = Date.now();
  const counts = mergesPerDay(pulls.items.map((pr) => pr.merged), now);
  const total = counts.reduce((a, b) => a + b, 0);
  const peak = Math.max(...counts, 1);
  const bars = el("div", "chart-bars");
  bars.setAttribute("aria-hidden", "true");
  const today = new Date(now);
  // Local calendar day of bar i; bar 0 is the oldest, the last one is today.
  const dayLabel = (i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (CHART_DAYS - 1) + i);
    return d.getDate() + " " + MONTHS[d.getMonth()];
  };
  // With more pages unread, days that ended before the oldest loaded merge have no data, not zero merges.
  const oldest = pulls.full ? Math.min(...pulls.items.map((pr) => Date.parse(pr.merged))) : -Infinity;
  const isUnknown = (i) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - (CHART_DAYS - 2) + i).getTime() <= oldest;
  // The bars are aria-hidden, so screen readers get the same per-day values as a list.
  const days = el("ol", "visually-hidden");
  for (const [i, n] of counts.entries()) {
    const bar = el("span", "chart-bar");
    const value = isUnknown(i) ? ": not loaded" : ": " + n + " merged";
    bar.title = dayLabel(i) + value;
    days.append(el("li", null, (i === CHART_DAYS - 1 ? "Today" : dayLabel(i)) + value));
    bar.style.height = Math.round((n / peak) * 100) + "%";
    if (isUnknown(i)) bar.className += " chart-bar-unknown";
    else if (n === 0) bar.className += " chart-bar-zero";
    bars.append(bar);
  }
  const axis = el("div", "chart-axis");
  axis.append(el("span", null, dayLabel(0)), el("span", null, "Today"));
  const partial = isUnknown(0);
  // Same window as the bars.
  const inWindow = pulls.items.filter((pr) => mergesPerDay([pr.merged], now).includes(1));
  const median = medianMs(inWindow);
  const types = typeCounts(inWindow.map((pr) => pr.title));
  const typeLine = el("p", "chart-summary", types.map(([type, n]) => n + " " + type).join(" · "));
  typeLine.hidden = !types.length;
  const streak = mergeStreak(pulls.items.map((pr) => pr.merged), now, pulls.full);
  // Same local-day window as the merges.
  const unmerged = mergesPerDay(pulls.closed ?? [], now).reduce((a, b) => a + b, 0);
  const summary = el("p", "chart-summary",
    total + (partial ? "+" : "") + (total === 1 && !partial ? " pull request" : " pull requests") +
    " merged in the last " + CHART_DAYS + " days" +
    " · " + (counts[CHART_DAYS - 1] || "none") + " today" +
    (median === null ? "" : " · median " + formatSpan(median) + " to merge") +
    (streak.days ? " · " + streak.days + (streak.atLeast ? "+ day" : "-day") + " streak" : ""));
  if (unmerged) {
    const link = el("a", null, unmerged + " closed unmerged");
    link.href = UNMERGED_PRS_URL;
    summary.append(" · ", link);
  }
  const chart = document.getElementById("activity-chart");
  chart.replaceChildren(bars, axis, summary, typeLine, days);
  chart.hidden = false;
  chartPulls = pulls;
  chartDay = today.toDateString();
}

// Merged rows listed before the "Show more" button.
const ACTIVITY_ROWS = 8;

// The last row of a collapsed list: its button swaps the list for all `rows` and moves focus to the
// first one that was not there before. The next load renders collapsed again.
function showMoreRow(list, rows, limit = ACTIVITY_ROWS, tail = []) {
  const button = el("button", "tag", "Show more (" + (rows.length - limit) + " more loaded)");
  button.type = "button";
  button.addEventListener("click", () => {
    list.replaceChildren(...rows, ...tail);
    rows[limit].link.focus();
  });
  const li = el("li", "more");
  li.append(button);
  return li;
}

// The conventional-commit type a title starts with ("feat" in "feat(x)!: y"), or null.
function commitType(title) {
  const match = /^([a-z]+)(?:\([^()]*\))?!?:/.exec(typeof title === "string" ? title : "");
  return match ? match[1] : null;
}

// [type, count] pairs for the typed titles: most common first, ties alphabetical. Untyped titles are left out.
function typeCounts(titles) {
  const counts = new Map();
  for (const title of titles) {
    const type = commitType(title);
    if (type) counts.set(type, (counts.get(type) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

// The pull requests list query; older pages add "&page=n".
const ACTIVITY_QUERY = "pulls?state=closed&sort=updated&direction=desc&per_page=" + PAGE;

// What the page keeps of one closed pull request: a merged one, or just when an unmerged one closed.
function pickActivity(pr) {
  return pr.merged_at
    ? {
        number: pr.number,
        title: pr.title,
        url: pr.html_url,
        created: pr.created_at,
        merged: pr.merged_at,
        issue: loopPullIssue(pr),
      }
    : pr.closed_at ? { closed: pr.closed_at } : null;
}

// Bumped on every render, so an older page that arrives after a reload is dropped.
let activityRender = 0;

// A short cause for a failed older-page request.
function failureCause(error) {
  if (error?.resetAt) return "rate limit reached; try again after " + localTime(error.resetAt);
  if (error?.name === "TimeoutError") return "timed out";
  if (/^HTTP \d+$/.test(error?.message ?? "")) return error.message;
  return typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "network error";
}

// The last row of a list that may have older pages: its button appends page `page` and moves focus to the first
// new row. The button stays only while the page it loaded was also full; a failure shows a note with a retry.
function loadOlderRow(list, page, render) {
  const li = el("li", "more");
  const show = () => {
    const button = el("button", "tag", "Load older");
    button.type = "button";
    button.onclick = load;
    li.replaceChildren(button);
  };
  async function load() {
    li.replaceChildren(el("span", null, "Loading older pull requests…"));
    try {
      const response = await fetch(API + ACTIVITY_QUERY + "&page=" + page, {
        headers: { Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        const error = new Error("HTTP " + response.status);
        error.resetAt = rateLimitReset(response);
        throw error;
      }
      const raw = await response.json();
      if (render !== activityRender) return;
      // Page 1 may come from the cache, so newer merges can shift this page to repeat rows already listed.
      const listed = new Set(Array.from(list.children, (child) => child.link?.href));
      const items = raw.map(pickActivity).filter((pr) => pr?.merged && !listed.has(pr.url));
      items.sort((a, b) => b.merged.localeCompare(a.merged));
      const rows = items.map(activityRow);
      const more = raw.length === PAGE;
      // The chart covers the pages read so far; `full` is now whether this page may have older ones behind it.
      const closed = raw.map(pickActivity).filter((pr) => pr && !pr.merged).map((pr) => pr.closed);
      if (chartPulls) renderChart({ items: [...chartPulls.items, ...items], full: more, closed: [...(chartPulls.closed ?? []), ...closed] });
      if (more) {
        page += 1;
        show();
      }
      list.replaceChildren(...Array.from(list.children).filter((child) => child !== li), ...rows, ...(more ? [li] : []));
      rows[0]?.link.focus();
    } catch (error) {
      if (render !== activityRender) return;
      const note = el("span", null, "Could not load older pull requests");
      li.replaceChildren(note, " (" + failureCause(error) + ") ", retryButton(load));
    }
  }
  show();
  return li;
}

function activityRow(pr) {
  const li = el("li");
  const date = el("time", null, formatLocalDate(pr.merged));
  date.dateTime = pr.merged;
  const link = el("a");
  li.link = link;
  // Entries cached before the number was kept have no number; they render without one.
  if (Number.isInteger(pr.number)) link.append(el("span", "pr-number", "#" + pr.number), " ");
  const type = commitType(pr.title);
  if (type !== null) link.append(el("span", "commit-type", type), " ");
  link.append(pr.title);
  link.href = pr.url;
  // Entries cached before `created` was kept have no duration.
  const duration = formatDuration(pr.created, pr.merged);
  // Entries cached before the issue number was kept have none.
  const issue = Number.isInteger(pr.issue) ? pr.issue : null;
  if (duration === null && issue === null) {
    li.append(date, link);
  } else {
    // The row is a two-column grid, so the title, its duration and its issue share one cell.
    const title = el("span");
    title.append(link);
    if (duration !== null) title.append(el("span", "cycle-time", " · " + duration));
    if (issue !== null) {
      const built = el("a", null, "#" + issue);
      built.href = REPO_URL + "issues/" + issue;
      title.append(" · for ", built);
    }
    li.append(date, title);
  }
  return li;
}

function renderActivity(pulls) {
  renderChart(pulls);
  const rows = pulls.items.map(activityRow);
  const list = document.getElementById("activity-list");
  const render = ++activityRender;
  // Older pages come after every loaded row: right away for a short list, after Show more for a long one.
  const older = pulls.full && rows.length ? [loadOlderRow(list, 2, render)] : [];
  const shown =
    rows.length > ACTIVITY_ROWS
      ? [...rows.slice(0, ACTIVITY_ROWS), showMoreRow(list, rows, ACTIVITY_ROWS, older)]
      : [...rows, ...older];
  list.replaceChildren(...(rows.length ? shown : [el("li", "empty", "No merged pull requests yet.")]));
}

// The issue number a loop branch is named after, or null for any other branch.
function loopIssue(ref) {
  const match = /^loop\/issue-(\d+)$/.exec(ref);
  return match ? Number(match[1]) : null;
}

// Only branches in this repository count: anyone can open a pull request from a fork under a loop branch name.
function loopPullIssue(pr) {
  const issue = loopIssue(pr.head?.ref ?? "");
  return issue !== null && pr.head.repo?.full_name === "dioletone/portfolio" ? issue : null;
}

function pickLoopPull(pr) {
  const issue = loopPullIssue(pr);
  return issue !== null ? { issue, url: pr.html_url } : null;
}

// The size on the "Size:" line of an issue body, or null. The body can be null.
function issueSize(body) {
  return /^Size:\s*(XS|S)\b/m.exec(body ?? "")?.[1] ?? null;
}

// What each size from issueSize stands for.
const SIZE_MEANINGS = { XS: "≤50 changed lines", S: "≤150 changed lines" };

// How many of `items` carry each size, as { counts: { XS, S }, unsized }.
function sizeCounts(items) {
  const counts = Object.fromEntries(Object.keys(SIZE_MEANINGS).map((size) => [size, 0]));
  let unsized = 0;
  for (const item of items) {
    if (item.size && item.size in counts) counts[item.size]++;
    else unsized++;
  }
  return { counts, unsized };
}

// The line above the queue, like "4 XS · 2 S · 1 unsized". Empty and hidden when nothing is queued.
function showSizeSummary(items) {
  const line = document.getElementById("upnext-sizes");
  const { counts, unsized } = sizeCounts(items);
  const parts = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([size, count]) => {
      const part = el("span", "size-count", count + " " + size);
      part.title = SIZE_MEANINGS[size];
      return part;
    });
  if (unsized > 0) parts.push(el("span", "size-count", unsized + " unsized"));
  line.hidden = parts.length === 0;
  line.replaceChildren(...parts.flatMap((part, i) => (i ? [" · ", part] : [part])));
}

// The issue number on the "Depends-on:" line of an issue body, or null. The body can be null.
function issueDependsOn(body) {
  const match = /^Depends-on:\s*#(\d+)/m.exec(body ?? "");
  return match ? Number(match[1]) : null;
}

// The text on the "Value:" line of an issue body, or null. The body can be null.
function issueValue(body) {
  return /^Value:(.*)$/m.exec(body ?? "")?.[1].trim() || null;
}

// The "#N title" link to an issue.
function issueLink(issue) {
  const link = el("a");
  link.append(el("span", "pr-number", "#" + issue.number), " ");
  const type = commitType(issue.title);
  if (type !== null) link.append(el("span", "commit-type", type), " ");
  link.append(issue.title);
  link.href = issue.url;
  return link;
}

// The "In progress" link to the pull request that is building an issue.
function inProgressLink(pull) {
  const link = el("a", "in-progress status status-building", "In progress");
  link.href = pull.url;
  return link;
}

// The line above the queue for an issue being built below the listed rows. `unlisted` holds the open
// issues that have no row; with none of them in `pulls`, the line is empty and hidden.
function showBuildingNow(unlisted, pulls) {
  const line = document.getElementById("upnext-now");
  const issue = unlisted.find((other) => pulls.some((p) => p.issue === other.number));
  line.hidden = !issue;
  line.replaceChildren(
    ...(issue ? ["Building now: ", issueLink(issue), " · ", inProgressLink(pulls.find((p) => p.issue === issue.number))] : [])
  );
}

// `rows` are the rendered rows, in the order of `issues`.
function markInProgress(rows, issues, pulls) {
  for (const [i, row] of rows.entries()) {
    const pull = pulls.find((p) => p.issue === issues[i].number);
    if (!pull) continue;
    row.append(" · ", inProgressLink(pull));
    // Appending it again moves the Value line back below the marker.
    if (row.valueLine) row.append(row.valueLine);
  }
}

// Queued rows listed before the "Show more" button.
const UPNEXT_ROWS = 5;

// Returns every row, in the order of `issues`; only the first UPNEXT_ROWS are listed until the button is pressed.
function renderUpNext(issues) {
  const rows = issues.items.map((issue) => {
    const li = el("li");
    li.link = issueLink(issue);
    li.append(li.link);
    if (issue.created) {
      const time = el("time", null, relativeTime(issue.created));
      time.dateTime = issue.created;
      time.title = formatLocalDate(issue.created);
      li.append(" · ", time);
      keepCurrent(time);
    }
    // Entries cached before the size was kept have none; they render without a chip.
    if (issue.size) {
      const size = el("span", "size");
      size.title = SIZE_MEANINGS[issue.size];
      size.append(el("span", "visually-hidden", "Size "), issue.size);
      li.append(" ", size);
    }
    // On a single page, a blocker that is not listed is closed. A full page cannot tell.
    if (issue.dependsOn && (issues.full || issues.items.some((other) => other.number === issue.dependsOn))) {
      const blocker = el("a", "waits-on", "#" + issue.dependsOn);
      blocker.href = REPO_URL + "issues/" + issue.dependsOn;
      // Only a blocker in the loaded items has a known title; otherwise the link has no extra text.
      const named = issues.items.find((other) => other.number === issue.dependsOn);
      if (named) {
        blocker.title = "Waits on #" + issue.dependsOn + ": " + named.title;
        blocker.setAttribute("aria-label", blocker.title);
      }
      li.append(" · waits on ", blocker);
    }
    // Entries cached before the value was kept have none.
    if (issue.value) {
      li.valueLine = el("span", "value", issue.value);
      li.append(li.valueLine);
    }
    return li;
  });
  const list = document.getElementById("upnext-list");
  const shown = rows.length > UPNEXT_ROWS ? [...rows.slice(0, UPNEXT_ROWS), showMoreRow(list, rows, UPNEXT_ROWS)] : rows;
  list.replaceChildren(...(rows.length ? shown : [el("li", "empty", "Nothing queued right now.")]));
  return rows;
}

// When the last load settled; Infinity while one is running, so loads never overlap.
let loadedAt = Infinity;
// The one pending reload for after a rate-limit reset, or null.
let retryTimer = null;

// A reset that already looks past (a fast visitor clock) waits a minute, so retries can't spin.
// The hour cap is GitHub's longest window; it also keeps a slow clock from overflowing setTimeout.
function scheduleRetry() {
  const wait = latestReset - Date.now();
  retryTimer = setTimeout(() => {
    retryTimer = null;
    // A hidden tab fetches nothing; the visibilitychange handler takes over on return.
    if (!document.hidden) loadGithub();
  }, wait > 0 ? Math.min(wait + 1000, 60 * 60 * 1000) : 60 * 1000);
}

// Loads and renders everything that comes from GitHub, on page load and again on return to the tab.
function loadGithub() {
  loadedAt = Infinity;
  // This load replaces a pending retry.
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  // The note is shown only after a failure or a stale fallback; otherwise it is already hidden.
  if (unavailable || oldestStale !== Infinity) document.getElementById("stats-note").hidden = true;
  unavailable = false;
  oldestStale = Infinity;
  latestReset = 0;

  // Resolves to the exact merged count, or null when the search failed with nothing cached
  // (the stat then falls back to the count from the pulls list).
  const mergedCount = githubMergedCount().then(
    (merged) => {
      noteIfStale(merged);
      return merged.total;
    },
    (error) => {
      showUnavailable(error);
      return null;
    }
  );

  // Sorted by last update, so recently merged pull requests are on the first page.
  const activity = githubList(ACTIVITY_QUERY, pickActivity)
    .then(async (pulls) => {
      noteIfStale(pulls);
      // Only the chart summary counts unmerged ones; `items` stays merged pull requests for everything else.
      pulls.closed = pulls.items.filter((pr) => !pr.merged).map((pr) => pr.closed);
      pulls.items = pulls.items.filter((pr) => pr.merged);
      // ISO timestamps in the same zone compare as strings.
      pulls.items.sort((a, b) => b.merged.localeCompare(a.merged));
      if (pulls.items.length) showLastMerge(pulls.items[0].merged, pulls.items[0].url);
      renderActivity(pulls);
      const total = await mergedCount;
      setStat("merged", total === null ? countText(pulls) : String(total), MERGED_PRS_URL);
    })
    .catch((error) => {
      showUnavailable(error);
      document.getElementById("activity-list").replaceChildren(
        el("li", "empty", "— Could not load recent activity from GitHub.")
      );
      mergedCount.then((total) => {
        if (total !== null) setStat("merged", String(total), MERGED_PRS_URL);
      });
    });

  const issueCount = githubIssueCount()
    .then((issues) => {
      noteIfStale(issues);
      setStat("issues", String(issues.total), CLOSED_ISSUES_URL);
    })
    .catch(showUnavailable);

  // Settles on its own so the queue never waits for it. The marker is an extra: on failure there is none.
  const loopPulls = githubList("pulls?state=open&per_page=" + PAGE, pickLoopPull).catch(() => null);

  // Resolves to the exact open count, or null when the search failed with nothing cached
  // (the heading then falls back to the count from the issues list).
  const openCount = githubOpenCount().then(
    (open) => {
      noteIfStale(open);
      return open.total;
    },
    (error) => {
      showUnavailable(error);
      return null;
    }
  );
  const showQueueSize = (text) => {
    document.getElementById("upnext-count").textContent = "(" + text + ")";
  };

  // The issues endpoint also lists pull requests; those carry a pull_request field.
  // Oldest first: the loop takes issues in that order, so the top row is the next one built.
  const queue = githubList("issues?state=open&sort=created&direction=asc&per_page=" + PAGE, (issue) =>
    issue.pull_request ? null : { number: issue.number, title: issue.title, url: issue.html_url, created: issue.created_at, size: issueSize(issue.body), dependsOn: issueDependsOn(issue.body), value: issueValue(issue.body) }
  )
    .then((issues) => {
      noteIfStale(issues);
      const rows = renderUpNext(issues);
      showSizeSummary(issues.items);
      loopPulls.then((pulls) => {
        // Also run without pulls, so a reload that cannot load them drops the earlier line.
        showBuildingNow(issues.items.slice(UPNEXT_ROWS), pulls?.items ?? []);
        if (!pulls) return;
        noteIfStale(pulls);
        markInProgress(rows, issues.items, pulls.items);
      });
      return openCount.then((total) => showQueueSize(total ?? countText(issues)));
    })
    .catch((error) => {
      showUnavailable(error);
      showBuildingNow([], []);
      showSizeSummary([]);
      document.getElementById("upnext-list").replaceChildren(
        el("li", "empty", "— Could not load the queue from GitHub.")
      );
      return openCount.then((total) => {
        if (total !== null) showQueueSize(total);
      });
    });

  // Settled means every response is cached by now, so all of it has expired CACHE_MS later.
  Promise.allSettled([mergedCount, activity, issueCount, loopPulls, queue]).then(() => {
    loadedAt = Date.now();
    if (latestReset > 0 && typeof setTimeout === "function") scheduleRetry();
  });
}
loadGithub();

// A hidden tab fetches nothing; on return, old data is loaded again.
globalThis.document?.addEventListener?.("visibilitychange", () => {
  if (document.hidden) return;
  refreshTimes();
  if (Date.now() - loadedAt >= CACHE_MS) loadGithub();
});

// A load that left data unavailable (an offline visit) is tried again once the network returns.
globalThis.addEventListener?.("online", () => {
  if (unavailable && loadedAt !== Infinity) loadGithub();
});

// A failed project list load is likewise tried again once the network returns.
globalThis.addEventListener?.("online", () => {
  if (!projectsBusy) loadProjects();
});

// Mark the header link of the section on screen: the one showing the most height. The last
// section is short, so it also wins once it is fully shown and the first one has scrolled away.
function trackCurrentSection() {
  if (typeof IntersectionObserver !== "function") return;
  const links = [...document.querySelectorAll('.site-header nav a[href^="#"]')];
  const sections = links.map((link) => document.getElementById(link.getAttribute("href").slice(1)));
  // Callbacks list only the sections that changed, so the latest entry of each is kept.
  const seen = new Map();
  const height = (section) => seen.get(section)?.intersectionRect.height ?? 0;
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) seen.set(entry.target, entry);
    const last = sections.at(-1);
    let current = sections.reduce((best, section) => (height(section) > height(best) ? section : best));
    if (height(sections[0]) === 0 && seen.get(last)?.intersectionRatio >= 0.99) current = last;
    for (const [i, link] of links.entries()) {
      if (sections[i] === current && height(current) > 0) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }, { threshold: Array.from({ length: 101 }, (_, i) => i / 100) });
  for (const section of sections) observer.observe(section);
}
trackCurrentSection();
