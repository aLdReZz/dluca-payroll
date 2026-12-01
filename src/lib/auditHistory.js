// Injectable Firestore boundary: tests can verify query bounds using the real
// emulator without initializing browser authentication or messaging.
export function createAuditHistoryReader(api, database) {
  return async function readAuditPage({ actions, employeeName, pageSize = 100, cursor = null } = {}) {
    const size = Number.isFinite(pageSize) ? Math.max(1, Math.min(200, Math.trunc(pageSize))) : 100;
    const constraints = [];
    if (actions !== undefined && employeeName !== undefined) throw new Error('Choose an activity page or an employee filter.');
    if (actions !== undefined) {
      const values = [...new Set(actions)].filter(value => typeof value === 'string' && value);
      if (!values.length) return { logs: [], nextCursor: null };
      if (values.length > 30) throw new Error('Too many activity filters.');
      constraints.push(api.where('action', 'in', values));
    }
    if (employeeName !== undefined) {
      if (typeof employeeName !== 'string' || !employeeName.trim()) return { logs: [], nextCursor: null };
      constraints.push(api.or(...['target', 'details.employeeName', 'details.staff', 'details.empName']
        .map(field => api.where(field, '==', employeeName))));
    }
    constraints.push(api.orderBy('timestamp', 'desc'), api.orderBy(api.documentId(), 'desc'));
    if (cursor) constraints.push(api.startAfter(cursor.timestamp, cursor.id));
    constraints.push(api.limit(size + 1)); // one lookahead, never the whole history
    const snapshot = await api.getDocs(api.query(api.collection(database, 'audit_log'), ...constraints));
    const documents = snapshot.docs.slice(0, size);
    const last = documents.at(-1);
    return {
      logs: documents.map(document => {
        const data = document.data();
        return { ...data, id: document.id, timestamp: data.timestamp?.toDate?.() || new Date(0) };
      }),
      // Retain only the cursor fields, not an entire snapshot/history page.
      nextCursor: snapshot.docs.length > size && last ? { timestamp: last.data().timestamp, id: last.id } : null,
    };
  };
}
