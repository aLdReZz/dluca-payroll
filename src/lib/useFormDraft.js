import { useEffect, useLayoutEffect, useRef } from 'react';
import { beginDraft, finishSave } from './saveStatus';
import { requestLeave } from './navigationSafety';
// Drafts stay in the mounted form; warn before browser or route navigation.
// Restaurant records are never cached in localStorage or IndexedDB.
export function useFormDraft(value, active, id, confirmedValue) {
  const baseline = useRef('');
  const opened = useRef(false);
  const previousId = useRef('');
  const confirmed = JSON.stringify(confirmedValue);
  const serialized = JSON.stringify(value);
  useLayoutEffect(() => {
    if (active && (!opened.current || previousId.current !== id)) baseline.current = confirmedValue === undefined ? serialized : confirmed;
    previousId.current = id;
    opened.current = active;
    if (active && serialized !== baseline.current) beginDraft(id); else finishSave(id);
  }, [serialized, active, id, confirmed, confirmedValue]);
  useEffect(() => () => finishSave(id), [id]);
  return () => requestLeave({ draftIds: [id] });
}
