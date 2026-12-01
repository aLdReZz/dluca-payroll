import { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { getUserRole, claimInvite } from '../lib/rolesService';
import { resolveRestaurantAccess } from '../lib/sessionSafety';
const UserRoleContext = createContext(null);
export function UserRoleProvider({ children }) {
  const { user } = useAuth();
  const [access, setAccess] = useState({ uid: '', role: null, employeeId: null, error: '' });
  useEffect(() => {
    let cancelled = false;
    if (!user) return;
    resolveRestaurantAccess(user, { readRole: getUserRole, claimInvite }).then(data => {
      if (!cancelled) setAccess({ uid: user.uid, authUser: user, role: data?.role || null, employeeId: data?.employeeId || null, error: '' });
    }).catch(error => {
      if (!cancelled) setAccess({ uid: user.uid, authUser: user, role: null, employeeId: null, error: 'Could not verify access online. Your restaurant data has not been reset. Reconnect and reload.' });
      console.error('[Access] verification failed:', error);
    });
    return () => { cancelled = true; };
  }, [user]);
  const current = !!user && access.authUser === user;
  const role = current ? access.role : null;
  return <UserRoleContext.Provider value={{ role, employeeId: current ? access.employeeId : null,
    roleLoading: !!user && !current, roleError: current ? access.error : '',
    isOwner: role === 'owner', isStaff: role === 'staff' }}>{children}</UserRoleContext.Provider>;
}
export const useUserRole = () => useContext(UserRoleContext);
