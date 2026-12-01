import { firestoreDb, functions } from './firebase';
import { collection, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { assertWritesReady } from './writeSafety';
import { trackSave } from './saveStatus';
export async function saveMyMobile(mobile, originalMobile) {
  assertWritesReady();
  return trackSave(httpsCallable(functions, 'updateMyProfile')({ mobile, originalMobile }));
}
export function subscribePayslips(employeeId, onChange, onError, options = {}) {
  const max = Number.isInteger(options.max) ? Math.max(1, Math.min(500, options.max)) : 25;
  return onSnapshot(query(collection(firestoreDb, 'publishedPayslips'), where('employeeId', '==', String(employeeId)), orderBy('end', 'desc'), limit(max + 1)), { includeMetadataChanges: true }, snapshot => {
    if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
      const rows = snapshot.docs.map(d => ({ ...d.data(), id: d.id }));
      onChange(rows.slice(0, max), { hasMore: rows.length > max });
    }
  }, onError);
}

export async function readMySession() {
  const result = await httpsCallable(functions, 'getMyProfile')({});
  if (!Array.isArray(result.data.attendance)) throw new Error('Your attendance could not be verified online.');
  return { employees: result.data.employee ? [result.data.employee] : [], staffRecords: result.data.attendance };
}
