import '../components/accounting.css';
import { useState, useMemo, useRef, useEffect } from 'react';
import { Plus, Trash2, Pencil, X, ChevronDown } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ACCOUNT_TYPES, typeStyle } from '../lib/accounts';

// ─── Custom styled dropdown ───────────────────────────────────────
function TypeDropdown({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" onClick={() => setOpen(o => !o)} style={{
        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: 'var(--surface-2)', border: '1px solid var(--border)',
        borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 14,
        cursor: 'pointer', outline: 'none', textAlign: 'left',
      }}>
        <span>{value}</span>
        <ChevronDown size={14} style={{ color: 'var(--text-3)', transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : 'rotate(0)' }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 50,
          background: 'rgba(22,22,28,0.97)',
          backdropFilter: 'blur(24px) saturate(200%)',
          WebkitBackdropFilter: 'blur(24px) saturate(200%)',
          borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.8)', padding: 5,
          maxHeight: 260, overflowY: 'auto',
        }}>
          {ACCOUNT_TYPES.map(t => (
            <button key={t.value} type="button" onClick={() => { onChange(t.value); setOpen(false); }} style={{
              display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
              padding: '9px 12px', border: 'none', borderRadius: 8,
              background: value === t.value ? 'rgba(255,255,255,0.08)' : 'transparent',
              color: value === t.value ? 'var(--text-1)' : 'var(--text-2)',
              fontSize: 13, fontWeight: value === t.value ? 600 : 400, cursor: 'pointer',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.07)'}
            onMouseLeave={e => e.currentTarget.style.background = value === t.value ? 'rgba(255,255,255,0.08)' : 'transparent'}
            >
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: t.text, flexShrink: 0 }} />
              {t.value}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Add / Edit Modal ─────────────────────────────────────────────
function AccountModal({ account, onClose, onSave }) {
  const [name, setName]         = useState(account?.name || '');
  const [type, setType]         = useState(account?.type || 'Operating Expense');
  const [description, setDesc]  = useState(account?.description || '');

  const dialog = useRef(null);
  useEffect(() => { const element = dialog.current; element.showModal(); return () => element.close(); }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function handleSubmit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (await onSave({ ...account, name: name.trim(), type, description: description.trim() }) === false) throw new Error('Could not save this category. Please retry.');
      onClose();
    } catch (failure) { setError(failure.message); setBusy(false); }
  }

  const isEdit = !!account?.id;

  return (
    <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} className="accounting-dialog" style={{
      position: 'fixed', inset: 0, zIndex: 200, margin: 'auto', padding: 0, width: 'min(100% - 32px, 420px)', border: 0, maxHeight: '90dvh', overflowY: 'auto',
      background: 'var(--surface)',
    }} role="dialog" aria-modal="true" aria-label="Category editor" onClick={e => !busy && e.target === e.currentTarget && onClose()}>
      <div style={{
        background: 'var(--surface)', border: '1px solid var(--border)',
        borderRadius: 20, padding: '28px 28px 24px', width: '100%', maxWidth: 420,
        boxShadow: '0 24px 64px rgba(0,0,0,0.7)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>
            {isEdit ? 'Edit Account' : 'New Account'}
          </div>
          <button disabled={busy} onClick={onClose} aria-label="Close category editor" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500, display: 'block', marginBottom: 6 }}>Account Name</label>
            <input type="text" aria-label="Account name" disabled={busy} value={name} onChange={e => setName(e.target.value)} required autoFocus
              placeholder="e.g. Packaging Supplies"
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 14,
                outline: 'none', boxSizing: 'border-box',
              }} />
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500, display: 'block', marginBottom: 6 }}>Type</label>
            <TypeDropdown value={type} onChange={setType} />
            <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6, lineHeight: 1.5 }}>
              {type === 'Revenue' || type === 'Other Income'
                ? 'Will appear as an Income category in transactions.'
                : (type === 'Cost of Goods Sold' || type === 'Operating Expense' || type === 'Other Expense')
                ? 'Will appear as an Expense category in transactions.'
                : 'Balance-sheet category: available for money in/out, outside the P&L.'}
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500, display: 'block', marginBottom: 6 }}>
              Description <span style={{ color: 'var(--text-3)' }}>(optional)</span>
            </label>
            <input type="text" aria-label="Description" disabled={busy} value={description} onChange={e => setDesc(e.target.value)}
              placeholder="What this account tracks"
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 14,
                outline: 'none', boxSizing: 'border-box',
              }} />
          </div>

          <button type="submit" disabled={busy} style={{
            marginTop: 4,
            background: 'var(--accent)', color: '#fff', border: 'none',
            borderRadius: 10, padding: '12px 0', fontSize: 14, fontWeight: 700, cursor: 'pointer',
          }}>
            {busy ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Account'}
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      </div>
    </dialog>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
export default function AccountingAccounts() {
  const { chartOfAccounts, addAccount, updateAccount, deleteAccount, resetAccounts, loading, accountingLoading, accountingError } = useApp();

  const [modal, setModal]           = useState(null); // null | 'add' | account object
  const [deleteConfirm, setDelete]  = useState(null);
  const [filterType, setFilterType] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const filtered = useMemo(() => {
    return chartOfAccounts.filter(a => (showArchived || !a.archived) && (!filterType || a.type === filterType));
  }, [chartOfAccounts, filterType, showArchived]);

  // Group by type for display
  const grouped = useMemo(() => {
    const map = {};
    for (const a of filtered) {
      if (!map[a.type]) map[a.type] = [];
      map[a.type].push(a);
    }
    return ACCOUNT_TYPES.filter(t => map[t.value]).map(t => ({ type: t.value, accounts: map[t.value] }));
  }, [filtered]);

  function handleSave(account) {
    return account.id ? updateAccount(account.id, account) : addAccount(account);
  }

  async function handleDelete(account) {
    try { if (await deleteAccount(account.id) === false) throw new Error('Could not remove this category. Please retry.'); setDelete(null); }
    catch (error) { alert(error.message); }
  }

  if (accountingError) return <div className="page-body" role="alert">{accountingError}</div>;
  if (loading || accountingLoading) return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">Chart of Accounts</div>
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
      {/* Header */}
      <div className="page-header">
        <div>
          <div className="page-title">Chart of Accounts</div>
          <div className="page-subtitle">The master list — drives transaction categories &amp; P&amp;L</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={async () => { if (window.confirm('Add missing suggested categories? Your existing categories and report history will be kept.')) { if (await resetAccounts() === false) alert('Could not add suggested categories. Please retry.'); } }} style={{
            display: 'flex', alignItems: 'center', gap: 7,
            background: 'var(--surface-2)', color: 'var(--text-1)', border: '1px solid var(--border)',
            borderRadius: 10, padding: '10px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
          }}>
            Load suggested
          </button>
          <button onClick={() => setModal('add')} style={{
            display: 'flex', alignItems: 'center', gap: 8,
            background: 'var(--accent)', color: '#fff', border: 'none',
            borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
          }}>
            <Plus size={16} /> Add Account
          </button>
        </div>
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

        <label style={{fontSize:12,color:'var(--text-2)'}}><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Show archived categories</label>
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
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{account.name}{account.archived && <small> · Archived</small>}</div>
                    {account.description && (
                      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{account.description}</div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    {account.archived && <button className="accounting-button" onClick={()=>updateAccount(account.id,{archived:false})}>Restore</button>}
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
          Choose the specific category when recording money in or out. The P&amp;L uses account types and the explicit cash-basis treatment on imported sales collections and salary payments. Removing a category used by transactions archives it. Archived categories remain available to historical reports.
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
