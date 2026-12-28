// 2DCAD — object groups. doc.groups: [{ name, ids:[entity id], desc?, unnamed?:true (named *A1, *A2 …), off?:true (not selectable as a group) }]
// With PICKSTYLE 1 (the default) picking one member picks the whole group. Pure module.

export const validName = (s) => /^[A-Za-z0-9 _\-$]{1,255}$/.test(s);
export const findGroup = (doc, name) => (doc.groups || []).find((g) => g.name.toUpperCase() === String(name).toUpperCase()) || null;
export function anonName(doc) { const used = new Set((doc.groups || []).map((g) => g.name)); for (let i = 1; ; i++) if (!used.has(`*A${i}`)) return `*A${i}`; }
export function groupsContaining(doc, ids) { const s = new Set(ids); return (doc.groups || []).filter((g) => g.ids.some((id) => s.has(id))); }

/** ids plus every member of a selectable group that holds one of them. */
export function expandIds(doc, ids) {
  const gs = doc.groups;
  if (!gs || !gs.length || !ids.length) return ids;
  const out = new Set(ids);
  for (const g of gs) { if (g.off) continue; if (g.ids.some((id) => out.has(id))) for (const id of g.ids) out.add(id); }
  return [...out];
}

/** Drop members that no longer exist, and groups left empty. Returns the same array when nothing changed. */
export function prune(groups, has) {
  if (!groups || !groups.length) return groups;
  let changed = false;
  const out = [];
  for (const g of groups) {
    const ids = g.ids.filter(has);
    if (ids.length !== g.ids.length) changed = true;
    if (ids.length) out.push(ids.length === g.ids.length ? g : { ...g, ids }); else changed = true;
  }
  return changed ? out : groups;
}

/** After COPY / ARRAY etc.: copy group membership for new objects made from members (mapping old id → new id). */
export function copyGroups(doc, map) {
  const add = [];
  for (const g of doc.groups || []) {
    if (!g.ids.every((id) => map.has(id))) continue;
    add.push({ name: anonName({ groups: [...(doc.groups || []), ...add] }), unnamed: true, ids: g.ids.map((id) => map.get(id)), ...(g.desc ? { desc: g.desc } : {}) });
  }
  return add;
}
