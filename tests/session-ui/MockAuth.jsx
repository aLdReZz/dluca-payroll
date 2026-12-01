import { createContext, useContext, useState } from 'react';
const Context = createContext(null);
export function MockAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  return <Context.Provider value={{ user, setUser, loading: false, signOut: () => setUser(null) }}>{children}</Context.Provider>;
}
export const useAuth = () => useContext(Context);
