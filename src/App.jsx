import React, { useState } from 'react';
import { Routes, Route } from 'react-router-dom';
import { LayoutDashboard, BarChart2, Users, CreditCard, BookOpen } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Dashboard from './pages/Dashboard';
import SalesTracking from './pages/SalesTracking';
import Attendance from './pages/Attendance';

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

const BOTTOM_NAV = [
  { label: 'Dashboard',  icon: LayoutDashboard, to: '/' },
  { label: 'Sales',      icon: BarChart2,        to: '/sales' },
  { label: 'Attendance', icon: Users,            to: '/attendance' },
  { label: 'Payroll',    icon: CreditCard,       to: '/payroll' },
  { label: 'Accounting', icon: BookOpen,         to: '/accounting/transactions' },
];

export default function App() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="app-layout">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />

      <main className={`main-content ${collapsed ? 'sidebar-collapsed' : ''}`}>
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
          <Route path="/payroll"                   element={<Placeholder name="Payroll" />} />
        </Routes>
      </main>

      {/* Mobile bottom nav */}
      <nav className="bottom-nav">
        <div className="bottom-nav-items">
          {BOTTOM_NAV.map(item => (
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
