import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { getMessaging, getToken, onMessage, deleteToken } from 'firebase/messaging';
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { auth, firebaseApp, firestoreDb } from './firebase';
import { listenNativePush, waitForNativeToken } from './nativePush';

// Public Web Push application-server key; this is not an authentication secret.
const VAPID_KEY = 'BBWwRyIgN-AJ-Pm4gV1bP5d0XJBWaP922tEyxnx4cM4LqbKLG_LlWerX0ldQw-ArUw3kEmytx9KQdf46mxcxWC8';
let activeRegistration = null;
let registrationCleanup = Promise.resolve();
let messagingInstance = null;
const messaging = () => messagingInstance || (messagingInstance = getMessaging(firebaseApp));
export const isNativeNotifications = () => Capacitor.isNativePlatform();

export async function requestNotificationPermission() {
  if (isNativeNotifications()) {
    try { return (await PushNotifications.requestPermissions()).receive; }
    catch { return 'denied'; }
  }
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export async function readNotificationPermission() {
  if (isNativeNotifications()) {
    try { return (await PushNotifications.checkPermissions()).receive; }
    catch { return 'default'; }
  }
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

async function saveTokenToFirestore(token, attempt, platform) {
  if (!attempt.isCurrent()) return false;
  try {
    await setDoc(doc(firestoreDb, 'fcm_tokens', token), {
      uid: attempt.uid, email: attempt.email, createdAt: serverTimestamp(), platform,
    });
    if (!attempt.isCurrent()) return false;
    attempt.token = token;
    return true;
  } catch { return false; } // Push must never block login or business-data saves.
}

async function registerToken(uid, email, native, { signal } = {}) {
  if (!uid || signal?.aborted || auth.currentUser?.uid !== uid) return null;
  activeRegistration?.controller.abort();
  const controller = new AbortController();
  const attempt = { uid, email, controller, sourceSignal: signal, native };
  attempt.isCurrent = () => activeRegistration === attempt && !controller.signal.aborted && auth.currentUser?.uid === uid;
  activeRegistration = attempt;
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    // An older logout's token cleanup must finish before any new registration.
    await registrationCleanup;
    if (!attempt.isCurrent()) return null;
    let token;
    if (native) {
      token = await waitForNativeToken(PushNotifications, { signal: controller.signal, isCurrent: attempt.isCurrent });
    } else {
      if (!('Notification' in window) || Notification.permission !== 'granted') return null;
      token = await getToken(messaging(), { vapidKey: VAPID_KEY });
    }
    if (!token || !attempt.isCurrent()) return null;
    return await saveTokenToFirestore(token, attempt, native ? 'android' : 'web') ? token : null;
  } catch { return null; }
  finally { signal?.removeEventListener('abort', abort); }
}

export function registerFcmToken(uid, email, options) {
  return registerToken(uid, email, isNativeNotifications(), options);
}
export function registerNativeToken(uid, email, options) {
  return registerToken(uid, email, true, options);
}

export function unregisterFcmToken({ signal } = {}) {
  const attempt = activeRegistration;
  // An obsolete effect or async callback cannot unregister the new session.
  if (signal && attempt?.sourceSignal !== signal) return Promise.resolve();
  activeRegistration = null;
  attempt?.controller.abort();
  const native = attempt?.native ?? isNativeNotifications();
  registrationCleanup = registrationCleanup.then(async () => {
    if (attempt?.token && auth.currentUser?.uid === attempt.uid) {
      await deleteDoc(doc(firestoreDb, 'fcm_tokens', attempt.token)).catch(() => {});
    }
    if (native) await PushNotifications.unregister();
    // Use the captured token, never a new user's getToken result. New token
    // acquisition waits for this cleanup, including on a fast web relogin.
    else if (attempt?.token) await deleteToken(messaging());
  }).catch(() => {});
  return registrationCleanup;
}

export function onForegroundMessage(callback) {
  if (isNativeNotifications()) return listenNativePush(PushNotifications, 'pushNotificationReceived', notif => callback({
    notification: { title: notif.title, body: notif.body }, data: notif.data,
  }));
  if (!('Notification' in window)) return () => {};
  return onMessage(messaging(), callback);
}
