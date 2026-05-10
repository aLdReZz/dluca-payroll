import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

/* ─── Floating orb component ─────────────────────────────── */
function Orb({ style }) {
  return <div style={{ position: 'absolute', borderRadius: '50%', filter: 'blur(80px)', pointerEvents: 'none', ...style }} />;
}

/* ─── Animated feature pill ──────────────────────────────── */
function FeaturePill({ icon, label, delay = 0 }) {
  return (
    <div style={{
      display: 'inline-flex', alignItems: 'center', gap: 8,
      background: 'rgba(255,255,255,0.06)',
      border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 99, padding: '7px 14px',
      fontSize: 12, fontWeight: 500, color: 'rgba(255,255,255,0.7)',
      animation: `loginFadeUp 0.5s ease ${delay}ms both`,
      backdropFilter: 'blur(8px)',
    }}>
      <span style={{ fontSize: 14 }}>{icon}</span>
      {label}
    </div>
  );
}

export default function Login() {
  const { signInWithGoogle } = useAuth();
  const [hovered, setHovered] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function handleSignIn() {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(e?.message || String(e));
      setLoading(false);
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      fontFamily: "'Inter', system-ui, sans-serif",
      background: '#0c0c10',
      overflow: 'hidden',
    }}>
      <style>{`
        @keyframes loginFadeUp {
          from { opacity: 0; transform: translateY(16px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes loginFloat {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          33%       { transform: translateY(-18px) rotate(1deg); }
          66%       { transform: translateY(-8px) rotate(-1deg); }
        }
        @keyframes loginPulse {
          0%, 100% { opacity: 0.6; transform: scale(1); }
          50%       { opacity: 1;   transform: scale(1.08); }
        }
        @keyframes loginSpin {
          to { transform: rotate(360deg); }
        }
        @keyframes loginShimmer {
          0%   { background-position: -200% 0; }
          100% { background-position:  200% 0; }
        }
        @keyframes loginGlow {
          0%, 100% { box-shadow: 0 0 30px rgba(91,156,255,0.3), 0 8px 32px rgba(0,0,0,0.4); }
          50%       { box-shadow: 0 0 60px rgba(91,156,255,0.5), 0 8px 32px rgba(0,0,0,0.4); }
        }
        /* Dotted grid pattern */
        .login-grid-bg {
          background-image: radial-gradient(circle, rgba(255,255,255,0.06) 1px, transparent 1px);
          background-size: 28px 28px;
        }
        /* Google btn hover */
        .google-btn:hover { transform: translateY(-2px) !important; }
        .google-btn:active { transform: translateY(0) scale(0.98) !important; }

        /* Responsive split */
        .login-left  { display: flex; width: 420px; flex-shrink: 0; }
        .login-right { flex: 1; display: flex; align-items: center; justify-content: center; padding: 40px 24px; min-width: 0; }

        @media (max-width: 900px) {
          .login-left  { display: none; }
          .login-right { padding: 20px; background: transparent; }
        }
      `}</style>

      {/* ── Left brand panel (desktop only) ─── */}
      <div className="login-left" style={{
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        background: 'linear-gradient(160deg, #0e1120 0%, #0c0c10 60%, #0a0f1e 100%)',
        borderRight: '1px solid rgba(91,156,255,0.12)',
        boxShadow: '2px 0 40px rgba(91,156,255,0.04)',
      }}>
        {/* Dot grid */}
        <div className="login-grid-bg" style={{ position: 'absolute', inset: 0, opacity: 0.5 }} />

        {/* Orbs */}
        <Orb style={{ width: 480, height: 480, background: 'radial-gradient(circle, rgba(91,156,255,0.18) 0%, transparent 70%)', top: -80, left: -100, animation: 'loginPulse 6s ease-in-out infinite' }} />
        <Orb style={{ width: 360, height: 360, background: 'radial-gradient(circle, rgba(191,163,255,0.14) 0%, transparent 70%)', bottom: 20, right: -80, animation: 'loginPulse 8s ease-in-out infinite 2s' }} />
        <Orb style={{ width: 200, height: 200, background: 'radial-gradient(circle, rgba(110,231,168,0.10) 0%, transparent 70%)', bottom: 200, left: 40, animation: 'loginPulse 7s ease-in-out infinite 4s' }} />

        {/* Content */}
        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%', padding: '52px 48px' }}>

          {/* Logo */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, animation: 'loginFadeUp 0.4s ease both' }}>
            <div style={{
              width: 40, height: 40, borderRadius: 12,
              background: 'linear-gradient(135deg, #5b9cff, #bfa3ff)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 18, fontWeight: 800, color: '#fff',
              boxShadow: '0 4px 20px rgba(91,156,255,0.4)',
              flexShrink: 0,
            }}>
              D
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'rgba(255,255,255,0.92)', letterSpacing: '-0.3px' }}>D'Luca Bistro & Cafe</div>
              <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.35)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Business Management</div>
            </div>
          </div>

          {/* Main headline */}
          <div style={{ marginTop: 'auto', paddingBottom: 8 }}>
            <div style={{ animation: 'loginFadeUp 0.5s ease 100ms both' }}>
              <div style={{
                display: 'inline-block',
                background: 'linear-gradient(135deg, rgba(91,156,255,0.15), rgba(191,163,255,0.15))',
                border: '1px solid rgba(91,156,255,0.25)',
                borderRadius: 99, padding: '4px 14px',
                fontSize: 11, fontWeight: 600, color: '#7db4ff',
                letterSpacing: '0.05em', textTransform: 'uppercase',
                marginBottom: 20,
              }}>
                ✦ Secure Access Portal
              </div>
            </div>

            <h1 style={{
              fontSize: 40, fontWeight: 800, lineHeight: 1.15,
              color: 'rgba(255,255,255,0.95)', letterSpacing: '-1.5px',
              margin: '0 0 16px',
              animation: 'loginFadeUp 0.5s ease 150ms both',
            }}>
              Manage your<br />
              <span style={{
                background: 'linear-gradient(135deg, #5b9cff 0%, #bfa3ff 50%, #7db4ff 100%)',
                backgroundClip: 'text', WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundSize: '200%',
                animation: 'loginShimmer 4s linear infinite',
              }}>
                café smarter.
              </span>
            </h1>

            <p style={{
              fontSize: 14, color: 'rgba(255,255,255,0.45)', lineHeight: 1.7,
              marginBottom: 32, maxWidth: 340,
              animation: 'loginFadeUp 0.5s ease 200ms both',
            }}>
              Sales tracking, payroll, attendance — everything in one place. Built for D'Luca.
            </p>

            {/* Feature pills */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, animation: 'loginFadeUp 0.5s ease 250ms both' }}>
              <FeaturePill icon="📊" label="Sales Tracking" delay={300} />
              <FeaturePill icon="👥" label="Payroll" delay={380} />
              <FeaturePill icon="🕐" label="Attendance" delay={460} />
              <FeaturePill icon="📈" label="P&L Reports" delay={540} />
            </div>
          </div>

          {/* Bottom quote */}
          <div style={{
            marginTop: 48,
            padding: '16px 20px',
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.07)',
            borderRadius: 14,
            animation: 'loginFadeUp 0.5s ease 600ms both',
          }}>
            <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.6)', lineHeight: 1.6, fontStyle: 'italic' }}>
              "Great coffee starts with great operations."
            </div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', marginTop: 6 }}>
              — D'Luca Bistro & Cafe
            </div>
          </div>
        </div>
      </div>

      {/* ── Right auth panel ─── */}
      <div className="login-right" style={{ position: 'relative', background: '#0c0c10', overflow: 'hidden' }}>

        {/* Mobile-only background orbs */}
        <Orb style={{ width: 500, height: 500, background: 'radial-gradient(circle, rgba(91,156,255,0.10) 0%, transparent 70%)', top: -100, right: -100, zIndex: 0 }} />
        <Orb style={{ width: 400, height: 400, background: 'radial-gradient(circle, rgba(191,163,255,0.08) 0%, transparent 70%)', bottom: -80, left: -60, zIndex: 0 }} />

        {/* Auth card */}
        <div style={{
          position: 'relative', zIndex: 1,
          width: '100%', maxWidth: 400,
          animation: 'loginFadeUp 0.5s ease 200ms both',
        }}>
          {/* Mobile logo (hidden on desktop via left panel) */}
          <div style={{ textAlign: 'center', marginBottom: 36 }} className="login-mobile-logo">
            <div style={{
              width: 64, height: 64, borderRadius: 18,
              background: 'linear-gradient(135deg, #5b9cff, #bfa3ff)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 28, fontWeight: 800, color: '#fff',
              margin: '0 auto 16px',
              boxShadow: '0 8px 32px rgba(91,156,255,0.4)',
              animation: 'loginGlow 3s ease-in-out infinite',
            }}>
              D
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: 'rgba(255,255,255,0.92)', letterSpacing: '-0.5px' }}>
              D'Luca
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>
              Bistro & Cafe — Business Management
            </div>
          </div>

          {/* Card */}
          <div style={{
            background: 'rgba(255,255,255,0.04)',
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 24,
            padding: '36px 32px',
            boxShadow: '0 32px 80px rgba(0,0,0,0.5)',
          }}>
            <div style={{ marginBottom: 28 }}>
              <h2 style={{ fontSize: 20, fontWeight: 700, color: 'rgba(255,255,255,0.92)', letterSpacing: '-0.4px', margin: '0 0 6px' }}>
                Welcome back
              </h2>
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)', margin: 0, lineHeight: 1.6 }}>
                Sign in to access your dashboard
              </p>
            </div>

            {/* Divider */}
            <div style={{ height: 1, background: 'rgba(255,255,255,0.06)', marginBottom: 24 }} />

            {/* Google sign-in button */}
            <button
              id="google-signin-btn"
              className="google-btn"
              onClick={handleSignIn}
              disabled={loading}
              style={{
                width: '100%',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12,
                padding: '14px 20px',
                background: loading ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.95)',
                color: loading ? 'rgba(255,255,255,0.5)' : '#0c0c10',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 14,
                fontSize: 14, fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                transition: 'all 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)',
                boxShadow: loading ? 'none' : '0 4px 20px rgba(0,0,0,0.3)',
                letterSpacing: '-0.2px',
              }}
              onMouseEnter={() => !loading && setHovered(true)}
              onMouseLeave={() => setHovered(false)}
            >
              {loading ? (
                <div style={{
                  width: 18, height: 18, borderRadius: '50%',
                  border: '2.5px solid rgba(255,255,255,0.15)',
                  borderTop: '2.5px solid rgba(255,255,255,0.6)',
                  animation: 'loginSpin 0.8s linear infinite',
                  flexShrink: 0,
                }} />
              ) : (
                <svg width="18" height="18" viewBox="0 0 48 48" style={{ flexShrink: 0 }}>
                  <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8c-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4C12.955 4 4 12.955 4 24s8.955 20 20 20s20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>
                  <path fill="#FF3D00" d="m6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4C16.318 4 9.656 8.337 6.306 14.691z"/>
                  <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>
                  <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002l6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/>
                </svg>
              )}
              {loading ? 'Signing in…' : 'Continue with Google'}
            </button>

            {/* Error display */}
            {error && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8, marginTop: 16,
                padding: '12px 14px',
                background: 'rgba(255,77,77,0.12)',
                border: '1px solid rgba(255,77,77,0.3)',
                borderRadius: 10,
                color: '#ff6b6b',
                fontSize: 12.5,
                lineHeight: 1.5,
                wordBreak: 'break-word',
              }}>
                <span style={{ flexShrink: 0, fontSize: 16 }}>⚠</span>
                <span>{error}</span>
              </div>
            )}

            {/* Footer note */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8, marginTop: 20,
              padding: '12px 14px',
              background: 'rgba(91,156,255,0.06)',
              border: '1px solid rgba(91,156,255,0.12)',
              borderRadius: 10,
            }}>
              <span style={{ fontSize: 14, flexShrink: 0 }}>🔒</span>
              <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.4)', lineHeight: 1.5 }}>
                Only authorized Google accounts can access this system.
              </span>
            </div>
          </div>

          {/* Bottom fine print */}
          <div style={{ textAlign: 'center', marginTop: 20, fontSize: 11, color: 'rgba(255,255,255,0.2)', lineHeight: 1.6 }}>
            D'Luca Bistro & Cafe · Internal use only
          </div>
        </div>
      </div>

      {/* Hide mobile logo on desktop */}
      <style>{`
        @media (min-width: 901px) { .login-mobile-logo { display: none !important; } }
        @media (max-width: 900px)  { .login-mobile-logo { display: block !important; } }
      `}</style>
    </div>
  );
}
