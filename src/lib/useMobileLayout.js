import { useSyncExternalStore } from 'react';
const query = '(max-width: 900px)';
function subscribe(onChange) {
  const media = window.matchMedia(query);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
const snapshot = () => window.matchMedia(query).matches;
const serverSnapshot = () => false;
export const useMobileLayout = () => useSyncExternalStore(subscribe, snapshot, serverSnapshot);
