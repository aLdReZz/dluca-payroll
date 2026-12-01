import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { AppProvider } from './context/AppContext'
import { AuthProvider } from './context/AuthContext'
import { UserRoleProvider } from './context/UserRoleContext'
import { NotificationProvider } from './context/NotificationContext'
import { InstallProvider } from './context/InstallContext'
import './index.css'
import App from './App.jsx'

const router = createBrowserRouter([{ path: '*', element: (
  <AuthProvider>
    <UserRoleProvider>
      <AppProvider>
        <NotificationProvider>
          <InstallProvider>
            <App />
          </InstallProvider>
        </NotificationProvider>
      </AppProvider>
    </UserRoleProvider>
  </AuthProvider>
)}]);

createRoot(document.getElementById('root')).render(
  <StrictMode><RouterProvider router={router} /></StrictMode>,
)

// Register service worker for PWA (offline support + installability)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .catch(() => {});
  });
}
