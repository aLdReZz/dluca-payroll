import { createContext, useContext, useState, useEffect } from 'react';
import {
  onAuthStateChanged, signInWithCredential, signInWithPopup,
  GoogleAuthProvider, signOut as firebaseSignOut
} from 'firebase/auth';
import { setWriteSession } from '../lib/writeSafety';
import { auth } from '../lib/firebase';
import { runAfterLeave } from '../lib/navigationSafety';

const AuthContext = createContext(null);

function isNative() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform());
}

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setWriteSession({ uid: '', ready: false });
      setUser(u);
      setLoading(false);
    });
    return unsub;
  }, []);

  async function signInWithGoogle() {
    if (isNative()) {
      // Keep the native authentication bridge out of the web startup bundle.
      // It is only needed after a user starts sign-in inside the Android app.
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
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
    return runAfterLeave(async () => {
      setWriteSession({ uid: '', ready: false });
      if (isNative()) {
        try {
          const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
          await FirebaseAuthentication.signOut();
        } catch {
          // Firebase sign-out below still clears the web session if the native
          // bridge is unavailable or has already released its credentials.
        }
      }
      await firebaseSignOut(auth);
    });
  }

  return (
    <AuthContext.Provider value={{ user, loading, signInWithGoogle, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

// Keep the hook beside its provider so authentication remains a single module.
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
