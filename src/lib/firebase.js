import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { getFunctions } from 'firebase/functions';

const firebaseConfig = {
  apiKey: "AIzaSyAQDJXD3ilxvk3yPyQMa22nEw5tWhTinnI",
  authDomain: "dluca-v2.firebaseapp.com",
  projectId: "dluca-v2",
  storageBucket: "dluca-v2.firebasestorage.app",
  messagingSenderId: "709383319818",
  appId: "1:709383319818:web:de4f1bde01dcb88412caf3",
  measurementId: "G-ECT43YVHFE",
};

export const firebaseApp = initializeApp(firebaseConfig);
export const firestoreDb = getFirestore(firebaseApp);
export const auth = getAuth(firebaseApp);
export const functions = getFunctions(firebaseApp);
