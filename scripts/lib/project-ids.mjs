// The card id rule, kept in step with projectId() in app.js (tests/project-ids.test.mjs checks the two agree).
export function projectId(name) {
  return "project-" + name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

// Groups of entries that share one card id: [{ id, names: [...], indexes: [...] }], in first-seen order.
export function findIdCollisions(projects) {
  const byId = new Map();
  projects.forEach((p, index) => {
    const id = projectId(p.name);
    if (!byId.has(id)) byId.set(id, { id, names: [], indexes: [] });
    byId.get(id).names.push(p.name);
    byId.get(id).indexes.push(index);
  });
  return [...byId.values()].filter((group) => group.names.length > 1);
}
