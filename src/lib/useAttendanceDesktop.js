import { useSyncExternalStore } from 'react';
// Match attendance's existing CSS breakpoint, including fractional viewport widths.
const query = '(min-width: 600px)';
function subscribe(onChange) {
  const media = window.matchMedia(query);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
const snapshot = () => window.matchMedia(query).matches;
export const useAttendanceDesktop = () => useSyncExternalStore(subscribe, snapshot, () => true);
