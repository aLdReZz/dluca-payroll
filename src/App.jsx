import React, { useState, useEffect, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { LayoutDashboard, BarChart2, Users, CreditCard, BookOpen, CalendarCheck, FileText, UserCircle } from 'lucide-react';
import Sidebar from './components/Sidebar';
import FloatingBottomNav from './components/FloatingBottomNav';
import NotAuthorizedScreen from './components/NotAuthorizedScreen';
import { useAuth } from './context/AuthContext';
import { useApp } from './context/AppContext';
import { useUserRole } from './context/UserRoleContext';

// Lazy-loaded pages â€” code split per route for faster navigation
const Dashboard       = React.lazy(() => import('./pages/Dashboard'));
const SalesTracking   = React.lazy(() => import('./pages/SalesTracking'));
const Attendance      = React.lazy(() => import('./pages/Attendance'));
const AttendanceTest  = React.lazy(() => import('./pages/AttendanceTest'));
const Payroll         = React.lazy(() => import('./pages/Payroll'));
const Login           = React.lazy(() => import('./pages/Login'));
const MyAttendance    = React.lazy(() => import('./pages/MyAttendance'));
const MyPayslips      = React.lazy(() => import('./pages/MyPayslips'));
const MyProfile       = React.lazy(() => import('./pages/MyProfile'));
const UserManagement  = React.lazy(() => import('./pages/UserManagement'));

// Subtle inline skeleton for page transitions
const PageLoading = () => (
  <div className="page-loading">
    <div className="page-loading-bar" />
  </div>
);

// â”€â”€â”€ Error Boundary â€” prevents blank page on render crash â”€â”€â”€â”€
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
            <div style={{ fontSize: 40, marginBottom: 16 }}>âš ï¸</div>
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

// â”€â”€â”€ Splash / Loading Screen â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function SplashScreen() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    // Animate the progress bar from 0 â†’ 85% while Firebase resolves
    const timer = setInterval(() => {
      setProgress(p => {
        if (p >= 85) { clearInterval(timer); return 85; }
        return p + Math.random() * 8;
      });
    }, 180);
    return () => clearInterval(timer);
  }, []);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: '#000',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', system-ui, sans-serif",
      animation: 'fadeIn 0.4s ease forwards',
    }}>

      {/* Ambient glow behind logo (subtle) */}
      <div style={{
        position: 'absolute',
        width: 320, height: 320,
        borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(255,255,255,0.05) 0%, transparent 70%)',
        animation: 'pulse 2.8s ease-in-out infinite',
        pointerEvents: 'none',
      }} />

      {/* Logo */}
      <div style={{
        width: 280,
        animation: 'splashLogoIn 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) forwards',
        opacity: 0,
        transform: 'scale(0.7)',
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
        animation: 'splashTextIn 0.6s 0.5s ease forwards', opacity: 0,
      }}>
        <div style={{
          height: '100%', borderRadius: 2,
          background: 'linear-gradient(90deg, #c5a050, #e8c97a)',
          width: `${progress}%`,
          transition: 'width 0.18s ease',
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
        <div style={{ fontSize: 40, marginBottom: 12 }}>ðŸš§</div>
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

// Tab pages kept mounted after first visit â€” switching is CSS only, instant
function TabPage({ show, children }) {
  const [mounted, setMounted] = useState(show);
  useEffect(() => { if (show && !mounted) setMounted(true); }, [show, mounted]);
  return mounted ? <div style={{ display: show ? 'block' : 'none' }}>{children}</div> : null;
}

function OwnerRoutes() {
  const location = useLocation();
  const p = location.pathname;
  const isSub = /^\/(inventory|costing|accounting\/(pnl|accounts)|attendance-test|settings)/.test(p);
  return (
    <>
      <TabPage show={p === '/'}><Dashboard /></TabPage>
      <Suspense fallback={null}><TabPage show={p === '/sales'}><SalesTracking /></TabPage></Suspense>
      <Suspense fallback={null}><TabPage show={p === '/attendance'}><Attendance /></TabPage></Suspense>
      <Suspense fallback={null}><TabPage show={p === '/payroll'}><Payroll /></TabPage></Suspense>
      <Suspense fallback={null}><TabPage show={p === '/accounting/transactions'}><Placeholder name="Transactions" /></TabPage></Suspense>
      <div style={{ display: isSub ? 'block' : 'none' }}>
        <Routes>
          <Route path="/inventory/stock"           element={<Placeholder name="Stock & Supplies" />} />
          <Route path="/inventory/pricelist"       element={<Placeholder name="Pricelist" />} />
          <Route path="/inventory/purchases"       element={<Placeholder name="Purchase Requests" />} />
          <Route path="/costing"                   element={<Placeholder name="Costing Analysis" />} />
          <Route path="/accounting/pnl"            element={<Placeholder name="Profit & Loss" />} />
          <Route path="/accounting/accounts"       element={<Placeholder name="Chart of Accounts" />} />
          <Route path="/attendance-test"           element={<AttendanceTest />} />
          <Route path="/settings/users"            element={<UserManagement />} />
          <Route path="*"                          element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </>
  );
}

function StaffRoutes() {
  const location = useLocation();
  const p = location.pathname;
  return (
    <>
      <TabPage show={p === '/my-attendance'}><MyAttendance /></TabPage>
      <Suspense fallback={null}><TabPage show={p === '/my-payslips'}><MyPayslips /></TabPage></Suspense>
      <Suspense fallback={null}><TabPage show={p === '/my-profile'}><MyProfile /></TabPage></Suspense>
      <div style={{ display: p.startsWith('/my-') ? 'none' : 'block' }}>
        <Routes>
          <Route path="*" element={<Navigate to="/my-attendance" replace />} />
        </Routes>
      </div>
    </>
  );
}

function ProtectedApp() {
  const { user } = useAuth();
  const { role, roleLoading, isStaff } = useUserRole();
  const [collapsed, setCollapsed] = useState(false);

  // Preload all page chunks silently after app is ready, so navigation is instant
  useEffect(() => {
    const id = setTimeout(() => {
      import('./pages/Dashboard');
      import('./pages/SalesTracking');
      import('./pages/Attendance');
      import('./pages/AttendanceTest');
      import('./pages/Payroll');
      import('./pages/UserManagement');
      import('./pages/MyAttendance');
      import('./pages/MyPayslips');
      import('./pages/MyProfile');
    }, 1000);
    return () => clearTimeout(id);
  }, []);

  if (!user) return <Navigate to="/login" replace />;
  if (roleLoading) return <SplashScreen />;
  if (!role) return <NotAuthorizedScreen />;

  const bottomNav = isStaff ? STAFF_BOTTOM_NAV : OWNER_BOTTOM_NAV;

  return (
    <div className="app-layout">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />

      <main className={`main-content ${collapsed ? 'sidebar-collapsed' : ''}`}>
        {isStaff ? <StaffRoutes /> : <OwnerRoutes />}
      </main>

      <FloatingBottomNav items={bottomNav} />
    </div>
  );
}

export default function App() {
  const { user, loading: authLoading } = useAuth();
  const { loading: dataLoading } = useApp();

  if (authLoading || (user && dataLoading)) return <SplashScreen />;

  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/*"     element={<ProtectedApp />} />
      </Routes>
    </ErrorBoundary>
  );
}
