let session = { uid: '', ready: false };
export function setWriteSession(next) { session = next; }
export function captureWriteSession() { assertWritesReady(); return session; }
export function assertWritesReady(expected) {
  if (expected && expected !== session) throw new Error('The signed-in session changed. This save was cancelled.');
  if (!session.ready || !session.uid) throw new Error('Saving is blocked until your shared records have loaded from the server.');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('You are offline. Reconnect and reload before making changes.');
}
