import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { getUserRole, setUserRole, hasAnyUsers, claimInvite, getInvite } from '../lib/rolesService';

const UserRoleContext = createContext(null);

export function UserRoleProvider({ children }) {
  const { user } = useAuth();
  const [role, setRole] = useState(null);
  const [employeeId, setEmployeeId] = useState(null);
  const [roleLoading, setRoleLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setRole(null);
      setEmployeeId(null);
      setRoleLoading(false);
      return;
    }

    let cancelled = false;

    async function resolve() {
      setRoleLoading(true);
      try {
        const data = await getUserRole(user.uid);
        if (cancelled) return;

        if (data) {
          setRole(data.role);
          setEmployeeId(data.employeeId || null);
        } else {
          // No role doc by UID — try to claim an invite
          const email = user.email || '';
          const invited = email ? await claimInvite(user.uid, email) : false;
          if (cancelled) return;

          if (invited) {
            // Invite claimed — load the newly created role
            const newData = await getUserRole(user.uid);
            if (!cancelled && newData) {
              setRole(newData.role);
              setEmployeeId(newData.employeeId || null);
            }
          } else {
            // No invite — check if any users exist
            const exists = await hasAnyUsers();
            if (cancelled) return;

            if (!exists) {
              // First user ever — auto-assign owner
              await setUserRole(user.uid, {
                email,
                role: 'owner',
                employeeId: null,
              });
              setRole('owner');
              setEmployeeId(null);
            } else {
              // Unauthorized — no role and no invite
              setRole(null);
              setEmployeeId(null);
            }
          }
        }
      } catch {
        if (!cancelled) {
          setRole(null);
          setEmployeeId(null);
        }
      } finally {
        if (!cancelled) setRoleLoading(false);
      }
    }

    resolve();
    return () => { cancelled = true; };
  }, [user]);

  const isOwner = role === 'owner';
  const isStaff = role === 'staff';

  return (
    <UserRoleContext.Provider value={{ role, roleLoading, employeeId, isOwner, isStaff }}>
      {children}
    </UserRoleContext.Provider>
  );
}

export const useUserRole = () => useContext(UserRoleContext);
