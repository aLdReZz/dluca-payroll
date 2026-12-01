import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useUserRole } from './UserRoleContext';

const NotificationContext = createContext(null);
let notificationModulePromise = null;
const loadNotificationModule = () => notificationModulePromise || (notificationModulePromise = import('../lib/fcm'));
const isNativeRuntime = () => !!window.Capacitor?.isNativePlatform?.();
const initialPermission = () => isNativeRuntime()
  ? 'default'
  : 'Notification' in window ? Notification.permission : 'unsupported';

export function NotificationProvider({ children }) {
  const { user } = useAuth();
  const { role } = useUserRole();
  const [permission, setPermission] = useState(initialPermission);
  const [foregroundState, setForegroundMessage] = useState(null);
  const uid = user?.uid, email = user?.email;
  const foregroundMessage = foregroundState && foregroundState.uid === uid && foregroundState?.role === role ? foregroundState.payload : null;
  const sessionRef = useRef(null);
  const dismissTimer = useRef(null);

  // Push support is outside the critical startup path. Most web sessions have
  // not granted permission, so they never download Firebase Messaging or the
  // native push bridges. Existing subscribers activate after the first paint.
  useEffect(() => {
    clearTimeout(dismissTimer.current);
    if (!uid || !role) return;
    const controller = new AbortController();
    const session = { controller, uid, role, email, activated: false, module: null, unsubscribe: null, idleId: null, timerId: null };
    sessionRef.current = session;

    session.activate = async suppliedModule => {
      const fcm = suppliedModule || await loadNotificationModule();
      if (controller.signal.aborted || sessionRef.current !== session || session.activated) return;
      session.module = fcm;
      session.activated = true;
      session.unsubscribe = fcm.onForegroundMessage(payload => {
        if (controller.signal.aborted || sessionRef.current !== session) return;
        setForegroundMessage({ uid, role, payload });
        clearTimeout(dismissTimer.current);
        dismissTimer.current = setTimeout(() => {
          if (!controller.signal.aborted) setForegroundMessage(null);
        }, 5000);
      });
      await fcm.registerFcmToken(uid, email, { signal: controller.signal });
      const currentPermission = await fcm.readNotificationPermission();
      if (!controller.signal.aborted && sessionRef.current === session) setPermission(currentPermission);
    };

    if (isNativeRuntime() || ('Notification' in window && Notification.permission === 'granted')) {
      if ('requestIdleCallback' in window) session.idleId = window.requestIdleCallback(() => session.activate(), { timeout: 1500 });
      else session.timerId = window.setTimeout(() => session.activate(), 700);
    }

    return () => {
      controller.abort();
      if (session.idleId != null) window.cancelIdleCallback(session.idleId);
      if (session.timerId != null) window.clearTimeout(session.timerId);
      session.unsubscribe?.();
      clearTimeout(dismissTimer.current);
      session.module?.unregisterFcmToken({ signal: controller.signal });
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [uid, email, role]);

  async function enableNotifications() {
    const session = sessionRef.current;
    if (!session || session.controller.signal.aborted) return;
    const fcm = await loadNotificationModule();
    if (sessionRef.current !== session || session.controller.signal.aborted) return;
    session.module = fcm;
    const result = await fcm.requestNotificationPermission();
    if (sessionRef.current !== session || session.controller.signal.aborted) return;
    setPermission(result);
    if (result === 'granted') await session.activate(fcm);
  }

  const dismissMessage = () => { clearTimeout(dismissTimer.current); setForegroundMessage(null); };
  return (
    <NotificationContext.Provider
      value={{ permission, foregroundMessage, enableNotifications, dismissMessage }}
    >
      {children}
      {foregroundMessage && (
        <div
          className="fade-in"
          onClick={dismissMessage}
          style={{
            position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 9999,
            background: 'var(--accent)', color: '#fff', padding: '10px 20px', borderRadius: 10,
            fontSize: 13, fontWeight: 600, cursor: 'pointer', boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
            maxWidth: 360, textAlign: 'center',
          }}
        >
          {foregroundMessage.notification?.title || "D'Luca Bistro"}
          {foregroundMessage.notification?.body && (
            <span style={{ display: 'block', fontWeight: 400, fontSize: 12, opacity: 0.85 }}>
              {foregroundMessage.notification.body}
            </span>
          )}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

// Context consumers intentionally share this module with the provider.
// eslint-disable-next-line react-refresh/only-export-components
export const useNotifications = () => useContext(NotificationContext);
