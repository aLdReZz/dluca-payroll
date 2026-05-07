import { getToken, onMessage, deleteToken } from 'firebase/messaging';
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { messaging, firestoreDb } from './firebase';

// ─── VAPID key (from Firebase Console > Project Settings > Cloud Messaging > Web Push) ──
const VAPID_KEY = 'BBWwRyIgN-AJ-Pm4gV1bP5d0XJBWaP922tEyxnx4cM4LqbKLG_LlWerX0ldQw-ArUw3kEmytx9KQdf46mxcxWC8';

export async function requestNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  const result = await Notification.requestPermission();
  return result;
}

export async function registerFcmToken(uid, email) {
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

  // Retry Firestore write — auth may need a moment on fresh devices
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await setDoc(doc(firestoreDb, 'fcm_tokens', token), {
        uid,
        email,
        createdAt: serverTimestamp(),
        platform: 'web',
      });
      return token;
    } catch (err) {
      if (attempt < 2) {
        await new Promise(r => setTimeout(r, 1000));
      } else {
        console.warn('[FCM] Token storage failed after 3 retries:', err);
        return null;
      }
    }
  }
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
  if (!('Notification' in window)) return () => {};
  const unsub = onMessage(messaging, (payload) => {
    callback(payload);
  });
  return unsub;
}
