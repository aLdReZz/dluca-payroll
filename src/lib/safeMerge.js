// Three-way merge: untouched fields come from the server; conflicting edits
// stop the save instead of silently replacing another person's correction.
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(key => [key, canonical(v[key])])) : v;
export const sameValue = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const same = sameValue;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const keyOf = row => row?.id ?? (row?.effectiveDate ? `${row.effectiveDate}|${row.createdAt || ''}` : null);
export function mergeEdit(base, draft, current, path = 'record') {
  if (same(base, draft)) return current;
  if (same(base, current) || same(draft, current)) return draft;
  if (Array.isArray(base) && Array.isArray(draft) && Array.isArray(current)
    && [...base, ...draft, ...current].every(row => keyOf(row) != null)) {
    const before = new Map(base.map(row => [keyOf(row), row]));
    const after = new Map(draft.map(row => [keyOf(row), row]));
    const server = new Map(current.map(row => [keyOf(row), row]));
    for (const [id, value] of before) {
      if (!after.has(id)) {
        if (server.has(id) && !same(server.get(id), value)) throw new Error(`${path} changed on another device. Reload and review before saving.`);
        server.delete(id);
      }
    }
    for (const [id, value] of after) {
      if (!before.has(id)) {
        if (server.has(id) && !same(server.get(id), value)) throw new Error(`${path} has a conflicting addition. Reload before saving.`);
        server.set(id, value);
      } else if (!same(before.get(id), value)) {
        if (!server.has(id)) throw new Error(`${path} was deleted on another device. Reload before saving.`);
        server.set(id, mergeEdit(before.get(id), value, server.get(id), `${path}.${id}`));
      }
    }
    return [...server.values()];
  }
  if (object(base) && object(draft) && object(current)) {
    const out = { ...current };
    for (const key of new Set([...Object.keys(base), ...Object.keys(draft)])) {
      if (same(base[key], draft[key])) continue;
      const next = mergeEdit(base[key], draft[key], current[key], `${path}.${key}`);
      if (next === undefined) delete out[key]; else out[key] = next;
    }
    return out;
  }
  throw new Error(`${path} changed on another device. Reload and review before saving.`);
}
export function changedFields(base, draft) {
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) => key !== 'id' && !same(value, base?.[key])));
}
