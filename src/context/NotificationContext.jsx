import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useUserRole } from './UserRoleContext';
import {
  requestNotificationPermission,
  registerFcmToken,
  unregisterFcmToken,
  onForegroundMessage,
} from '../lib/fcm';

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const { user } = useAuth();
  const { role } = useUserRole();
  const [permission, setPermission] = useState(() => {
    try {
      const { Capacitor } = require('@capacitor/core');
      if (Capacitor.isNativePlatform()) return 'granted';
    } catch {}
    return 'Notification' in window ? Notification.permission : 'unsupported';
  });
  const [foregroundMessage, setForegroundMessage] = useState(null);
  const wasLoggedIn = useRef(false);

  // Register token when user + role are ready
  useEffect(() => {
    if (!user || !role) return;
    wasLoggedIn.current = true;
    registerFcmToken(user.uid, user.email);
  }, [user, role]);

  // Listen for foreground messages
  useEffect(() => {
    if (!user) return;
    return onForegroundMessage((payload) => {
      setForegroundMessage(payload);
      setTimeout(() => setForegroundMessage(null), 5000);
    });
  }, [user]);

  // Clean up token on actual logout (not on initial mount)
  useEffect(() => {
    if (user) { wasLoggedIn.current = true; return; }
    if (!wasLoggedIn.current) return; // still loading auth, don't reset
    unregisterFcmToken();
    setPermission('default');
    wasLoggedIn.current = false;
  }, [user]);

  async function enableNotifications() {
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted' && user && role) {
      await registerFcmToken(user.uid, user.email);
    }
  }

  return (
    <NotificationContext.Provider
      value={{ permission, foregroundMessage, enableNotifications, dismissMessage: () => setForegroundMessage(null) }}
    >
      {children}
      {foregroundMessage && (
        <div
          className="fade-in"
          onClick={() => setForegroundMessage(null)}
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

export const useNotifications = () => useContext(NotificationContext);
