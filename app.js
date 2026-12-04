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

// Newest first; ISO dates compare as strings. Undated entries go last, in their original order.
function byStartedDesc(a, b) {
  const x = a.started || "";
  const y = b.started || "";
  if (x === y) return 0;
  return x < y ? 1 : -1;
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

function render(projects) {
  const list = document.getElementById("projects");
  list.replaceChildren();
  for (const p of [...projects].sort(byStartedDesc)) {
    const li = el("li", "project");
    const body = el("div", "project-body");
    body.append(el("h3", null, p.name), el("p", "summary", p.summary));
    const meta = el("div", "meta");
    meta.append(el("span", "status status-" + p.status, p.status));
    if (p.started) {
      const date = el("time", null, formatDate(p.started));
      date.dateTime = p.started;
      meta.append(date);
    }
    const tags = el("ul", "tags");
    for (const t of p.tags) tags.append(el("li", null, t));
    meta.append(tags);
    body.append(meta);
    if (p.url || p.repo) {
      const links = el("p", "links");
      if (p.url) links.append(projectLink("Visit", p.url, "Visit " + p.name));
      if (p.repo) links.append(projectLink("Source", p.repo, "Source for " + p.name));
      body.append(links);
    }
    li.append(thumbnail(p.name), body);
    list.append(li);
  }
  document.getElementById("project-count").textContent = "(" + projects.length + ")";
}

fetch("projects.json")
  .then((r) => {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  })
  .then(render)
  .catch(() => {
    document.getElementById("projects").replaceChildren(
      el("li", "empty", "Could not load the project list.")
    );
  });
