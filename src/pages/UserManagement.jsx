import React, { useState, useEffect } from 'react';
import { useUserRole } from '../context/UserRoleContext';
import { useApp } from '../context/AppContext';
import { getAllUserRoles, deleteUserRole, createInvite, getAllInvites, deleteInvite } from '../lib/rolesService';
import { Trash2, UserPlus } from 'lucide-react';
import { getEmployeeDisplayName } from '../lib/utils';
import './MobileUsability.css';

export default function UserManagement() {
  const { isOwner } = useUserRole();
  const { employees } = useApp();
  const [users, setUsers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  async function refresh() {
    setLoading(true);
    const [userData, inviteData] = await Promise.all([
      getAllUserRoles(),
      getAllInvites(),
    ]);
    setUsers(userData);
    setInvites(inviteData);
    setLoading(false);
  }

  useEffect(() => { refresh(); }, []);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  }

  async function handleAdd(e) {
    e.preventDefault();
    if (!selectedEmpId || !email.trim()) return;
    setSaving(true);
    try {
      await createInvite(email.trim(), selectedEmpId);
      showToast('Invite created. Staff member can now log in with their Google account.');
      setSelectedEmpId('');
      setEmail('');
      setFormOpen(false);
      refresh();
    } catch (err) {
      showToast('Error: ' + err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(uid, userEmail) {
    if (!confirm(`Remove access for ${userEmail}?`)) return;
    try {
      await deleteUserRole(uid);
      showToast('User removed.');
      refresh();
    } catch (err) {
      showToast('Error: ' + err.message);
    }
  }

  async function handleCancelInvite(inviteEmail) {
    try {
      await deleteInvite(inviteEmail);
      showToast('Invite cancelled.');
      refresh();
    } catch (err) {
      showToast('Error: ' + err.message);
    }
  }

  if (!isOwner) {
    return (
      <div>
        <div className="page-header"><div><div className="page-title">Access Denied</div></div></div>
        <div className="page-body">
          <div className="card" style={{ textAlign: 'center', padding: 64 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>🚫</div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>You do not have access to this page.</div>
          </div>
        </div>
      </div>
    );
  }

  const linkedIds = new Set([
    ...users.map(u => u.employeeId),
    ...invites.map(i => i.employeeId),
  ]);
  const unlinkedEmployees = employees.filter(e => !linkedIds.has(e.id) && e.active !== false);

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">User Management</div>
          <div className="page-subtitle">Control who can access the app</div>
        </div>
        <button className="btn btn-primary mobile-tap-target" onClick={() => setFormOpen(o => !o)}>
          <UserPlus size={16} /> Add Staff
        </button>
      </div>

      <div className="page-body">
        {/* Add Staff Form */}
        {formOpen && (
          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text)' }}>
              Add Staff Access
            </div>
            <form onSubmit={handleAdd} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label style={{ display: 'block', fontSize: 11, marginBottom: 4, color: 'var(--text-2)' }}>
                  Employee
                </label>
                <select
                  className="mobile-form-control"
                  value={selectedEmpId}
                  onChange={e => setSelectedEmpId(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '7px 10px', borderRadius: 8,
                    background: 'var(--bg-2)', color: 'var(--text)', border: '1px solid var(--border)',
                    fontSize: 13,
                  }}
                >
                  <option value="">Select employee...</option>
                  {unlinkedEmployees.map(e => (
                    <option key={e.id} value={e.id}>{getEmployeeDisplayName(e)} — {e.role}</option>
                  ))}
                  {employees.filter(e => users.some(u => u.employeeId === e.id)).map(e => (
                    <option key={e.id} value={e.id} disabled>{getEmployeeDisplayName(e)} — already linked</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 2, minWidth: 200 }}>
                <label style={{ display: 'block', fontSize: 11, marginBottom: 4, color: 'var(--text-2)' }}>
                  Google Email
                </label>
                <input
                  className="mobile-form-control"
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="staff@gmail.com"
                  required
                  style={{
                    width: '100%', padding: '7px 10px', borderRadius: 8,
                    background: 'var(--bg-2)', color: 'var(--text)', border: '1px solid var(--border)',
                    fontSize: 13,
                  }}
                />
              </div>
              <button type="submit" className="btn btn-primary mobile-tap-target" disabled={saving} style={{ height: 35 }}>
                {saving ? 'Adding...' : 'Add'}
              </button>
            </form>
            {unlinkedEmployees.length === 0 && (
              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 8 }}>
                All employees are already linked to a user account.
              </div>
            )}
          </div>
        )}

        {/* Users Table */}
        <div className="card">
          {loading ? (
            <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>Loading...</div>
          ) : users.length === 0 && invites.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 48 }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>👤</div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>No users yet</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
                Add staff members to let them access their attendance and payslips.
              </div>
            </div>
          ) : (
            <div>
              {/* Active Users */}
              {users.length > 0 && (
                <table className="user-access-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th style={thStyle}>Email</th>
                      <th style={thStyle}>Role</th>
                      <th style={thStyle}>Linked Employee</th>
                      <th style={{ ...thStyle, width: 60 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map(u => {
                      const emp = employees.find(e => e.id === u.employeeId);
                      return (
                        <tr key={u.uid} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td className="user-access-primary" style={tdStyle}>{u.email}</td>
                          <td data-label="Role" style={tdStyle}>
                            <span style={{
                              background: u.role === 'owner' ? 'rgba(197,160,80,0.15)' : 'rgba(91,156,255,0.15)',
                              color: u.role === 'owner' ? '#c5a050' : '#5b9cff',
                              padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                            }}>
                              {u.role}
                            </span>
                          </td>
                          <td data-label="Linked employee" style={tdStyle}>{emp ? `${getEmployeeDisplayName(emp)} (${emp.role})` : '—'}</td>
                          <td className="user-access-action" style={tdStyle}>
                            {u.role !== 'owner' && (
                              <button
                                onClick={() => handleRemove(u.uid, u.email)}
                                className="mobile-tap-target"
                                aria-label={`Remove access for ${u.email}`}
                                style={{
                                  background: 'none', border: 'none', color: 'var(--red)',
                                  cursor: 'pointer', padding: 4,
                                }}
                                title="Remove user"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {/* Pending Invites */}
              {invites.length > 0 && (
                <div style={{ marginTop: users.length > 0 ? 16 : 0 }}>
                  {users.length > 0 && (
                    <div style={{
                      fontSize: 11, fontWeight: 600, color: 'var(--text-2)',
                      textTransform: 'uppercase', letterSpacing: '0.5px',
                      padding: '8px 12px',
                    }}>
                      Pending Invites
                    </div>
                  )}
                  <table className="user-access-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border)' }}>
                        <th style={thStyle}>Email</th>
                        <th style={thStyle}>Status</th>
                        <th style={thStyle}>Linked Employee</th>
                        <th style={{ ...thStyle, width: 60 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {invites.map(inv => {
                        const emp = employees.find(e => e.id === inv.employeeId);
                        return (
                          <tr key={inv.id} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td className="user-access-primary" style={tdStyle}>{inv.email}</td>
                            <td data-label="Status" style={tdStyle}>
                              <span style={{
                                background: 'rgba(197,160,80,0.12)',
                                color: '#c5a050',
                                padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                              }}>
                                pending
                              </span>
                            </td>
                            <td data-label="Linked employee" style={tdStyle}>{emp ? `${getEmployeeDisplayName(emp)} (${emp.role})` : '—'}</td>
                            <td className="user-access-action" style={tdStyle}>
                              <button
                                onClick={() => handleCancelInvite(inv.email)}
                                className="mobile-tap-target"
                                aria-label={`Cancel invite for ${inv.email}`}
                                style={{
                                  background: 'none', border: 'none', color: 'var(--red)',
                                  cursor: 'pointer', padding: 4,
                                }}
                                title="Cancel invite"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: 24, right: 24,
          background: 'var(--bg-2)', border: '1px solid var(--border)',
          borderRadius: 12, padding: '12px 20px',
          color: 'var(--text)', fontSize: 13, fontWeight: 500,
          zIndex: 9999, boxShadow: '0 4px 24px rgba(0,0,0,0.4)',
        }}>
          {toast}
        </div>
      )}
    </div>
  );
}

const thStyle = {
  textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 600,
  color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.5px',
};

const tdStyle = {
  padding: '10px 12px', fontSize: 13, color: 'var(--text)',
};
