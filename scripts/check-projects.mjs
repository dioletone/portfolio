// Validates projects.json: required fields, types, allowed status values, unique names.
import { readFileSync } from "node:fs";

const STATUSES = new Set(["live", "building", "archived", "private"]);
const errors = [];
let data;
try {
  data = JSON.parse(readFileSync(new URL("../projects.json", import.meta.url), "utf8"));
} catch (e) {
  console.error("projects.json is not valid JSON:", e.message);
  process.exit(1);
}
if (!Array.isArray(data) || data.length === 0) errors.push("projects.json must be a non-empty array");

const seen = new Set();
(Array.isArray(data) ? data : []).forEach((p, i) => {
  const at = `projects[${i}]`;
  for (const k of ["name", "summary", "status"]) {
    if (typeof p[k] !== "string" || !p[k].trim()) errors.push(`${at}.${k} must be a non-empty string`);
  }
  if (!STATUSES.has(p.status)) errors.push(`${at}.status must be one of ${[...STATUSES].join(", ")}`);
  if (p.repo !== null && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(p.repo ?? "")) {
    errors.push(`${at}.repo must be null or an https://github.com/<owner>/<repo> URL`);
  }
  if (p.url !== undefined && !(typeof p.url === "string" && /^https:\/\/[^\s/]\S*$/.test(p.url) && URL.canParse(p.url))) {
    errors.push(`${at}.url must be an https URL when present`);
  }
  if (p.started !== null) {
    if (typeof p.started !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.started)) {
      errors.push(`${at}.started must be null or YYYY-MM-DD`);
    } else {
      const [y, m, d] = p.started.split("-").map(Number);
      if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) {
        errors.push(`${at}.started "${p.started}" is not a real calendar date`);
      }
    }
  }
  if (!Array.isArray(p.tags) || !p.tags.every((t) => typeof t === "string" && t && t === t.trim())) {
    errors.push(`${at}.tags must be an array of non-empty trimmed strings`);
  }
  if (seen.has(p.name)) errors.push(`${at}.name "${p.name}" is duplicated`);
  seen.add(p.name);
});

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`projects.json OK (${data.length} projects)`);
