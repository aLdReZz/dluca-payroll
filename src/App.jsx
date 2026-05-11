import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate, NavLink } from 'react-router-dom';
import { LayoutDashboard, BarChart2, Users, CreditCard, BookOpen, CalendarCheck, FileText, UserCircle } from 'lucide-react';
import Sidebar from './components/Sidebar';
import NotAuthorizedScreen from './components/NotAuthorizedScreen';
import Dashboard from './pages/Dashboard';
import SalesTracking from './pages/SalesTracking';
import Attendance from './pages/Attendance';
import Payroll from './pages/Payroll';
import Login from './pages/Login';
import MyAttendance from './pages/MyAttendance';
import MyPayslips from './pages/MyPayslips';
import MyProfile from './pages/MyProfile';
import UserManagement from './pages/UserManagement';
import { useAuth } from './context/AuthContext';
import { useApp } from './context/AppContext';
import { useUserRole } from './context/UserRoleContext';

// ─── Error Boundary — prevents blank page on render crash ────
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          background: '#0f1117', fontFamily: "'Inter', sans-serif", padding: 24,
        }}>
          <div style={{
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 20, padding: '36px 40px', maxWidth: 420, textAlign: 'center',
          }}>
            <div style={{ fontSize: 40, marginBottom: 16 }}>⚠️</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#fff', marginBottom: 8 }}>Something went wrong</div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.45)', marginBottom: 24, lineHeight: 1.6 }}>
              {this.state.error?.message || 'An unexpected error occurred.'}
            </div>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: '#5b9cff', color: '#fff', border: 'none',
                borderRadius: 12, padding: '10px 24px',
                fontSize: 14, fontWeight: 600, cursor: 'pointer',
              }}
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Splash / Loading Screen ──────────────────────────────────
function SplashScreen({ exiting = false, onExitDone }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (exiting) return;
    const timer = setInterval(() => {
      setProgress(p => {
        if (p >= 85) { clearInterval(timer); return 85; }
        return p + Math.random() * 8;
      });
    }, 180);
    return () => clearInterval(timer);
  }, [exiting]);

  // Jump to 100% when exiting starts
  useEffect(() => {
    if (exiting) setProgress(100);
  }, [exiting]);

  return (
    <div
      onAnimationEnd={(e) => {
        if (exiting && e.animationName === 'splashExit') onExitDone?.();
      }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: '#000',
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        fontFamily: "'Inter', system-ui, sans-serif",
        animation: exiting
          ? 'splashExit 0.55s cubic-bezier(0.4, 0, 0.2, 1) forwards'
          : 'splashFadeIn 0.35s ease forwards',
      }}>

        {/* Ambient glow behind logo */}
        {!exiting && (
          <div style={{
            position: 'absolute',
            width: 320, height: 320,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(255,255,255,0.05) 0%, transparent 70%)',
            animation: 'pulse 2.8s ease-in-out infinite',
            pointerEvents: 'none',
          }} />
        )}

        {/* Logo */}
        <div style={{
          width: 280,
          animation: exiting
            ? 'splashLogoExit 0.45s ease forwards'
            : 'splashLogoIn 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) forwards',
          opacity: exiting ? 1 : 0,
          transform: exiting ? 'scale(1)' : 'scale(0.7)',
          marginBottom: 48,
        }}>
          <img
            src="/loading.png"
            alt="D'Luca Bistro & Cafe"
            style={{ width: '100%', height: 'auto', objectFit: 'contain', display: 'block' }}
          />
        </div>

        {/* Progress bar */}
        <div style={{
          width: 160, height: 2,
          background: 'rgba(255,255,255,0.06)',
          borderRadius: 2, overflow: 'hidden',
          animation: exiting ? 'splashLogoExit 0.3s ease forwards' : 'splashTextIn 0.6s 0.5s ease forwards',
          opacity: exiting ? 1 : 0,
        }}>
          <div style={{
            height: '100%', borderRadius: 2,
            background: 'linear-gradient(90deg, #c5a050, #e8c97a)',
            width: `${progress}%`,
            transition: 'width 0.35s ease',
            boxShadow: '0 0 8px rgba(197,160,80,0.6)',
          }} />
        </div>
      </div>
  );
}


// Placeholder pages
const Placeholder = ({ name }) => (
  <div>
    <div className="page-header">
      <div><div className="page-title">{name}</div></div>
    </div>
    <div className="page-body">
      <div className="card" style={{ textAlign: 'center', padding: 64 }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>🚧</div>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>{name}</div>
        <div style={{ color: 'var(--text-2)', fontSize: 13 }}>This page is coming soon.</div>
      </div>
    </div>
  </div>
);

const OWNER_BOTTOM_NAV = [
  { label: 'Dashboard',  icon: LayoutDashboard, to: '/' },
  { label: 'Sales',      icon: BarChart2,        to: '/sales' },
  { label: 'Attendance', icon: Users,            to: '/attendance' },
  { label: 'Payroll',    icon: CreditCard,       to: '/payroll' },
  { label: 'Accounting', icon: BookOpen,         to: '/accounting/transactions' },
];

const STAFF_BOTTOM_NAV = [
  { label: 'Attendance', icon: CalendarCheck, to: '/my-attendance' },
  { label: 'Payslips',   icon: FileText,      to: '/my-payslips' },
  { label: 'Profile',    icon: UserCircle,    to: '/my-profile' },
];

function OwnerRoutes() {
  return (
    <Routes>
      <Route path="/"                          element={<Dashboard />} />
      <Route path="/sales"                     element={<SalesTracking />} />
      <Route path="/inventory/stock"           element={<Placeholder name="Stock & Supplies" />} />
      <Route path="/inventory/pricelist"       element={<Placeholder name="Pricelist" />} />
      <Route path="/inventory/purchases"       element={<Placeholder name="Purchase Requests" />} />
      <Route path="/costing"                   element={<Placeholder name="Costing Analysis" />} />
      <Route path="/accounting/transactions"   element={<Placeholder name="Transactions" />} />
      <Route path="/accounting/pnl"            element={<Placeholder name="Profit & Loss" />} />
      <Route path="/accounting/accounts"       element={<Placeholder name="Chart of Accounts" />} />
      <Route path="/attendance"                element={<Attendance />} />
      <Route path="/payroll"                   element={<Payroll />} />
      <Route path="/settings/users"            element={<UserManagement />} />
      <Route path="*"                          element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function StaffRoutes() {
  return (
    <Routes>
      <Route path="/my-attendance" element={<MyAttendance />} />
      <Route path="/my-payslips"   element={<MyPayslips />} />
      <Route path="/my-profile"    element={<MyProfile />} />
      <Route path="*"              element={<Navigate to="/my-attendance" replace />} />
    </Routes>
  );
}

function ProtectedApp() {
  const { user } = useAuth();
  const { role, roleLoading, isStaff } = useUserRole();
  const [collapsed, setCollapsed] = useState(false);

  if (!user) return <Navigate to="/login" replace />;
  if (roleLoading) return null;
  if (!role) return <NotAuthorizedScreen />;

  const bottomNav = isStaff ? STAFF_BOTTOM_NAV : OWNER_BOTTOM_NAV;

  return (
    <div className="app-layout">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />

      <main className={`main-content ${collapsed ? 'sidebar-collapsed' : ''}`}>
        {isStaff ? <StaffRoutes /> : <OwnerRoutes />}
      </main>

      <nav className="bottom-nav">
        <div className="bottom-nav-items">
          {bottomNav.map(item => (
            <NavLink key={item.to} to={item.to}
              className={({ isActive }) => `bottom-nav-item ${isActive ? 'active' : ''}`}
            >
              <item.icon size={20} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  const { user, loading: authLoading } = useAuth();
  const { loading: dataLoading } = useApp();
  const { roleLoading } = useUserRole();
  const [phase, setPhase] = useState('loading'); // 'loading' | 'exiting' | 'done'

  const isLoading = authLoading || (user && dataLoading) || (user && roleLoading);

  useEffect(() => {
    if (!isLoading && phase === 'loading') {
      setPhase('exiting');
    } else if (isLoading && phase === 'exiting') {
      // Cancel exit — something started loading again
      setPhase('loading');
    } else if (isLoading && phase === 'done') {
      // New loading cycle (e.g. sign-out and sign-in)
      setPhase('loading');
    }
  }, [isLoading, phase]);

  if (phase !== 'done') {
    return (
      <SplashScreen
        exiting={phase === 'exiting'}
        onExitDone={() => setPhase('done')}
      />
    );
  }

  return (
    <ErrorBoundary>
      <div style={{ animation: 'appFadeIn 0.45s ease forwards', opacity: 0 }}>
        <Routes>
          <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
          <Route path="/*"     element={<ProtectedApp />} />
        </Routes>
      </div>
    </ErrorBoundary>
  );
}
