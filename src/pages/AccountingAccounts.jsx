import React, { useState, useMemo } from 'react';
import { Plus, Trash2, Pencil, X, Check, ChevronDown } from 'lucide-react';
import { useApp } from '../context/AppContext';

// ─── Account types with colors ────────────────────────────────────
const ACCOUNT_TYPES = [
  { value: 'Revenue',             color: 'green',  bg: 'rgba(52,211,153,0.1)',  text: '#34d399' },
  { value: 'Cost of Goods Sold',  color: 'yellow', bg: 'rgba(251,191,36,0.1)', text: '#fbbf24' },
  { value: 'Operating Expense',   color: 'red',    bg: 'rgba(248,113,113,0.1)', text: '#f87171' },
  { value: 'Other Income',        color: 'blue',   bg: 'rgba(96,165,250,0.1)', text: '#60a5fa' },
  { value: 'Other Expense',       color: 'purple', bg: 'rgba(167,139,250,0.1)', text: '#a78bfa' },
  { value: 'Asset',               color: 'orange', bg: 'rgba(232,124,58,0.12)', text: '#e87c3a' },
  { value: 'Liability',           color: 'gray',   bg: 'rgba(255,255,255,0.07)', text: 'var(--text-2)' },
];

const typeStyle = (type) => ACCOUNT_TYPES.find(t => t.value === type) || ACCOUNT_TYPES[6];

// Pre-seeded defaults shown on first load (not saved to Firestore — purely UI)
const DEFAULT_ACCOUNTS = [
  { id: 'default-1', name: 'POS Sales',            type: 'Revenue',            description: 'Sales from Utak POS system', isDefault: true },
  { id: 'default-2', name: 'Other Income',          type: 'Other Income',       description: 'Non-POS income entries', isDefault: true },
  { id: 'default-3', name: 'Cost of Goods Sold',   type: 'Cost of Goods Sold', description: 'Direct cost of items sold (from CSV)', isDefault: true },
  { id: 'default-4', name: 'Rent',                  type: 'Operating Expense',  description: 'Monthly space rental', isDefault: true },
  { id: 'default-5', name: 'Utilities',             type: 'Operating Expense',  description: 'Electric, water, internet', isDefault: true },
  { id: 'default-6', name: 'Supplies',              type: 'Operating Expense',  description: 'Consumable operating supplies', isDefault: true },
  { id: 'default-7', name: 'Payroll',               type: 'Operating Expense',  description: 'Staff wages and service charge', isDefault: true },
  { id: 'default-8', name: 'Marketing',             type: 'Operating Expense',  description: 'Ads, promotions, social media', isDefault: true },
  { id: 'default-9', name: 'Miscellaneous',         type: 'Operating Expense',  description: 'Other operating costs', isDefault: true },
];

function TypeBadge({ type }) {
  const s = typeStyle(type);
  return (
    <span style={{
      background: s.bg, color: s.text,
      padding: '3px 10px', borderRadius: 6,
      fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap',
    }}>{type}</span>
  );
}

// ─── Add / Edit Modal ─────────────────────────────────────────────
function AccountModal({ account, onClose, onSave }) {
  const [name, setName]         = useState(account?.name || '');
  const [type, setType]         = useState(account?.type || 'Operating Expense');
  const [description, setDesc]  = useState(account?.description || '');

  function handleSubmit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({ ...account, name: name.trim(), type, description: description.trim() });
    onClose();
  }

  const isEdit = !!account?.id;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 200,
      background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{
        background: 'var(--surface)', border: '1px solid var(--border)',
        borderRadius: 20, padding: '28px 28px 24px', width: '100%', maxWidth: 420,
        boxShadow: '0 24px 64px rgba(0,0,0,0.7)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>
            {isEdit ? 'Edit Account' : 'New Account'}
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500, display: 'block', marginBottom: 6 }}>Account Name</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} required
              placeholder="e.g. Packaging Supplies"
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 14,
                outline: 'none', boxSizing: 'border-box',
              }} />
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500, display: 'block', marginBottom: 6 }}>Type</label>
            <div style={{ position: 'relative' }}>
              <select value={type} onChange={e => setType(e.target.value)}
                style={{
                  width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                  borderRadius: 10, padding: '10px 36px 10px 12px', color: 'var(--text-1)',
                  fontSize: 14, outline: 'none', appearance: 'none', cursor: 'pointer', boxSizing: 'border-box',
                }}>
                {ACCOUNT_TYPES.map(t => <option key={t.value} value={t.value}>{t.value}</option>)}
              </select>
              <ChevronDown size={14} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500, display: 'block', marginBottom: 6 }}>
              Description <span style={{ color: 'var(--text-3)' }}>(optional)</span>
            </label>
            <input type="text" value={description} onChange={e => setDesc(e.target.value)}
              placeholder="What this account tracks"
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 14,
                outline: 'none', boxSizing: 'border-box',
              }} />
          </div>

          <button type="submit" style={{
            marginTop: 4,
            background: 'var(--accent)', color: '#fff', border: 'none',
            borderRadius: 10, padding: '12px 0', fontSize: 14, fontWeight: 700, cursor: 'pointer',
          }}>
            {isEdit ? 'Save Changes' : 'Add Account'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
export default function AccountingAccounts() {
  // Custom accounts stored in component state (persisted via localStorage for simplicity —
  // this is reference data, not financial data, so no Firestore needed)
  const [customAccounts, setCustomAccounts] = useState(() => {
    try {
      const saved = localStorage.getItem('dluca_chart_of_accounts');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [modal, setModal]           = useState(null); // null | 'add' | account object
  const [deleteConfirm, setDelete]  = useState(null);
  const [filterType, setFilterType] = useState('');

  const allAccounts = useMemo(() => [...DEFAULT_ACCOUNTS, ...customAccounts], [customAccounts]);

  const filtered = useMemo(() => {
    if (!filterType) return allAccounts;
    return allAccounts.filter(a => a.type === filterType);
  }, [allAccounts, filterType]);

  // Group by type for display
  const grouped = useMemo(() => {
    const map = {};
    for (const a of filtered) {
      if (!map[a.type]) map[a.type] = [];
      map[a.type].push(a);
    }
    return ACCOUNT_TYPES.filter(t => map[t.value]).map(t => ({ type: t.value, accounts: map[t.value] }));
  }, [filtered]);

  function saveCustom(accounts) {
    setCustomAccounts(accounts);
    localStorage.setItem('dluca_chart_of_accounts', JSON.stringify(accounts));
  }

  function handleSave(account) {
    if (account.id && !account.isDefault) {
      // Edit existing custom
      saveCustom(customAccounts.map(a => a.id === account.id ? account : a));
    } else if (!account.id) {
      // New
      const newAcc = { ...account, id: `custom-${Date.now()}` };
      saveCustom([...customAccounts, newAcc]);
    }
  }

  function handleDelete(account) {
    saveCustom(customAccounts.filter(a => a.id !== account.id));
    setDelete(null);
  }

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div>
          <div className="page-title">Chart of Accounts</div>
          <div className="page-subtitle">Account categories used across your books</div>
        </div>
        <button onClick={() => setModal('add')} style={{
          display: 'flex', alignItems: 'center', gap: 8,
          background: 'var(--accent)', color: '#fff', border: 'none',
          borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
        }}>
          <Plus size={16} /> Add Account
        </button>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* Type filter pills */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={() => setFilterType('')} style={{
            padding: '5px 14px', borderRadius: 20, border: '1px solid',
            borderColor: !filterType ? 'var(--accent)' : 'var(--border)',
            background: !filterType ? 'rgba(232,124,58,0.12)' : 'transparent',
            color: !filterType ? 'var(--accent)' : 'var(--text-2)',
            fontSize: 12, fontWeight: 600, cursor: 'pointer',
          }}>All</button>
          {ACCOUNT_TYPES.map(t => (
            <button key={t.value} onClick={() => setFilterType(t.value)} style={{
              padding: '5px 14px', borderRadius: 20, border: '1px solid',
              borderColor: filterType === t.value ? t.text : 'var(--border)',
              background: filterType === t.value ? t.bg : 'transparent',
              color: filterType === t.value ? t.text : 'var(--text-2)',
              fontSize: 12, fontWeight: 600, cursor: 'pointer',
            }}>{t.value}</button>
          ))}
        </div>

        {/* Grouped account tables */}
        {grouped.map(({ type, accounts }) => {
          const s = typeStyle(type);
          return (
            <div key={type} style={{
              background: 'var(--surface)', border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)', overflow: 'hidden',
            }}>
              {/* Group header */}
              <div style={{
                padding: '12px 20px',
                borderBottom: '1px solid var(--border)',
                display: 'flex', alignItems: 'center', gap: 10,
                background: 'var(--surface-2)',
              }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: s.text, flexShrink: 0 }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: s.text, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{type}</span>
                <span style={{ fontSize: 11, color: 'var(--text-3)', marginLeft: 'auto' }}>{accounts.length} account{accounts.length !== 1 ? 's' : ''}</span>
              </div>

              {/* Account rows */}
              {accounts.map((account, i) => (
                <div key={account.id} style={{
                  display: 'flex', alignItems: 'center', gap: 16,
                  padding: '13px 20px',
                  borderBottom: i < accounts.length - 1 ? '1px solid var(--border)' : undefined,
                  transition: 'background 0.1s',
                }} className="table-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{account.name}</span>
                      {account.isDefault && (
                        <span style={{
                          fontSize: 10, fontWeight: 600, color: 'var(--text-3)',
                          background: 'var(--surface-3)', padding: '1px 6px', borderRadius: 4,
                        }}>default</span>
                      )}
                    </div>
                    {account.description && (
                      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{account.description}</div>
                    )}
                  </div>

                  {/* Actions — only for custom accounts */}
                  {!account.isDefault && (
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      {deleteConfirm?.id === account.id ? (
                        <>
                          <button onClick={() => handleDelete(account)} style={{
                            background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.3)',
                            color: '#f87171', borderRadius: 6, padding: '4px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                          }}>Delete</button>
                          <button onClick={() => setDelete(null)} style={{
                            background: 'var(--surface-2)', border: '1px solid var(--border)',
                            color: 'var(--text-2)', borderRadius: 6, padding: '4px 10px', fontSize: 11, cursor: 'pointer',
                          }}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => setModal(account)} style={{
                            background: 'none', border: 'none', color: 'var(--text-3)',
                            cursor: 'pointer', padding: 6, borderRadius: 6, display: 'flex', alignItems: 'center',
                          }} title="Edit">
                            <Pencil size={13} />
                          </button>
                          <button onClick={() => setDelete(account)} style={{
                            background: 'none', border: 'none', color: 'var(--text-3)',
                            cursor: 'pointer', padding: 6, borderRadius: 6, display: 'flex', alignItems: 'center',
                          }} title="Delete" className="delete-btn">
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: '64px 24px' }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>📂</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6 }}>No accounts found</div>
            <div style={{ fontSize: 13, color: 'var(--text-3)' }}>Try a different filter or add a new account.</div>
          </div>
        )}

        {/* Note */}
        <div style={{
          background: 'var(--surface-2)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius)', padding: '12px 16px',
          fontSize: 12, color: 'var(--text-3)', lineHeight: 1.7,
        }}>
          <strong style={{ color: 'var(--text-2)' }}>Default accounts</strong> are built in and map to your expense categories in Accounting → Transactions.
          Add custom accounts to expand your chart — they appear here for reference.
        </div>
      </div>

      <style>{`
        .table-row:hover { background: var(--surface-2); }
        .delete-btn:hover { color: var(--red) !important; }
      `}</style>

      {modal && (
        <AccountModal
          account={modal === 'add' ? null : modal}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
