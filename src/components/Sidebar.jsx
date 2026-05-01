import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, BarChart2, Package, DollarSign,
  Users, CreditCard, ChevronDown, ChevronRight,
  LogOut, BookOpen, ShoppingCart
} from 'lucide-react';

const NAV = [
  {
    section: 'Main Menu',
    items: [
      { label: 'Dashboard',      icon: LayoutDashboard, to: '/' },
      { label: 'Sales Tracking', icon: BarChart2,        to: '/sales' },
      {
        label: 'Inventory', icon: Package, to: null,
        children: [
          { label: 'Stock & Supplies', to: '/inventory/stock' },
          { label: 'Pricelist',        to: '/inventory/pricelist' },
          { label: 'Purchase Request', to: '/inventory/purchases' },
        ]
      },
      { label: 'Costing Analysis', icon: DollarSign, to: '/costing' },
      {
        label: 'Accounting', icon: BookOpen, to: null,
        children: [
          { label: 'Transactions',      to: '/accounting/transactions' },
          { label: 'Profit & Loss',     to: '/accounting/pnl' },
          { label: 'Chart of Accounts', to: '/accounting/accounts' },
        ]
      },
    ]
  },
  {
    section: 'Staff',
    items: [
      { label: 'Attendance', icon: Users,      to: '/attendance' },
      { label: 'Payroll',    icon: CreditCard, to: '/payroll' },
    ]
  }
];

function NavItem({ item, collapsed }) {
  const location = useLocation();
  const [open, setOpen] = useState(() =>
    item.children?.some(c => location.pathname.startsWith(c.to)) ?? false
  );

  if (item.children) {
    const isChildActive = item.children.some(c => location.pathname.startsWith(c.to));
    return (
      <div>
        <button
          className={`nav-item ${isChildActive ? 'active' : ''}`}
          onClick={() => setOpen(o => !o)}
          title={collapsed ? item.label : undefined}
        >
          <item.icon size={17} />
          {!collapsed && <span className="nav-item-label" style={{ flex: 1 }}>{item.label}</span>}
          {!collapsed && (open ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
        </button>
        {!collapsed && open && (
          <div className="nav-sub">
            {item.children.map(child => (
              <NavLink key={child.to} to={child.to}
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                style={{ paddingLeft: 12 }}
              >
                <span style={{ width: 6, height: 6, borderRadius: '50%',
                  background: 'var(--text-3)', flexShrink: 0 }} />
                <span className="nav-item-label">{child.label}</span>
              </NavLink>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <NavLink to={item.to}
      className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
      title={collapsed ? item.label : undefined}
    >
      <item.icon size={17} />
      {!collapsed && <span className="nav-item-label">{item.label}</span>}
    </NavLink>
  );
}

export default function Sidebar({ collapsed, onToggle }) {
  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      {/* Logo */}
      <div className="sidebar-logo">
        <div className="logo-icon">D'</div>
        <div className="logo-text">
          <div className="logo-name">D'Luca</div>
          <div className="logo-tag">Bistro &amp; Cafe</div>
        </div>
      </div>

      {/* Nav */}
      <nav className="sidebar-nav">
        {NAV.map(group => (
          <div key={group.section}>
            <div className="nav-section-label">{group.section}</div>
            {group.items.map(item => (
              <NavItem key={item.label} item={item} collapsed={collapsed} />
            ))}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="sidebar-footer">
        <div className="user-card">
          <div className="user-avatar">A</div>
          {!collapsed && (
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <div className="user-name">Admin</div>
              <div className="user-role">Restaurant Owner</div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
