import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  onAuthStateChanged, signInWithPopup, signInWithCredential,
  GoogleAuthProvider, signOut as firebaseSignOut, setPersistence, browserLocalPersistence
} from 'firebase/auth';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { auth } from '../lib/firebase';

const AuthContext = createContext(null);

function isNative() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform());
}

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsub;
  }, []);

  async function signInWithGoogle() {
    if (isNative()) {
      let result;
      try {
        result = await FirebaseAuthentication.signInWithGoogle();
      } catch (err) {
        if (err.message?.includes('no credentials available')) {
          result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
        } else {
          throw err;
        }
      }
      if (result.credential?.idToken) {
        const credential = GoogleAuthProvider.credential(result.credential.idToken);
        await signInWithCredential(auth, credential);
      } else {
        throw new Error('No ID token in sign-in result');
      }
    } else {
      const provider = new GoogleAuthProvider();
      await setPersistence(auth, browserLocalPersistence);
      await signInWithPopup(auth, provider);
    }
  }

  async function signOut() {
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
