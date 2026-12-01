import { mergeEdit } from './safeMerge.js';
// Session reads are authoritative. A failed read is never an empty installation.
export async function resolveRestaurantAccess(user, { readRole, claimInvite }) {
  let role = await readRole(user.uid);
  if (!role && user.email && await claimInvite(user.uid, user.email)) role = await readRole(user.uid);
  if (!role || !['owner', 'staff'].includes(role.role)) return null;
  return role;
}

export async function loadRestaurantSession({ role, employeeId, shellOnly = false }, read) {
  if (!['owner', 'staff'].includes(role)) throw new Error('Access must be verified before loading restaurant data.');
  const keys = role === 'owner' ? (shellOnly ? ['employees'] : ['employees', 'staffRecords', 'transactions', 'lineItems']) : ['employees', `attendance_${employeeId}`];
  const values = await Promise.all(keys.map(key => read(key)));
  if (!Array.isArray(values[0])) throw new Error('The shared employee records could not be verified. No defaults have been created.');
  if (role === 'owner' && values.slice(1).some(value => !Array.isArray(value))) throw new Error('The shared records are incomplete. Reload online or ask the owner to review a backup.');
  return role === 'owner'
    ? { employees: values[0], staffRecords: shellOnly ? [] : values[1], transactions: shellOnly ? [] : values[2], lineItems: shellOnly ? [] : values[3] }
    : { employees: values[0], staffRecords: values[1] || [], transactions: [], lineItems: [] };
}

export function mergeChangedAttendance(server, local, changedKeys, keyOf, baseline) {
  if (!Array.isArray(server)) throw new Error('Attendance server read was not verified. Saving is blocked.');
  const changed = new Set(changedKeys);
  const result = server.filter(row => !changed.has(keyOf(row)));
  for (const key of changed) {
    const draft = local.filter(row => keyOf(row) === key);
    const current = server.filter(row => keyOf(row) === key);
    result.push(...(baseline?.has(key) ? mergeEdit(baseline.get(key), draft, current, 'Attendance') : draft));
  }
  return result;
}

// Acknowledging an older save must not erase a newer edit to the same record.
export function acknowledgeVersions(saved, currentVersions, dirtyKeys) {
  for (const [key, version] of saved) if (currentVersions.get(key) === version) dirtyKeys.delete(key);
}

export function mergeEmployees(base, local, server) {
  const baseById = new Map(base.map(e => [e.id, e]));
  const baseSig  = new Map(base.map(e => [e.id, JSON.stringify(e)]));
  const localById  = new Map(local.map(e => [e.id, e]));
  const serverById = new Map(server.map(e => [e.id, e]));
  const changed = new Set(local.filter(e => baseSig.get(e.id) !== JSON.stringify(e)).map(e => e.id));
  const deleted = new Set([...baseSig.keys()].filter(id => !localById.has(id)));
  const order = (arr, known) => arr.map(e => e.id).filter(id => known.has(id)).join('|');
  const reordered = order(base, localById) !== order(local, baseSig);

  const out = [];
  const seen = new Set();
  const push = (id) => {
    if (seen.has(id) || deleted.has(id)) return;
    seen.add(id);
    let e = serverById.get(id);
    if (changed.has(id)) {
      const localRecord = localById.get(id), original = baseById.get(id);
      if (!original) e = localRecord;
      else if (e) {
        e = mergeEdit(original, localRecord, e, 'Employee');
      }
    }
    if (e) out.push(e); // unchanged here + gone on server => deleted elsewhere
  };
  // Keep the server's order unless this client re-ordered the roster.
  const [primary, secondary] = reordered ? [local, server] : [server, local];
  primary.forEach(e => push(e.id));
  secondary.forEach(e => push(e.id));
  return out;
}

