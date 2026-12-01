import { subscribeSaves, getSaveStatus } from './lib/saveStatus';
import UnsavedChangesGuard from './components/UnsavedChangesGuard';
import React, { useState, useEffect, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { LayoutDashboard, BarChart2, Users, CreditCard, BookOpen, CalendarCheck, FileText, UserCircle, MoreHorizontal, Package, Tag, ShoppingCart, DollarSign, ArrowLeftRight, TrendingUp, ListTree, Settings, Download, CheckCircle2 } from 'lucide-react';
import Sidebar from './components/Sidebar';
import FloatingBottomNav from './components/FloatingBottomNav';
import MoreGrid from './components/MoreGrid';
import NotAuthorizedScreen from './components/NotAuthorizedScreen';
import RouteLoading from './components/RouteLoading';
import { useAuth } from './context/AuthContext';
import { useApp } from './context/AppContext';
import { useUserRole } from './context/UserRoleContext';

// Lazy-loaded pages — code split per route for faster navigation
const Dashboard       = React.lazy(() => import('./pages/Dashboard'));
const SalesTracking   = React.lazy(() => import('./pages/SalesTracking'));
const Attendance      = React.lazy(() => import('./pages/Attendance'));
const Payroll         = React.lazy(() => import('./pages/Payroll'));
const Login           = React.lazy(() => import('./pages/Login'));
const MyAttendance    = React.lazy(() => import('./pages/MyAttendance'));
const MyPayslips      = React.lazy(() => import('./pages/MyPayslips'));
const MyProfile       = React.lazy(() => import('./pages/MyProfile'));
const UserManagement  = React.lazy(() => import('./pages/UserManagement'));
const Pricelist       = React.lazy(() => import('./pages/Pricelist'));
const StockSupplies   = React.lazy(() => import('./pages/StockSupplies'));
const Costing          = React.lazy(() => import('./pages/Costing'));
const AccountingTransactions = React.lazy(() => import('./pages/AccountingTransactions'));
const AccountingPnL          = React.lazy(() => import('./pages/AccountingPnL'));
const AccountingAccounts     = React.lazy(() => import('./pages/AccountingAccounts'));
const BankRegister           = React.lazy(() => import('./pages/BankRegister'));
const Reconcile              = React.lazy(() => import('./pages/Reconcile'));
const BackupRestore          = React.lazy(() => import('./pages/BackupRestore'));

const PageLoading = RouteLoading;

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
function SplashScreen() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    // Animate the progress bar from 0 → 85% while Firebase resolves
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
        <div style={{ fontSize: 40, marginBottom: 12 }}>🚧</div>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>{name}</div>
        <div style={{ color: 'var(--text-2)', fontSize: 13 }}>Not available yet. Purchase requests cannot be entered or saved on this page.</div>
      </div>
    </div>
  </div>
);

// Global banner shown when a Firestore save has failed all retries — so a failed
// write is never mistaken for a successful one. Auto-clears on the next save.
function SaveErrorBanner() {
  const { saveError, dismissSaveErrors } = useApp();
  const [status, setStatus] = useState(getSaveStatus);
  useEffect(() => subscribeSaves(() => setStatus(getSaveStatus())), []);
  if (!saveError && !status.pending && !status.unsaved && !status.errors.length) return null;
  const failed = saveError || !!status.errors.length;
  return <div role={failed ? 'alert' : 'status'} style={{ position: 'fixed', bottom: 84, right: 16, maxWidth: 460, zIndex: 1500,
    background: 'var(--surface-2)', color: 'var(--text-1)', border: `1px solid ${failed ? 'var(--red)' : 'var(--border)'}`, padding: '10px 14px', borderRadius: 10, fontSize: 12 }}>
    {failed ? `Save needs attention. ${status.errors[0] || 'Keep this page open, check the changed record and retry.'}` : status.pending ? 'Saving changes to the server…' : 'Unsaved changes — keep this page open until saved.'}
    {failed && <button type="button" className="btn btn-ghost btn-sm" onClick={dismissSaveErrors}>Dismiss after reviewing</button>}
  </div>;
}

const OWNER_BOTTOM_NAV = [
  { label: 'Dashboard',  icon: LayoutDashboard, to: '/' },
  { label: 'Attendance', icon: Users,            to: '/attendance' },
  { label: 'Payroll',    icon: CreditCard,       to: '/payroll' },
  { label: 'Accounting', icon: BookOpen,         to: '/accounting/transactions' },
  { label: 'More',       icon: MoreHorizontal,   action: 'more' },
];

// Pages reachable from the "More" grid (everything not on a quick tab).
const OWNER_MORE_PAGES = [
  { label: 'Sales Tracking',    icon: BarChart2,     to: '/sales' },
  { label: 'Stock & Supplies',  icon: Package,       to: '/inventory/stock' },
  { label: 'Pricelist',         icon: Tag,           to: '/inventory/pricelist' },
  { label: 'Purchase Request',  icon: ShoppingCart,  to: '/inventory/purchases' },
  { label: 'Costing',           icon: DollarSign,    to: '/costing' },
  { label: 'Transactions',      icon: ArrowLeftRight, to: '/accounting/transactions' },
  { label: 'Profit & Loss',     icon: TrendingUp,    to: '/accounting/pnl' },
  { label: 'Chart of Accounts', icon: ListTree,      to: '/accounting/accounts' },
  { label: 'Reconcile',         icon: CheckCircle2,  to: '/accounting/reconcile' },
  { label: 'User Management',   icon: Settings,      to: '/settings/users' },
  { label: 'Data Backup',       icon: Download,      to: '/settings/backup' },
];

const STAFF_BOTTOM_NAV = [
  { label: 'Attendance', icon: CalendarCheck, to: '/my-attendance' },
  { label: 'Payslips',   icon: FileText,      to: '/my-payslips' },
  { label: 'Profile',    icon: UserCircle,    to: '/my-profile' },
];

function OwnerRoutes() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/"                          element={<Dashboard />} />
      <Route path="/sales"                     element={<SalesTracking />} />
      <Route path="/inventory/stock"           element={<StockSupplies />} />
      <Route path="/inventory/pricelist"       element={<Pricelist />} />
      <Route path="/inventory/purchases"       element={<Placeholder name="Purchase Requests" />} />
      <Route path="/costing"                   element={<Costing />} />
      <Route path="/accounting/transactions"   element={<AccountingTransactions />} />
      <Route path="/accounting/bank/:accountId" element={<BankRegister />} />
      <Route path="/accounting/reconcile"       element={<Reconcile />} />
      <Route path="/accounting/pnl"            element={<AccountingPnL />} />
      <Route path="/accounting/accounts"       element={<AccountingAccounts />} />
      <Route path="/attendance"                element={<Attendance />} />
      <Route path="/payroll"                   element={<Payroll />} />
	            <Route path="/settings/users"            element={<UserManagement />} />
      <Route path="/settings/backup"           element={<BackupRestore />} />
      <Route path="*"                          element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

function StaffRoutes() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/my-attendance" element={<MyAttendance />} />
        <Route path="/my-payslips"   element={<MyPayslips />} />
        <Route path="/my-profile"    element={<MyProfile />} />
        <Route path="*"              element={<Navigate to="/my-attendance" replace />} />
      </Routes>
    </Suspense>
  );
}

function ProtectedApp() {
  const { user } = useAuth();
  const { role, roleLoading, isStaff } = useUserRole();
  const { routeLoading } = useApp();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Close the More grid whenever the route changes (e.g. tapping a quick tab).
  useEffect(() => { setMoreOpen(false); }, [location.pathname]);

  if (!user) return <Navigate to="/login" replace />;
  if (roleLoading) return <SplashScreen />;
  if (!role) return <NotAuthorizedScreen />;

  const bottomNav = isStaff ? STAFF_BOTTOM_NAV : OWNER_BOTTOM_NAV;

  // "More" is highlighted while its grid is open, or when on a page that lives
  // inside it (i.e. not one of the four quick-tab routes).
  const p = location.pathname;
  const onQuickTab = p === '/' || p.startsWith('/attendance') || p.startsWith('/payroll')
    || p.startsWith('/accounting/transactions') || p.startsWith('/accounting/bank');
  const moreActive = !isStaff && (moreOpen || !onQuickTab);

  return (
    <div className="app-layout">
      <SaveErrorBanner />
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />

      <main className={`main-content ${collapsed ? 'sidebar-collapsed' : ''}`}>
        <div className="route-fade" key={location.pathname}>
          {routeLoading ? <PageLoading /> : isStaff ? <StaffRoutes /> : <OwnerRoutes />}
        </div>
      </main>

      <FloatingBottomNav items={bottomNav} onMore={() => setMoreOpen(o => !o)} moreActive={moreActive} onTabClick={() => setMoreOpen(false)} />
      {!isStaff && <MoreGrid open={moreOpen} onClose={() => setMoreOpen(false)} items={OWNER_MORE_PAGES} />}
    </div>
  );
}

function AppContent() {
  const { user, loading: authLoading } = useAuth();
  const { loading: dataLoading, dataLoadError, sessionVerified } = useApp();
  const { roleError, isOwner } = useUserRole();
  const [recoveryMessage, setRecoveryMessage] = useState('');
  async function checkInterruptedOperation() {
    setRecoveryMessage('Checking…');
    try { const { recoverInterruptedOperation } = await import('./lib/backupService'); const result = await recoverInterruptedOperation(); setRecoveryMessage(result.message); }
    catch (error) { setRecoveryMessage(error.message); }
  }
  const { signOut } = useAuth();

  const protection = user && (dataLoadError || roleError) ? (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div role="alert" style={{ maxWidth: 480 }}>
        <h2 style={{ fontWeight: 500 }}>Records are protected</h2>
        <p>{dataLoadError || roleError}</p>
        {isOwner && <><button className="btn btn-ghost" onClick={checkInterruptedOperation}>Check interrupted backup / restore</button>{recoveryMessage && <p>{recoveryMessage}</p>}</>}
        <div style={{ display: 'flex', gap: 12, marginTop: 20 }}>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reconnect and reload</button>
          <button className="btn btn-secondary" onClick={signOut}>Sign out</button>
        </div>
      </div>
    </div>
  ) : null;
  if (protection && !sessionVerified) return protection;

  if (authLoading || (user && dataLoading && !sessionVerified)) return <SplashScreen />;

  return (
    <><div style={{ position: 'relative', zIndex: 1600 }}>{protection && <div role="alert" style={{ position: 'fixed', top: 12, right: 16, maxWidth: 520, padding: 14, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10 }}><strong>Saving paused</strong><p style={{ fontSize: 12 }}>{dataLoadError || roleError} Keep unsaved forms open.</p>{isOwner && <button className="btn btn-ghost btn-sm" onClick={checkInterruptedOperation}>Check interrupted operation</button>}{recoveryMessage && <p>{recoveryMessage}</p>}</div>}</div><ErrorBoundary>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/*"     element={<ProtectedApp />} />
      </Routes>
    </ErrorBoundary></>
  );
}

export default function App() {
  return <><UnsavedChangesGuard /><AppContent /></>;
}
