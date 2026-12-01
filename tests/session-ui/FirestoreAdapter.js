// Entirely in-memory adapter: these tests cannot connect to production Firebase.
export const fixture = new Map([
  ['user_roles/owner', { role: 'owner', email: 'owner@example.test' }],
  ['app_data/employees', { items: [{ id: 'e1', firstName: 'Current Employee', rate: 60 }] }],
  ['app_data/staffRecords__meta', { total: 1, chunkCount: 1 }],
  ['app_data/staffRecords__chunk_0', { items: [{ staff: 'Current Employee', inDate: '2026-10-20', paidMinutes: 480 }] }],
  ['app_data/transactions__meta', { total: 1, chunkCount: 1 }],
  ['app_data/transactions__chunk_0', { items: [{ id: 'current-sale', amount: 200 }] }],
  ['app_data/lineItems__meta', { total: 1, chunkCount: 1 }],
  ['app_data/lineItems__chunk_0', { items: [{ id: 'current-item', amount: 200 }] }],
  ['app_data/ledgerEntries', { items: [{ id: 'old-entry', amount: 100 }] }],
  ['ledgerEntries/current-entry', { id: 'current-entry', amount: 200, type: 'income', account: 'Cash' }],
  ['chartOfAccounts/sales', { id: 'sales', name: 'Cash sales' }],
]);
export const stats = { writes: 0, online: true, delayed: false, collectionError: false };
export const doc = (_db, col, id) => `${col}/${id}`;
export const collection = (_db, name) => name;
const listeners = new Set();
function emit() { for (const listener of listeners) listener(); }
const snapshot = path => ({ id: path.split('/').at(-1), exists: () => fixture.has(path), data: () => structuredClone(fixture.get(path)), metadata: { fromCache: false, hasPendingWrites: false } });
export async function getDocFromServer(path) {
  const captured = snapshot(path); // Deliberately allows a stale response to arrive late.
  if (!stats.online) throw Error('isolated offline failure');
  if (stats.delayed) await new Promise(resolve => setTimeout(resolve, 1200));
  return captured;
}
export async function getDocsFromServer(name) {
  if (!stats.online) throw Error('isolated offline failure');
  const docs = [...fixture.keys()].filter(path => path.startsWith(`${name}/`)).map(snapshot);
  return { docs, empty: !docs.length, forEach: fn => docs.forEach(fn) };
}
export function onSnapshot(path, options, next, error) {
  let cancelled = false;
  const listener = async () => {
    try {
      if (!stats.online || stats.collectionError) throw Error('isolated server failure');
      const value = path.includes('/') ? snapshot(path) : { ...await getDocsFromServer(path), metadata: { fromCache: false, hasPendingWrites: false } };
      if (!cancelled) next(value);
    } catch (failure) { if (!cancelled && error) error(failure); }
  };
  listeners.add(listener); Promise.resolve().then(listener);
  return () => { cancelled = true; listeners.delete(listener); };
}
export async function setDoc(path, value) { if (!stats.online) throw Error('offline'); fixture.set(path, structuredClone(value)); stats.writes++; emit(); }
export async function deleteDoc(path) { if (!stats.online) throw Error('offline'); fixture.delete(path); stats.writes++; emit(); }
export function writeBatch() {
  const pending = [];
  return { set: (path, value) => pending.push([path, value]), delete: path => pending.push([path]), commit: async () => { if (!stats.online) throw Error('offline'); for (const [path, value] of pending) { value ? fixture.set(path, value) : fixture.delete(path); stats.writes++; emit(); } } };
}
export async function runTransaction(_db, work) {
  const batch = writeBatch();
  const value = await work({ get: getDocFromServer, set: batch.set, delete: batch.delete });
  await batch.commit(); return value;
}
export const serverTimestamp = () => 'test-time';
export const query = value => value;
export const orderBy = () => null;
export const getDocs = getDocsFromServer;
export const where = () => null;

export function notifyFixture() { emit(); }
