import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { getFunctions } from 'firebase/functions';
import { getMessaging } from 'firebase/messaging';

const firebaseConfig = {
  apiKey: "AIzaSyAQDJXD3ilxvk3yPyQMa22nEw5tWhTinnI",
  authDomain: "dluca-v2.firebaseapp.com",
  projectId: "dluca-v2",
  storageBucket: "dluca-v2.firebasestorage.app",
  messagingSenderId: "709383319818",
  appId: "1:709383319818:web:de4f1bde01dcb88412caf3",
  measurementId: "G-ECT43YVHFE",
};

const app = initializeApp(firebaseConfig);
export const firestoreDb = getFirestore(app);
export const auth = getAuth(app);
export const functions = getFunctions(app);
export const messaging = getMessaging(app);
