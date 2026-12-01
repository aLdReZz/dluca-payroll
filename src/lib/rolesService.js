import { firestoreDb } from './firebase';
import { doc, getDocFromServer, setDoc, deleteDoc, collection, getDocsFromServer, serverTimestamp } from 'firebase/firestore';

const COLLECTION = 'user_roles';

export async function getUserRole(uid) {
  const snap = await getDocFromServer(doc(firestoreDb, COLLECTION, uid));
  return snap.exists() ? snap.data() : null;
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
    const snap = await getDocsFromServer(collection(firestoreDb, COLLECTION));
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
  const [rolesSnap, invitesSnap] = await Promise.all([
    getDocsFromServer(collection(firestoreDb, COLLECTION)),
    getDocsFromServer(collection(firestoreDb, 'user_invites')),
  ]);
  return !rolesSnap.empty || !invitesSnap.empty;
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
  const snap = await getDocFromServer(doc(firestoreDb, INVITES, email.toLowerCase().trim()));
  return snap.exists() ? snap.data() : null;
}

export async function deleteInvite(email) {
  await deleteDoc(doc(firestoreDb, INVITES, email.toLowerCase().trim()));
}

export async function getAllInvites() {
  try {
    const snap = await getDocsFromServer(collection(firestoreDb, INVITES));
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
  try { await deleteInvite(email); } catch (error) { console.warn('Invite claimed; owner can remove the pending invite.', error.code); }
  return true;
}
