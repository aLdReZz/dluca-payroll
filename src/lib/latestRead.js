// Invalidate immediately when a newer event arrives, before its debounce expires.
// Old successes and failures must not change the current session's screen.
export function createLatestRead() {
  let revision = 0;
  let disposed = false;
  return {
    begin() {
      const ownRevision = ++revision;
      return () => !disposed && revision === ownRevision;
    },
    dispose() { disposed = true; revision++; },
  };
}
