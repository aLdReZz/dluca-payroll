// Capacitor listener handles are asynchronous. Remove only handles owned by this
// operation, including handles that arrive after cancellation or an early event.
export function listenNativePush(push, event, callback) {
  let closed = false;
  let handle;
  const remove = value => { Promise.resolve().then(() => value?.remove()).catch(() => {}); };
  Promise.resolve().then(() => push.addListener(event, value => {
    if (!closed) callback(value);
  })).then(value => {
    if (closed) remove(value);
    else handle = value;
  }).catch(() => {});
  return () => {
    if (closed) return;
    closed = true;
    if (handle) remove(handle);
    handle = undefined;
  };
}

// No Firebase writes here: this operation only obtains a native token. The
// caller checks the current authenticated session before associating it.
export function waitForNativeToken(push, { signal, isCurrent = () => true, timeoutMs = 15000, timers = globalThis } = {}) {
  if (signal?.aborted || !isCurrent()) return Promise.resolve(null);
  return new Promise(resolve => {
    let done = false;
    let registerStarted = false;
    const handles = new Set();
    const remove = handle => { Promise.resolve().then(() => handle?.remove()).catch(() => {}); };
    const finish = token => {
      if (done) return;
      done = true;
      timers.clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      for (const handle of handles) remove(handle);
      handles.clear();
      resolve(token && !signal?.aborted && isCurrent() ? token : null);
    };
    const abort = () => finish(null);
    const timeout = timers.setTimeout(abort, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    const attach = async (event, listener) => {
      const handle = await push.addListener(event, listener);
      if (done || signal?.aborted || !isCurrent()) { remove(handle); finish(null); return false; }
      handles.add(handle);
      return true;
    };
    (async () => {
      try {
        const permission = await push.requestPermissions();
        if (done || signal?.aborted || !isCurrent() || permission.receive !== 'granted') { finish(null); return; }
        if (!await attach('registration', token => { if (registerStarted) finish(typeof token?.value === 'string' ? token.value : null); })) return;
        if (!await attach('registrationError', () => { if (registerStarted) finish(null); })) return;
        if (done || signal?.aborted || !isCurrent()) { finish(null); return; }
        registerStarted = true;
        await push.register();
      } catch { finish(null); }
    })();
  });
}
