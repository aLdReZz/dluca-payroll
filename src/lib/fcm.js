import { getToken, onMessage, deleteToken } from 'firebase/messaging';
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { messaging, firestoreDb } from './firebase';

// ─── VAPID key (from Firebase Console > Project Settings > Cloud Messaging > Web Push) ──
const VAPID_KEY = 'BBWwRyIgN-AJ-Pm4gV1bP5d0XJBWaP922tEyxnx4cM4LqbKLG_LlWerX0ldQw-ArUw3kEmytx9KQdf46mxcxWC8';

let nativeUnsubs = [];

function isNative() {
  try {
    const { Capacitor } = require('@capacitor/core');
    return Capacitor.isNativePlatform();
  } catch { return false; }
}

// ─── Web push ─────────────────────────────────────────────────────────────────

export async function requestNotificationPermission() {
  if (isNative()) return 'granted'; // native handles its own permission
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  const result = await Notification.requestPermission();
  return result;
}

async function saveTokenToFirestore(token, uid, email, platform) {
  try {
    await setDoc(doc(firestoreDb, 'fcm_tokens', token), {
      uid,
      email,
      createdAt: serverTimestamp(),
      platform,
    });
    console.log('[FCM] Token saved:', platform, token.slice(0, 20) + '...');
  } catch (err) {
    console.warn('[FCM] Firestore write failed:', err);
  }
}

export async function registerFcmToken(uid, email) {
  if (isNative()) return registerNativeToken(uid, email);
  if (!('Notification' in window)) return null;
  if (Notification.permission !== 'granted') return null;

  let token;
  try {
    token = await getToken(messaging, { vapidKey: VAPID_KEY });
  } catch (err) {
    console.warn('[FCM] getToken failed:', err);
    return null;
  }
  if (!token) return null;

  await saveTokenToFirestore(token, uid, email, 'web');
  return token;
}

export async function unregisterFcmToken() {
  try {
    const token = await getToken(messaging, { vapidKey: VAPID_KEY });
    if (token) {
      await deleteDoc(doc(firestoreDb, 'fcm_tokens', token)).catch(() => {});
      await deleteToken(messaging).catch(() => {});
    }
  } catch {
    // best-effort cleanup
  }
}

export function onForegroundMessage(callback) {
  if (isNative()) {
    // Native foreground listener — returns unsubscribe
    const { PushNotifications } = require('@capacitor/push-notifications');
    const listener = PushNotifications.addListener('pushNotificationReceived', (notif) => {
      callback({
        notification: {
          title: notif.title,
          body: notif.body,
        },
        data: notif.data,
      });
    });
    nativeUnsubs.push(listener);
    return () => {
      listener.remove();
      nativeUnsubs = nativeUnsubs.filter(l => l !== listener);
    };
  }

  if (!('Notification' in window)) return () => {};
  const unsub = onMessage(messaging, (payload) => {
    callback(payload);
  });
  return unsub;
}

// ─── Native (Capacitor) push ──────────────────────────────────────────────────

export async function registerNativeToken(uid, email) {
  try {
    const { PushNotifications } = require('@capacitor/push-notifications');

    // Request permission
    const perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') {
      console.warn('[FCM] Native permission denied');
      return null;
    }

    // Register with FCM
    await PushNotifications.register();

    // Wait for the registration token
    return new Promise((resolve) => {
      const regListener = PushNotifications.addListener('registration', async (tok) => {
        regListener.remove();
        await saveTokenToFirestore(tok.value, uid, email, 'android');
        resolve(tok.value);
      });

      // Timeout after 15s
      setTimeout(() => {
        regListener.remove();
        resolve(null);
      }, 15000);

      PushNotifications.addListener('registrationError', (err) => {
        console.error('[FCM] Native registration error:', err);
        regListener.remove();
        resolve(null);
      });
    });
  } catch (err) {
    console.warn('[FCM] Native push init failed:', err);
    return null;
  }
}
