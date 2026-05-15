import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  onAuthStateChanged, signInAnonymously, signInWithCredential, signInWithPopup,
  GoogleAuthProvider, signOut as firebaseSignOut
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { auth, firestoreDb } from '../lib/firebase';

const AuthContext = createContext(null);

function isNative() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform());
}

function isDev() {
  return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
}

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isDev()) {
      let cancelled = false;
      (async () => {
        try {
          const cred = await signInAnonymously(auth);
          if (cancelled) return;
          // Ensure owner role doc exists for this anonymous user
          const roleSnap = await getDoc(doc(firestoreDb, 'user_roles', cred.user.uid));
          if (!roleSnap.exists()) {
            await setDoc(doc(firestoreDb, 'user_roles', cred.user.uid), {
              email: 'dev@dluca.local',
              role: 'owner',
              employeeId: null,
            });
          }
          if (!cancelled) {
            setUser(cred.user);
            setLoading(false);
          }
        } catch (e) {
          console.error('[Dev Auth] Anonymous auth failed:', e);
          if (!cancelled) setLoading(false);
        }
      })();
      return () => { cancelled = true; };
    }

    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsub;
  }, []);

  async function signInWithGoogle() {
    if (isDev()) return;
    if (isNative()) {
      const result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
      if (result.credential?.idToken) {
        const credential = GoogleAuthProvider.credential(result.credential.idToken);
        await signInWithCredential(auth, credential);
      } else {
        throw new Error('No ID token in sign-in result');
      }
    } else {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    }
  }

  async function signOut() {
    if (isDev()) {
      try {
        // Clean up the dev role doc
        if (auth.currentUser) {
          await setDoc(doc(firestoreDb, 'user_roles', auth.currentUser.uid), {
            email: 'dev@dluca.local',
            role: 'owner',
            employeeId: null,
          });
        }
      } catch {}
      await firebaseSignOut(auth);
      return;
    }
    if (isNative()) {
      try { await FirebaseAuthentication.signOut(); } catch {}
    }
    await firebaseSignOut(auth);
  }

  return (
    <AuthContext.Provider value={{ user, loading, signInWithGoogle, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
