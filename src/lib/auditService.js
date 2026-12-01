import { firestoreDb } from './firebase';
import { doc, setDoc, collection, getDocs, query, orderBy, serverTimestamp, where, or, limit, startAfter, documentId } from 'firebase/firestore';

import { createAuditHistoryReader } from './auditHistory';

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
  } catch {
    // Audit logging failure is non-critical
  }
}

export const readAuditPage = createAuditHistoryReader({ collection, getDocs, query, orderBy, where, or, limit, startAfter, documentId }, firestoreDb);

export async function getAuditLogs(pageSize = 200) {
  return (await readAuditPage({ pageSize })).logs;
}
export async function getAuditLogsForEmployee(employeeName, pageSize = 100) {
  return (await readAuditPage({ employeeName, pageSize })).logs;
}
export async function getAuditLogsForActions(actions, pageSize = 100) {
  return (await readAuditPage({ actions, pageSize })).logs;
}
