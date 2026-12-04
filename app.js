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

function render(projects) {
  const list = document.getElementById("projects");
  list.replaceChildren();
  for (const p of projects) {
    const li = el("li", "project");
    const head = el("div", "project-head");
    const title = el("h3", null);
    if (p.repo) {
      const a = el("a", null, p.name);
      a.href = p.repo;
      title.append(a);
    } else {
      title.textContent = p.name;
    }
    head.append(title, el("span", "status status-" + p.status, p.status));
    li.append(head, el("p", "summary", p.summary));
    if (p.started) {
      const date = el("time", "started", formatDate(p.started));
      date.dateTime = p.started;
      li.append(date);
    }
    const tags = el("ul", "tags");
    for (const t of p.tags) tags.append(el("li", null, t));
    li.append(tags);
    list.append(li);
  }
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
