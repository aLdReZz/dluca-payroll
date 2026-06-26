import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { useUserRole } from '../context/UserRoleContext';
import { Save } from 'lucide-react';
import { getEmployeeDisplayName } from '../lib/utils';

export default function MyProfile() {
  const { employees, upsertEmployee, loading } = useApp();
  const { employeeId } = useUserRole();

  const employee = employees.find(e => e.id === employeeId);

  const [form, setForm] = useState({
    firstName: '', lastName: '', email: '', mobile: '', role: '',
  });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (employee) {
      setForm({
        firstName: employee.firstName || employee.name || '',
        lastName: employee.lastName || '',
        email: employee.email || '',
        mobile: employee.mobile || '',
        role: employee.role || '',
      });
    }
  }, [employee]);

  function handleChange(field, value) {
    setForm(prev => ({ ...prev, [field]: value }));
  }

  function handleSave() {
    if (!employee) return;
    upsertEmployee({ ...employee, ...form });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  if (!employee) {
    return (
      <div>
        <div className="page-header"><div><div className="page-title">My Profile</div></div></div>
        <div className="page-body">
          <div className="card" style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
            No profile data found. Please contact the owner.
          </div>
        </div>
      </div>
    );
  }

  const inputStyle = {
    width: '100%', padding: '8px 12px', borderRadius: 8,
    background: 'var(--bg-2)', color: 'var(--text)',
    border: '1px solid var(--border)',
    fontSize: 13, boxSizing: 'border-box',
  };

  if (loading) return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">My Profile</div>
          <div className="page-subtitle">Loading…</div>
        </div>
      </div>
      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {[1,2,3].map(i => <div key={i} className="skeleton" style={{ height: 60, borderRadius: 'var(--radius)' }} />)}
      </div>
    </div>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">My Profile</div>
          <div className="page-subtitle">{getEmployeeDisplayName(employee)} — {employee.role}</div>
        </div>
        <button className="btn btn-primary" onClick={handleSave}>
          <Save size={16} /> {saved ? 'Saved!' : 'Save'}
        </button>
      </div>

      <div className="page-body">
        <div className="card" style={{ maxWidth: 480 }}>
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>First Name</label>
            <input
              style={inputStyle}
              value={form.firstName}
              onChange={e => handleChange('firstName', e.target.value)}
              placeholder="First Name"
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Last Name</label>
            <input
              style={inputStyle}
              value={form.lastName}
              onChange={e => handleChange('lastName', e.target.value)}
              placeholder="Last Name"
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Email</label>
            <input
              style={inputStyle}
              value={form.email}
              onChange={e => handleChange('email', e.target.value)}
              placeholder="your@email.com"
              type="email"
            />
            <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 4 }}>
              This should match your Google login email for payslip access.
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Mobile</label>
            <input
              style={inputStyle}
              value={form.mobile}
              onChange={e => handleChange('mobile', e.target.value)}
              placeholder="+63 9XX XXX XXXX"
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Role</label>
            <input
              style={{ ...inputStyle, color: 'var(--text-2)' }}
              value={form.role}
              disabled
            />
            <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 4 }}>
              Your position is set by the owner.
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Hourly Rate</label>
            <div style={{
              ...inputStyle, color: 'var(--text-2)', background: 'var(--bg-1)',
              display: 'flex', alignItems: 'center',
            }}>
              &#8369; {(employee.rate || 0).toFixed(2)} / hr
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 4 }}>
              Your rate is set by the owner.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const labelStyle = {
  display: 'block', fontSize: 11, fontWeight: 600,
  color: 'var(--text-2)', marginBottom: 4,
  textTransform: 'uppercase', letterSpacing: '0.5px',
};
