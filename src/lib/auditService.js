import { firestoreDb } from './firebase';
import { doc, setDoc, collection, getDocs, query, orderBy, serverTimestamp } from 'firebase/firestore';

const COLLECTION = 'audit_log';

export async function logAction(uid, email, displayName, action, target, details = {}) {
  try {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(firestoreDb, COLLECTION, id), {
      uid,
      email,
      displayName: displayName || email,
      action,
      target,
      details,
      timestamp: serverTimestamp(),
    });
  } catch (err) {
    console.warn('[Audit] Failed to log action:', err);
  }
}

export async function getAuditLogs(limit = 200) {
  try {
    const q = query(collection(firestoreDb, COLLECTION), orderBy('timestamp', 'desc'));
    const snap = await getDocs(q);
    const logs = [];
    snap.forEach(doc => {
      const data = doc.data();
      logs.push({
        id: doc.id,
        ...data,
        timestamp: data.timestamp?.toDate?.() || new Date(),
      });
    });
    return logs.slice(0, limit);
  } catch {
    return [];
  }
}

export async function getAuditLogsForEmployee(employeeName, limit = 100) {
  try {
    const all = await getAuditLogs(500);
    return all
      .filter(log =>
        log.target === employeeName ||
        (log.details?.employeeName === employeeName) ||
        (log.details?.staff === employeeName) ||
        (log.details?.empName === employeeName)
      )
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function getAuditLogsForActions(actions, limit = 100) {
  try {
    const all = await getAuditLogs(500);
    const actionSet = new Set(actions);
    return all.filter(log => actionSet.has(log.action)).slice(0, limit);
  } catch {
    return [];
  }
}
