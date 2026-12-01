import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker } from 'react-router-dom';
import { getSaveStatus, subscribeSaves } from '../lib/saveStatus';
import { leaveStatus, needsLeaveConfirmation, registerLeavePrompt, requestLeave } from '../lib/navigationSafety';

export default function UnsavedChangesGuard() {
  const dialog = useRef(null);
  const pending = useRef(null);
  const [request, setRequest] = useState(null);
  const [, refresh] = useState(0);
  const shouldBlock = useCallback(() => needsLeaveConfirmation(), []);
  const blocker = useBlocker(shouldBlock);

  useEffect(() => subscribeSaves(() => refresh(value => value + 1)), []);
  useEffect(() => {
    const unregister = registerLeavePrompt(options => {
      if (pending.current) {
        // Repeated Back presses share one decision. A route/logout request
        // broadens a form-only dismissal so no other draft is overlooked.
        if (!options.draftIds) setRequest({});
        return pending.current.promise;
      }
      let resolve;
      const promise = new Promise(complete => { resolve = complete; });
      pending.current = { resolve, promise };
      setRequest(options);
      return promise;
    });
    return () => { unregister(); pending.current?.resolve(false); pending.current = null; };
  }, []);

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let active = true;
    requestLeave().then(allowed => {
      if (!active) return;
      if (allowed) blocker.proceed(); else blocker.reset();
    });
    return () => { active = false; };
  }, [blocker]);

  useEffect(() => {
    const protect = event => {
      if (!needsLeaveConfirmation(getSaveStatus())) return;
      event.preventDefault(); event.returnValue = '';
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, []);

  useEffect(() => {
    if (!request) return;
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, [request]);

  function finish(accepted) {
    if (accepted && leaveStatus(request || {}).pending) return;
    const resolve = pending.current?.resolve;
    pending.current = null;
    setRequest(null);
    resolve?.(accepted);
  }
  if (!request) return null;
  const status = leaveStatus(request);
  const dirty = needsLeaveConfirmation(status);
  return createPortal(<dialog ref={dialog} aria-labelledby="leave-title" aria-describedby="leave-description"
    onCancel={event => { event.preventDefault(); finish(false); }}
    onKeyDown={event => event.stopPropagation()}
    style={{ background: 'var(--bg-2)', color: 'var(--text-1)', fontFamily: 'var(--font)', margin: 'auto', border: '1px solid var(--border)', borderRadius: 14, padding: 24, maxWidth: 420, width: 'calc(100% - 32px)' }}>
    <h2 id="leave-title" style={{ fontSize: 18, fontWeight: 500, margin: '0 0 12px' }}>{status.pending ? 'Changes are still saving' : dirty ? 'Leave unsaved changes?' : 'Changes are saved'}</h2>
    <p id="leave-description" style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-2)' }}>{status.pending
      ? 'Keep this page open until saving finishes. Your changes have not been confirmed yet.'
      : !dirty ? 'Your changes have been saved. You can leave this page.'
      : status.errors.length ? 'Some changes could not be saved. Keep editing to review and retry, or leave and discard unsaved edits.'
        : 'Your edits have not been saved. Keep editing, or leave and discard them.'}</p>
    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
      <button type="button" className="btn btn-ghost" autoFocus onClick={() => finish(false)}>Keep editing</button>
      <button type="button" className="btn btn-primary" disabled={status.pending} onClick={() => finish(true)}>{dirty ? 'Leave and discard' : 'Leave page'}</button>
    </div>
  </dialog>, document.body);
}
