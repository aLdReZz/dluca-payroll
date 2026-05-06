import { firestoreDb } from './firebase';
import { doc, getDoc, setDoc, deleteDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';

const COLLECTION = 'user_roles';

export async function getUserRole(uid) {
  try {
    const snap = await getDoc(doc(firestoreDb, COLLECTION, uid));
    if (!snap.exists()) return null;
    return snap.data();
  } catch {
    return null;
  }
}

export async function setUserRole(uid, { email, role, employeeId }) {
  await setDoc(doc(firestoreDb, COLLECTION, uid), {
    email,
    role,
    employeeId: employeeId || null,
    updatedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  });
}

export async function getAllUserRoles() {
  try {
    const snap = await getDocs(collection(firestoreDb, COLLECTION));
    const users = [];
    snap.forEach(doc => users.push({ uid: doc.id, ...doc.data() }));
    return users;
  } catch {
    return [];
  }
}

export async function deleteUserRole(uid) {
  await deleteDoc(doc(firestoreDb, COLLECTION, uid));
}

export async function hasAnyUsers() {
  try {
    const [rolesSnap, invitesSnap] = await Promise.all([
      getDocs(collection(firestoreDb, COLLECTION)),
      getDocs(collection(firestoreDb, 'user_invites')),
    ]);
    return !rolesSnap.empty || !invitesSnap.empty;
  } catch {
    return false;
  }
}

// ─── Invites (for pre-registering staff before they log in) ────
const INVITES = 'user_invites';

export async function createInvite(email, employeeId) {
  await setDoc(doc(firestoreDb, INVITES, email.toLowerCase().trim()), {
    email: email.toLowerCase().trim(),
    employeeId,
    createdAt: serverTimestamp(),
  });
}

export async function getInvite(email) {
  try {
    const snap = await getDoc(doc(firestoreDb, INVITES, email.toLowerCase().trim()));
    if (!snap.exists()) return null;
    return snap.data();
  } catch {
    return null;
  }
}

export async function deleteInvite(email) {
  await deleteDoc(doc(firestoreDb, INVITES, email.toLowerCase().trim()));
}

export async function getAllInvites() {
  try {
    const snap = await getDocs(collection(firestoreDb, INVITES));
    const invites = [];
    snap.forEach(doc => invites.push({ id: doc.id, ...doc.data() }));
    return invites;
  } catch {
    return [];
  }
}

export async function claimInvite(uid, email) {
  const invite = await getInvite(email);
  if (!invite) return false;
  await setUserRole(uid, { email, role: 'staff', employeeId: invite.employeeId });
  await deleteInvite(email);
  return true;
}
