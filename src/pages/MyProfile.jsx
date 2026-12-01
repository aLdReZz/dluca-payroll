import { useFormDraft } from '../lib/useFormDraft';
import { saveMyMobile } from '../lib/staffService';
import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { useUserRole } from '../context/UserRoleContext';
import { Save } from 'lucide-react';
import { getEmployeeDisplayName } from '../lib/utils';
import './MobileUsability.css';

export default function MyProfile() {
  const { employees, loading } = useApp();
  const { employeeId } = useUserRole();

  const employee = employees.find(e => e.id === employeeId);

  const [form, setForm] = useState({
    firstName: '', lastName: '', email: '', mobile: '', role: '',
  });
  const [confirmedMobile, setConfirmedMobile] = useState('');
  const [profileReady, setProfileReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useFormDraft(form.mobile, profileReady, `my-profile-draft:${employee?.id}:${confirmedMobile}`, confirmedMobile);

  useEffect(() => {
    if (employee) {
      setConfirmedMobile(employee.mobile || ''); setProfileReady(true);
      setForm({
        firstName: employee.firstName || employee.name || '',
        lastName: employee.lastName || '',
        email: employee.email || '',
        mobile: employee.mobile || '',
        role: employee.role || '',
      });
    }
  }, [employee?.id]);

  function handleChange(field, value) {
    setSaved(false);
    setForm(prev => ({ ...prev, [field]: value }));
  }

  async function handleSave() {
    if (!employee || saving) return;
    setSaving(true); setError(''); setSaved(false);
    try { const mobile = form.mobile.trim(); await saveMyMobile(mobile, confirmedMobile); setConfirmedMobile(mobile); setForm(previous => ({ ...previous, mobile })); setSaved(true); }
    catch (failure) { setError(failure.message || 'Could not save. Your changes are still here.'); }
    finally { setSaving(false); }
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
        <button className="btn btn-primary mobile-tap-target" onClick={handleSave} disabled={saving}>
          <Save size={16} /> {saving ? 'Saving…' : saved ? 'Saved!' : 'Save'}
        </button>
      </div>

      <div className="page-body">
        {error && <p role="alert">{error}</p>}
        <p style={{ color: 'var(--text-2)', fontSize: 12 }}>You can update your mobile number. Contact the owner for name, login email or payroll changes.</p>
        <div className="card" style={{ maxWidth: 480 }}>
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>First Name</label>
            <input
              className="mobile-form-control"
              style={inputStyle}
              value={form.firstName} readOnly
              onChange={e => handleChange('firstName', e.target.value)}
              placeholder="First Name"
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Last Name</label>
            <input
              className="mobile-form-control"
              style={inputStyle}
              value={form.lastName} readOnly
              onChange={e => handleChange('lastName', e.target.value)}
              placeholder="Last Name"
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Email</label>
            <input
              className="mobile-form-control"
              style={inputStyle}
              value={form.email} readOnly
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
              className="mobile-form-control"
              style={inputStyle}
              value={form.mobile} disabled={saving}
              onChange={e => handleChange('mobile', e.target.value)}
              placeholder="+63 9XX XXX XXXX"
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Role</label>
            <input
              className="mobile-form-control"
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
