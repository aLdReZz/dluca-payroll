import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useUserRole } from '../context/UserRoleContext';
import { useApp } from '../context/AppContext';
import { useNotifications } from '../context/NotificationContext';
import { useInstall } from '../context/InstallContext';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Gauge, ChartSpline, PackageOpen, Calculator, WalletCards,
  CalendarClock, HandCoins, UserCog, DatabaseBackup,
  ChevronRight, ChevronsLeft, ChevronsRight,
  LogOut, ReceiptText, CircleUserRound,
  Bell, BellOff, BellRing, Download,
} from 'lucide-react';

const OWNER_NAV = [
  {
    section: 'Main Menu',
    items: [
      { label: 'Dashboard',      icon: Gauge,       to: '/' },
      { label: 'Sales Tracking', icon: ChartSpline, to: '/sales' },
      {
        label: 'Inventory', icon: PackageOpen, to: null,
        children: [
          { label: 'Stock & Supplies', to: '/inventory/stock' },
          { label: 'Pricelist',        to: '/inventory/pricelist' },
          { label: 'Purchase Request', to: '/inventory/purchases' },
        ]
      },
      { label: 'Costing Analysis', icon: Calculator, to: '/costing' },
      {
        label: 'Accounting', icon: WalletCards, to: null,
        children: [
          { label: 'Transactions',      to: '/accounting/transactions' },
          { label: 'Reconcile',         to: '/accounting/reconcile' },
          { label: 'Profit & Loss',     to: '/accounting/pnl' },
          { label: 'Chart of Accounts', to: '/accounting/accounts' },
        ]
      },
    ]
  },
  {
    section: 'Staff',
    items: [
      { label: 'Attendance', icon: CalendarClock, to: '/attendance' },
      { label: 'Payroll',    icon: HandCoins,     to: '/payroll' },
    ]
  },
  {
    section: 'Settings',
    items: [
      { label: 'User Management', icon: UserCog,       to: '/settings/users' },
      { label: 'Data Backup',     icon: DatabaseBackup, to: '/settings/backup' },
    ]
  }
];

const STAFF_NAV = [
  {
    section: 'My Account',
    items: [
      { label: 'My Attendance', icon: CalendarClock,  to: '/my-attendance' },
      { label: 'My Payslips',   icon: ReceiptText,    to: '/my-payslips' },
      { label: 'My Profile',    icon: CircleUserRound, to: '/my-profile' },
    ]
  }
];

function NavItem({ item, collapsed, badges }) {
  const location = useLocation();
  const [open, setOpen] = useState(() =>
    item.children?.some(c => location.pathname.startsWith(c.to)) ?? false
  );

  if (item.children) {
    const isChildActive = item.children.some(c => location.pathname.startsWith(c.to));
    const submenuId = `sidebar-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const submenuVisible = open && !collapsed;
    return (
      <div>
        <button
          className={`nav-item ${isChildActive ? 'active' : ''}`}
          onClick={() => setOpen(o => !o)}
          title={collapsed ? item.label : undefined}
          aria-expanded={submenuVisible}
          aria-controls={submenuId}
        >
          <item.icon size={18} strokeWidth={1.8} />
          <span className="nav-item-label" style={{ flex: 1 }}>{item.label}</span>
          <ChevronRight
            className={`nav-item-chevron ${submenuVisible ? 'open' : ''}`}
            size={13}
          />
        </button>
        <div
          id={submenuId}
          className={`nav-sub ${submenuVisible ? 'open' : ''}`}
          aria-hidden={!submenuVisible}
        >
          <div className="nav-sub-inner">
            {item.children.map(child => {
              const badge = badges?.[child.to];
              return (
                <NavLink key={child.to} to={child.to}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  style={{ paddingLeft: 12 }}
                  tabIndex={submenuVisible ? undefined : -1}
                >
                  <span style={{ width: 6, height: 6, borderRadius: '50%',
                    background: badge ? 'var(--red)' : 'var(--text-3)', flexShrink: 0 }} />
                  <span className="nav-item-label">{child.label}</span>
                  {badge != null && badge > 0 && (
                    <span style={{
                      marginLeft: 'auto', background: 'var(--red)', color: '#fff',
                      fontSize: 10, fontWeight: 700, borderRadius: 99, padding: '1px 7px',
                      lineHeight: '16px', flexShrink: 0,
                    }}>{badge}</span>
                  )}
                </NavLink>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <NavLink to={item.to}
      className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
      title={collapsed ? item.label : undefined}
    >
      <item.icon size={18} strokeWidth={1.8} />
      <span className="nav-item-label">{item.label}</span>
    </NavLink>
  );
}

export default function Sidebar({ collapsed, onToggle }) {
  const { user, signOut } = useAuth();
  const { isStaff, employeeId } = useUserRole();
  const { employees, stockItems } = useApp();
  const { permission, enableNotifications } = useNotifications();
  const { canInstall, promptInstall } = useInstall();

  // Low stock count for sidebar badge
  const lowStockCount = stockItems.filter(s =>
    s.lowStockThreshold > 0 && (s.currentStock || 0) <= s.lowStockThreshold
  ).length;
  const badges = { '/inventory/stock': lowStockCount };

  const displayName = user?.displayName || 'Admin';
  const initials = displayName.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();

  const nav = isStaff ? STAFF_NAV : OWNER_NAV;

  const staffEmployee = isStaff ? employees.find(e => e.id === employeeId) : null;
  const roleLabel = isStaff
    ? (staffEmployee?.role || 'Staff')
    : 'Restaurant Owner';

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      {/* Logo */}
      <div className="sidebar-logo">
        <img src="/icon-512.png" alt="D'Luca" className="logo-icon" style={{ background: '#000', borderRadius: 8, padding: 4 }} />
        <div className="logo-text">
          <div className="logo-name">D'Luca</div>
          <div className="logo-tag">Bistro &amp; Cafe</div>
        </div>
      </div>

      <button
        type="button"
        className="sidebar-toggle"
        onClick={onToggle}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!collapsed}
        aria-controls="desktop-sidebar-navigation"
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {collapsed ? <ChevronsRight size={18} strokeWidth={1.8} /> : <ChevronsLeft size={18} strokeWidth={1.8} />}
        {!collapsed && <span>Collapse sidebar</span>}
      </button>

      {/* Nav */}
      <nav className="sidebar-nav" id="desktop-sidebar-navigation">
        {nav.map(group => (
          <div key={group.section}>
            <div className="nav-section-label">{group.section}</div>
            {group.items.map(item => (
              <NavItem key={item.label} item={item} collapsed={collapsed} badges={badges} />
            ))}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="sidebar-footer">
        <div className="user-card">
          {user?.photoURL
            ? <img src={user.photoURL} alt={displayName} style={{ width: 28, height: 28, borderRadius: '50%', border: '1.5px solid var(--accent)', flexShrink: 0 }} />
            : <div className="user-avatar">{initials}</div>
          }
          {!collapsed && (
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <div className="user-name">{displayName}</div>
              <div className="user-role">{roleLabel}</div>
            </div>
          )}
        </div>
        {/* Notification toggle */}
        {permission !== 'unsupported' && (
          <button
            onClick={permission === 'default' ? enableNotifications : undefined}
            className="nav-item"
            title={
              permission === 'granted' ? 'Notifications enabled'
              : permission === 'denied' ? 'Notifications blocked in browser settings'
              : 'Enable push notifications'
            }
            style={{ width: '100%', marginTop: 2, gap: 10, cursor: permission === 'default' ? 'pointer' : 'default' }}
          >
            {permission === 'granted'
              ? <BellRing size={17} style={{ color: 'var(--accent)' }} />
              : permission === 'denied'
                ? <BellOff size={17} style={{ color: 'var(--text-3)' }} />
                : <Bell size={17} style={{ color: 'var(--accent-soft)' }} />
            }
            {!collapsed && (
              <span className="nav-item-label">
                {permission === 'granted' ? 'Notifications On'
                  : permission === 'denied' ? 'Notifications Blocked'
                  : 'Enable Notifications'}
              </span>
            )}
          </button>
        )}
        {/* Install app button */}
        {canInstall && (
          <button
            onClick={promptInstall}
            className="nav-item"
            style={{ width: '100%', marginTop: 2, gap: 10 }}
            title="Install app"
          >
            <Download size={17} style={{ color: 'var(--accent)' }} />
            {!collapsed && <span className="nav-item-label">Install App</span>}
          </button>
        )}
        {!collapsed && (
          <button
            onClick={signOut}
            className="nav-item"
            style={{ width: '100%', marginTop: 4, color: 'var(--red)', gap: 10 }}
          >
            <LogOut size={17} />
            <span className="nav-item-label">Sign Out</span>
          </button>
        )}
      </div>
    </aside>
  );
}
