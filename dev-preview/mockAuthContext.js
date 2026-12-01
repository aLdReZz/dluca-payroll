// Preview-only stand-in for the signed-in user.
export const useAuth = () => ({ user: { uid: 'preview', email: 'preview@example.com', displayName: 'Preview' } })
export const AuthProvider = ({ children }) => children
