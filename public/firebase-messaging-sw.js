importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyAQDJXD3ilxvk3yPyQMa22nEw5tWhTinnI",
  authDomain: "dluca-v2.firebaseapp.com",
  projectId: "dluca-v2",
  storageBucket: "dluca-v2.firebasestorage.app",
  messagingSenderId: "709383319818",
  appId: "1:709383319818:web:de4f1bde01dcb88412caf3",
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const { title, body } = payload.notification || {};
  const url = payload.fcmOptions?.link || '/';

  return self.registration.showNotification(title || "D'Luca Bistro", {
    body: body || '',
    icon: '/badge.png',
    badge: '/badge.png',
    tag: payload.data?.tag || payload.notification?.tag || 'default',
    data: { url },
    requireInteraction: false,
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
