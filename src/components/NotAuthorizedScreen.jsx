import React from 'react';
import { useAuth } from '../context/AuthContext';

export default function NotAuthorizedScreen() {
  const { user, signOut } = useAuth();

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      background: '#0f1117', fontFamily: "'Inter', system-ui, sans-serif",
      padding: 24,
    }}>
      <div style={{
        background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 20, padding: '36px 40px', maxWidth: 420, textAlign: 'center',
      }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
        <div style={{ fontSize: 18, fontWeight: 700, color: '#fff', marginBottom: 8 }}>
          Access Restricted
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', marginBottom: 8, lineHeight: 1.6 }}>
          Your Google account <strong style={{ color: 'rgba(255,255,255,0.75)' }}>{user?.email}</strong> is not authorized to access this system.
        </div>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)', marginBottom: 24, lineHeight: 1.5 }}>
          Contact the restaurant owner to get access.
        </div>
        <button
          onClick={signOut}
          style={{
            background: 'rgba(255,255,255,0.08)', color: '#fff', border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 12, padding: '10px 24px',
            fontSize: 14, fontWeight: 600, cursor: 'pointer',
          }}
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}
