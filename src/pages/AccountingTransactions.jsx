import React, { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, Pencil, X, ChevronDown, Search, Check, ArrowUpRight, ArrowDownLeft, ArrowLeftRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { format, parseISO, isValid } from 'date-fns';
import { getDateRange } from '../lib/utils';
import DateRangePicker, { MiniCalendar } from '../components/DateRangePicker';

// ─── Constants ────────────────────────────────────────────────────
const INCOME_CATEGORIES  = ['Cash Sales', 'Online Sales — GHL', 'Online Sales — Grab', 'Other Income', 'Interest Income'];
const EXPENSE_CATEGORIES = ['Payroll', 'Purchase Orders', 'Supplies', 'Utilities', 'Rent', 'Marketing', 'Bank Fees', 'Service Charge Disbursement', 'Miscellaneous'];
const TRANSFER_CATEGORIES = ['Internal Transfer'];
const ALL_CATEGORIES = [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES, ...TRANSFER_CATEGORIES];

const ACCOUNTS = [
  { value: 'rcbc',  label: 'RCBC',  color: '#60a5fa' },
  { value: 'cash',  label: 'Cash',  color: '#fbbf24' },
  { value: 'gcash', label: 'GCash', color: '#34d399' },
];

const TYPES = [
  { value: 'income',   label: 'Income',   icon: ArrowDownLeft,  color: '#34d399', bg: 'rgba(52,211,153,0.12)' },
  { value: 'expense',  label: 'Expense',  icon: ArrowUpRight,   color: '#f87171', bg: 'rgba(248,113,113,0.12)' },
  { value: 'transfer', label: 'Transfer', icon: ArrowLeftRight, color: '#a78bfa', bg: 'rgba(167,139,250,0.12)' },
];

function peso(n) {
  return '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function typeConfig(type) { return TYPES.find(t => t.value === type) || TYPES[1]; }
function accountConfig(acc) { return ACCOUNTS.find(a => a.value === acc) || ACCOUNTS[0]; }

function categoriesFor(type) {
  if (type === 'income')   return INCOME_CATEGORIES;
  if (type === 'expense')  return EXPENSE_CATEGORIES;
  return TRANSFER_CATEGORIES;
}

// ─── Badges ───────────────────────────────────────────────────────
function TypeBadge({ type }) {
  const c = typeConfig(type);
  const Icon = c.icon;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: c.bg, color: c.color, padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' }}>
      <Icon size={10} /> {c.label}
    </span>
  );
}

function AccountBadge({ account }) {
  const a = accountConfig(account);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--surface-3)', color: a.color, padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: a.color, display: 'inline-block' }} />
      {a.label}
    </span>
  );
}

// ─── Modal Select (custom, portal-based) ─────────────────────────
function ModalSelect({ value, onChange, options, placeholder, compact = false }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const btnRef = useRef(null);
  const selected = options.find(o => o.value === value);

  useEffect(() => {
    if (!open) return;
    const handler = e => {
      if (btnRef.current && !btnRef.current.contains(e.target) &&
          !e.target.closest('.modal-select-portal')) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  function handleOpen() {
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: r.left, width: r.width });
    }
    setOpen(o => !o);
  }

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <button ref={btnRef} type="button" onClick={handleOpen} style={{
        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: 'var(--surface-2)', border: '1px solid var(--border)',
        borderRadius: compact ? 6 : 10, padding: compact ? '5px 8px' : '10px 12px',
        color: value ? 'var(--text-1)' : 'var(--text-3)',
        fontSize: compact ? 11 : 13, cursor: 'pointer', outline: 'none', textAlign: 'left',
      }}>
        <span>{selected?.label ?? placeholder}</span>
        <ChevronDown size={13} style={{ color: 'var(--text-3)', flexShrink: 0, transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : 'rotate(0)' }} />
      </button>
      {open && createPortal(
        <div className="modal-select-portal" style={{
          position: 'fixed', top: pos.top, left: pos.left, width: pos.width,
          zIndex: 9999,
          background: 'rgba(22,22,28,0.97)',
          backdropFilter: 'blur(24px) saturate(200%)',
          WebkitBackdropFilter: 'blur(24px) saturate(200%)',
          borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.8)',
          padding: 5, maxHeight: 220, overflowY: 'auto',
        }}>
          {options.map(o => (
            <button key={o.value} type="button" onClick={() => { onChange(o.value); setOpen(false); }} style={{
              display: 'block', width: '100%', textAlign: 'left',
              padding: '9px 12px', border: 'none', borderRadius: 8,
              background: value === o.value ? 'rgba(255,255,255,0.09)' : 'transparent',
              color: value === o.value ? 'var(--text-1)' : 'var(--text-2)',
              fontSize: compact ? 11 : 13, fontWeight: value === o.value ? 600 : 400, cursor: 'pointer',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.07)'}
            onMouseLeave={e => e.currentTarget.style.background = value === o.value ? 'rgba(255,255,255,0.09)' : 'transparent'}
            >{o.label}</button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

// ─── Add / Edit Modal ─────────────────────────────────────────────
function EntryModal({ entry, onClose, onSave }) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const isEdit = !!entry?.id;

  const [type,     setType]     = useState(entry?.type     || 'expense');
  const [account,  setAccount]  = useState(entry?.account  || 'cash');
  const [date,     setDate]     = useState(entry?.date     || today);
  const [payee,    setPayee]    = useState(entry?.payee    || '');
  const [category, setCat]      = useState(entry?.category || '');
  const [desc,     setDesc]     = useState(entry?.description || '');
  const [amount,   setAmount]   = useState(entry?.amount   ? String(entry.amount) : '');
  const [status,   setStatus]   = useState(entry?.status   || 'uncleared');

  const cats = categoriesFor(type);

  function handleTypeChange(t) {
    setType(t);
    setCat('');
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!date || !category || !amount || isNaN(parseFloat(amount))) return;
    onSave({
      ...(entry || {}),
      type, account, date,
      payee: payee.trim(),
      category,
      description: desc.trim(),
      amount: parseFloat(amount),
      status,
    });
    onClose();
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 300,
      background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{
        background: 'var(--surface)', border: '1px solid var(--border)',
        borderRadius: 20, padding: '28px', width: '100%', maxWidth: 480,
        boxShadow: '0 32px 80px rgba(0,0,0,0.8)',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>
            {isEdit ? 'Edit Transaction' : 'New Transaction'}
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 4, display: 'flex' }}>
            <X size={18} />
          </button>
        </div>

        {/* Type tabs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', background: 'var(--surface-2)', borderRadius: 10, padding: 3, marginBottom: 20, gap: 2 }}>
          {TYPES.map(t => (
            <button key={t.value} onClick={() => handleTypeChange(t.value)} style={{
              padding: '8px 0', borderRadius: 8, border: 'none', cursor: 'pointer',
              fontWeight: 600, fontSize: 12, transition: 'all 0.15s',
              background: type === t.value ? t.bg : 'transparent',
              color: type === t.value ? t.color : 'var(--text-3)',
            }}>{t.label}</button>
          ))}
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Row: Date + Account */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6 }}>Date</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} required style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13,
                outline: 'none', boxSizing: 'border-box',
              }} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6 }}>Account</label>
              <ModalSelect
                value={account}
                onChange={setAccount}
                options={ACCOUNTS.map(a => ({ value: a.value, label: a.label }))}
              />
            </div>
          </div>

          {/* Payee */}
          <div>
            <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6 }}>Payee / From</label>
            <input type="text" value={payee} onChange={e => setPayee(e.target.value)}
              placeholder={type === 'income' ? 'e.g. GrabFood, GHL' : 'e.g. SM Trece, SnR'}
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13,
                outline: 'none', boxSizing: 'border-box',
              }} />
          </div>

          {/* Category */}
          <div>
            <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6 }}>Category</label>
            <ModalSelect
              value={category}
              onChange={setCat}
              placeholder="Select category"
              options={cats.map(c => ({ value: c, label: c }))}
            />
          </div>

          {/* Memo */}
          <div>
            <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6 }}>
              Memo <span style={{ color: 'var(--text-3)', fontWeight: 400, textTransform: 'none' }}>(optional)</span>
            </label>
            <input type="text" value={desc} onChange={e => setDesc(e.target.value)}
              placeholder="Additional notes"
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13,
                outline: 'none', boxSizing: 'border-box',
              }} />
          </div>

          {/* Row: Amount + Status */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6 }}>Amount (₱)</label>
              <input type="number" value={amount} onChange={e => setAmount(e.target.value)}
                placeholder="0.00" min="0.01" step="0.01" required
                style={{
                  width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                  borderRadius: 10, padding: '10px 12px', color: 'var(--text-1)', fontSize: 13,
                  outline: 'none', boxSizing: 'border-box',
                }} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6 }}>Status</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {['cleared', 'uncleared'].map(s => (
                  <button key={s} type="button" onClick={() => setStatus(s)} style={{
                    padding: '9px 0', borderRadius: 8, border: '1px solid',
                    borderColor: status === s ? 'var(--accent)' : 'var(--border)',
                    background: status === s ? 'rgba(232,124,58,0.12)' : 'transparent',
                    color: status === s ? 'var(--accent)' : 'var(--text-3)',
                    fontSize: 11, fontWeight: 600, cursor: 'pointer', textTransform: 'capitalize',
                  }}>{s}</button>
                ))}
              </div>
            </div>
          </div>

          <button type="submit" style={{
            marginTop: 4, background: 'var(--accent)', color: '#fff', border: 'none',
            borderRadius: 10, padding: '13px 0', fontSize: 14, fontWeight: 700, cursor: 'pointer',
          }}>
            {isEdit ? 'Save Changes' : 'Add Transaction'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Custom Dropdown ──────────────────────────────────────────────
function Dropdown({ value, onChange, options, placeholder }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const selected = options.find(o => o.v === value);

  useEffect(() => {
    if (!open) return;
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button onClick={() => setOpen(o => !o)} style={{
        display: 'flex', alignItems: 'center', gap: 6,
        background: 'var(--surface-2)', border: '1px solid var(--border)',
        borderRadius: 7, padding: '6px 10px',
        color: value ? 'var(--text-1)' : 'var(--text-3)',
        fontSize: 11, fontWeight: 500, cursor: 'pointer', outline: 'none', whiteSpace: 'nowrap',
      }}>
        {selected?.l ?? placeholder}
        <ChevronDown size={11} style={{ color: 'var(--text-3)', transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 100,
          minWidth: 140, padding: 6, marginTop: 2,
          background: 'rgba(22,22,28,0.92)',
          backdropFilter: 'blur(24px) saturate(200%)',
          WebkitBackdropFilter: 'blur(24px) saturate(200%)',
          borderRadius: 14, border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.7)',
        }}>
          {options.map(o => (
            <button key={o.v} onClick={() => { onChange(o.v); setOpen(false); }} style={{
              display: 'block', width: '100%', textAlign: 'left',
              padding: '10px 12px', border: 'none', borderRadius: 10,
              background: value === o.v ? 'rgba(255,255,255,0.08)' : 'transparent',
              color: value === o.v ? 'var(--text-1)' : 'var(--text-2)',
              fontSize: 12, fontWeight: value === o.v ? 600 : 400, cursor: 'pointer',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.07)'}
            onMouseLeave={e => e.currentTarget.style.background = value === o.v ? 'rgba(255,255,255,0.08)' : 'transparent'}
            >{o.l}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Inline Date Picker ───────────────────────────────────────────
function InlineDatePicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);
  const date = value ? new Date(value + 'T00:00:00') : null;

  useEffect(() => {
    if (!open) return;
    const handler = e => {
      if (btnRef.current && !btnRef.current.contains(e.target) &&
          !e.target.closest('.inline-cal-portal')) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  function handleOpen() {
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: r.left });
    }
    setOpen(o => !o);
  }

  return (
    <div style={{ position: 'relative' }}>
      <button ref={btnRef} type="button" onClick={handleOpen} style={{
        width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
        borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 11,
        cursor: 'pointer', outline: 'none', textAlign: 'left', whiteSpace: 'nowrap',
      }}>
        {value ? format(new Date(value + 'T00:00:00'), 'MMM d, yyyy') : 'Pick date'}
      </button>
      {open && createPortal(
        <div className="inline-cal-portal" style={{
          position: 'fixed', top: pos.top, left: pos.left, zIndex: 9999,
          background: 'rgba(22,22,28,0.97)',
          backdropFilter: 'blur(24px) saturate(200%)',
          WebkitBackdropFilter: 'blur(24px) saturate(200%)',
          borderRadius: 14, border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.8)', padding: 8,
        }}>
          <MiniCalendar
            rangeStart={date} rangeEnd={date}
            onDateClick={d => { onChange(format(d, 'yyyy-MM-dd')); setOpen(false); }}
            defaultMonth={date || new Date()}
          />
        </div>,
        document.body
      )}
    </div>
  );
}

// ─── Summary KPI ──────────────────────────────────────────────────
function KPI({ label, value, color, count }) {
  return (
    <div style={{
      background: 'var(--surface)', border: '1px solid var(--border)',
      borderRadius: 'var(--radius-lg)', padding: '16px 20px', flex: 1, minWidth: 130,
    }}>
      <div style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 800, color, letterSpacing: '-0.5px', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {count !== undefined && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>{count} transactions</div>}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
export default function AccountingTransactions() {
  const { ledgerEntries, addLedgerEntry, updateLedgerEntry, deleteLedgerEntry } = useApp();

  const [modal,       setModal]       = useState(null); // null | entry object (edit only)
  const [addingInline, setAddingInline] = useState(false);

  // ── Inline new row state ──────────────────────────────────────
  const today = format(new Date(), 'yyyy-MM-dd');
  const [inType,    setInType]    = useState('expense');
  const [inAccount, setInAccount] = useState('rcbc');
  const [inDate,    setInDate]    = useState(today);
  const [inPayee,   setInPayee]   = useState('');
  const [inCat,     setInCat]     = useState('');
  const [inDesc,    setInDesc]    = useState('');
  const [inAmount,  setInAmount]  = useState('');
  const [inStatus,  setInStatus]  = useState('uncleared');

  function openInline() {
    setInType('expense'); setInAccount(fAcct || 'rcbc');
    setInDate(today); setInPayee(''); setInCat('');
    setInDesc(''); setInAmount(''); setInStatus('uncleared');
    setAddingInline(true);
  }

  function saveInline() {
    if (!inDate || !inAmount || isNaN(parseFloat(inAmount))) return;
    addLedgerEntry({ type: inType, account: fAcct || inAccount, date: inDate, payee: inPayee.trim(), category: inCat, description: inDesc.trim(), amount: parseFloat(inAmount), status: 'uncleared' });
    setAddingInline(false);
  }
  const [search,  setSearch]  = useState('');
  const [fType,   setFType]   = useState('');   // '' | 'income' | 'expense' | 'transfer'
  const [fAcct,   setFAcct]   = useState('');   // '' | 'cash' | 'rcbc'
  const [fCat,    setFCat]    = useState('');
  const [fStatus,   setFStatus]   = useState('');
  const [dRangeKey, setDRangeKey] = useState('');
  const [dStart,    setDStart]    = useState('');
  const [dEnd,      setDEnd]      = useState('');
  const [delConfirm, setDel]  = useState(null);

  const sorted = useMemo(() =>
    [...(ledgerEntries || [])].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt?.localeCompare(a.createdAt || '') || 0),
    [ledgerEntries]
  );

  const filtered = useMemo(() => sorted.filter(e => {
    if (fType   && e.type    !== fType)    return false;
    if (fAcct   && e.account !== fAcct)    return false;
    if (fCat    && e.category !== fCat)    return false;
    if (fStatus && e.status  !== fStatus)  return false;
    if (dStart  && e.date < dStart)        return false;
    if (dEnd    && e.date > dEnd)          return false;
    if (search) {
      const q = search.toLowerCase();
      if (!((e.payee || '').toLowerCase().includes(q) ||
            (e.description || '').toLowerCase().includes(q) ||
            (e.category || '').toLowerCase().includes(q))) return false;
    }
    return true;
  }), [sorted, fType, fAcct, fCat, fStatus, dStart, dEnd, search]);

  const totals = useMemo(() => {
    const income   = filtered.filter(e => e.type === 'income').reduce((s, e)  => s + e.amount, 0);
    const expense  = filtered.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
    return { income, expense, net: income - expense };
  }, [filtered]);

  const accountTotals = useMemo(() => {
    return ACCOUNTS.map(a => {
      const entries = (ledgerEntries || []).filter(e => e.account === a.value && e.type !== 'transfer');
      const inAmt  = entries.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0);
      const outAmt = entries.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
      // Most recently updated entry
      const lastEntry = [...entries].sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))[0];
      const lastDate  = lastEntry?.date || null;
      const lastBy    = lastEntry?.updatedBy || lastEntry?.createdBy || null;
      return { ...a, in: inAmt, out: outAmt, net: inAmt - outAmt, count: entries.length, lastDate, lastBy };
    });
  }, [ledgerEntries]);

  const allCats = useMemo(() => [...new Set((ledgerEntries || []).map(e => e.category))].sort(), [ledgerEntries]);
  const hasFilters = fType || fAcct || fCat || fStatus || dStart || dEnd || search;

  function clearFilters() { setFType(''); setFAcct(''); setFCat(''); setFStatus(''); setDRangeKey(''); setDStart(''); setDEnd(''); setSearch(''); }

  function handleDateChange(key, customS, customE) {
    setDRangeKey(key);
    if (key === 'custom') {
      setDStart(customS || '');
      setDEnd(customE || '');
    } else if (key === '' || key === 'all_dates') {
      setDStart('');
      setDEnd('');
    } else {
      const range = getDateRange(key, null, null);
      setDStart(range.start ? format(range.start, 'yyyy-MM-dd') : '');
      setDEnd(range.end   ? format(range.end,   'yyyy-MM-dd') : '');
    }
  }

  function handleSave(entry) {
    if (entry.id) updateLedgerEntry(entry.id, entry);
    else addLedgerEntry(entry);
  }

  function handleDelete(id) { deleteLedgerEntry(id); setDel(null); }

  return (
    <div>
      {/* Page header */}
      <div className="page-header">
        <div>
          <div className="page-title">Transactions</div>
          <div className="page-subtitle">All income, expenses, and transfers</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <button onClick={fAcct ? openInline : undefined} style={{
            display: 'flex', alignItems: 'center', gap: 8,
            background: fAcct ? 'var(--accent)' : 'var(--surface-2)',
            color: fAcct ? '#fff' : 'var(--text-3)',
            border: 'none', borderRadius: 10, padding: '10px 18px',
            fontSize: 13, fontWeight: 700,
            cursor: fAcct ? 'pointer' : 'not-allowed',
            opacity: fAcct ? 1 : 0.6,
          }}>
            <Plus size={16} /> New Transaction
          </button>
          {!fAcct && <div style={{ fontSize: 11, color: 'var(--text-3)' }}>Select an account first</div>}
        </div>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* Account balance cards — click to filter */}
        <div className="account-cards-row" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {accountTotals.map(a => {
            const isActive = fAcct === a.value;
            return (
              <div key={a.value}
                onClick={() => setFAcct(isActive ? '' : a.value)}
                style={{
                  background: isActive ? 'var(--surface-2)' : 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)', padding: '16px 20px',
                  flex: 1, minWidth: 150, position: 'relative', overflow: 'visible',
                  cursor: 'pointer', transition: 'background 0.15s', outline: 'none',
                }}
                className="account-card"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: isActive ? 'var(--text-1)' : 'var(--text-3)', display: 'inline-block', flexShrink: 0 }} />
                  <span style={{ fontSize: 12, fontWeight: 700, color: isActive ? 'var(--text-1)' : 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{a.label}</span>
                  {isActive && <span style={{ fontSize: 10, color: 'var(--text-2)', background: 'var(--surface-3)', padding: '1px 6px', borderRadius: 4, fontWeight: 600, marginLeft: 'auto' }}>Viewing</span>}
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: a.net >= 0 ? 'var(--text-1)' : '#f87171', letterSpacing: '-0.5px', fontVariantNumeric: 'tabular-nums', marginBottom: 10 }}>
                  {peso(a.net)}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 11, flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--text-3)' }}>
                    {a.lastDate ? format(parseISO(a.lastDate), 'MMM d, yyyy') : '—'}
                  </span>
                  <span style={{ color: 'var(--border)', fontSize: 10 }}>|</span>
                  <span style={{ color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 140 }}>
                    {a.lastBy || '—'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Filter toolbar */}
        <div className="filter-bar" style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', padding: '12px 16px',
          display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center',
        }}>
          {/* Search */}
          <div style={{ position: 'relative', flex: '1 1 180px', minWidth: 140 }}>
            <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search payee, memo, category..."
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 8, padding: '7px 10px 7px 30px', color: 'var(--text-1)', fontSize: 12,
                outline: 'none', boxSizing: 'border-box',
              }} />
          </div>

          {/* Date range */}
          <DateRangePicker
            value={dRangeKey}
            customStart={dStart}
            customEnd={dEnd}
            onChange={handleDateChange}
          />

          {/* Status */}
          <Dropdown
            value={fStatus}
            onChange={setFStatus}
            placeholder="All Status"
            options={[
              { v: '', l: 'All Status' },
              { v: 'cleared', l: 'Cleared' },
              { v: 'uncleared', l: 'Uncleared' },
            ]}
          />

          {hasFilters && (
            <button onClick={clearFilters} style={{
              display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: 'none',
              color: 'var(--text-3)', fontSize: 11, cursor: 'pointer', padding: '6px 8px',
            }}><X size={11} /> Clear</button>
          )}
        </div>

        {/* Transaction table */}
        <div style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', overflow: 'visible',
        }}>
          {filtered.length === 0 && !addingInline ? (
            <div style={{ textAlign: 'center', padding: '72px 24px' }}>
              <div style={{ fontSize: 40, marginBottom: 14 }}>📒</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)', marginBottom: 6 }}>
                {hasFilters ? 'No transactions match' : 'No transactions yet'}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
                {hasFilters ? 'Try adjusting your filters.' : 'Click "New Transaction" to get started.'}
              </div>
            </div>
          ) : filtered.length === 0 && addingInline ? (
            <>
              <div className="tx-header" style={{ display: 'grid', gridTemplateColumns: '120px 90px 1fr 160px 120px 64px', padding: '10px 16px', borderBottom: '1px solid var(--border)', gap: 8 }}>
                {['Date','Type','Payee / Memo','Category','Amount',''].map(h => (
                  <div key={h} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</div>
                ))}
              </div>
              {/* inline row rendered below in the else branch — re-render here */}
              <div className="inline-row" style={{ display: 'grid', gridTemplateColumns: '120px 90px 1fr 160px 120px 64px', padding: '8px 16px', gap: 8, alignItems: 'center', background: 'rgba(232,124,58,0.04)', borderLeft: '2px solid var(--accent)' }}>
                <InlineDatePicker value={inDate} onChange={setInDate} />
                <ModalSelect compact value={inType} onChange={v => { setInType(v); setInCat(''); }} options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' }]} />
                <input type="text" value={inPayee} onChange={e => setInPayee(e.target.value)} placeholder="Payee / memo" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: '100%', boxSizing: 'border-box' }} />
                <ModalSelect compact value={inCat} onChange={setInCat} placeholder="Category" options={categoriesFor(inType).map(c => ({ value: c, label: c }))} />
                <input type="number" value={inAmount} onChange={e => setInAmount(e.target.value)} placeholder="0.00" min="0.01" step="0.01" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', textAlign: 'right', width: '100%', boxSizing: 'border-box' }} />
                <div style={{ display: 'flex', gap: 4 }}>
                  <button onClick={saveInline} style={{ background: 'var(--accent)', border: 'none', borderRadius: 6, padding: '5px 8px', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Save</button>
                  <button onClick={() => setAddingInline(false)} style={{ background: 'var(--surface-3)', border: 'none', borderRadius: 6, padding: '5px 6px', color: 'var(--text-2)', fontSize: 11, cursor: 'pointer' }}><X size={11} /></button>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Table header */}
              <div className="tx-header" style={{
                display: 'grid', gridTemplateColumns: '120px 90px 1fr 160px 120px 64px',
                padding: '10px 16px', borderBottom: '1px solid var(--border)', gap: 8,
              }}>
                {['Date','Type','Payee / Memo','Category','Amount',''].map(h => (
                  <div key={h} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</div>
                ))}
              </div>

              {/* Inline new row */}
              {addingInline && (
                <div style={{
                  display: 'grid', gridTemplateColumns: '120px 90px 1fr 160px 120px 64px',
                  padding: '8px 16px', borderBottom: '1px solid var(--border)',
                  gap: 8, alignItems: 'center',
                  background: 'rgba(232,124,58,0.04)', borderLeft: '2px solid var(--accent)',
                }} className="inline-row">
                  <InlineDatePicker value={inDate} onChange={setInDate} />
                  <ModalSelect compact value={inType} onChange={v => { setInType(v); setInCat(''); }} options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' }]} />
                  <input type="text" value={inPayee} onChange={e => setInPayee(e.target.value)} placeholder="Payee / memo" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: '100%', boxSizing: 'border-box' }} />
                  <ModalSelect compact value={inCat} onChange={setInCat} placeholder="Category" options={categoriesFor(inType).map(c => ({ value: c, label: c }))} />
                  <input type="text" inputMode="decimal" value={inAmount} onChange={e => setInAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0.00" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', textAlign: 'right', width: '100%', boxSizing: 'border-box' }} />
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button onClick={saveInline} style={{ background: 'var(--accent)', border: 'none', borderRadius: 6, padding: '5px 8px', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Save</button>
                    <button onClick={() => setAddingInline(false)} style={{ background: 'var(--surface-3)', border: 'none', borderRadius: 6, padding: '5px 6px', color: 'var(--text-2)', fontSize: 11, cursor: 'pointer' }}><X size={11} /></button>
                  </div>
                </div>
              )}

              {/* Rows */}
              {filtered.map(entry => {
                const tc = typeConfig(entry.type);
                return (
                  <div key={entry.id} className="tx-row" style={{
                    display: 'grid', gridTemplateColumns: '120px 90px 1fr 160px 120px 64px',
                    padding: '12px 16px', borderBottom: '1px solid var(--border)',
                    gap: 8, alignItems: 'center', transition: 'background 0.1s',
                  }}>
                    <div style={{ fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                      {format(parseISO(entry.date), 'MMM d, yyyy')}
                    </div>
                    <div><TypeBadge type={entry.type} /></div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {entry.payee || <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>No payee</span>}
                      </div>
                      {entry.description && (
                        <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                          {entry.description}
                        </div>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.category}
                    </div>
                    <div style={{
                      fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                      color: entry.type === 'income' ? '#34d399' : entry.type === 'expense' ? '#f87171' : '#a78bfa',
                      textAlign: 'right',
                    }}>
                      {entry.type === 'income' ? '+' : entry.type === 'expense' ? '−' : ''}{peso(entry.amount)}
                    </div>
                    <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                      {delConfirm === entry.id ? (
                        <>
                          <button onClick={() => handleDelete(entry.id)} style={{ background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.3)', color: '#f87171', borderRadius: 6, padding: '4px 8px', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>Del</button>
                          <button onClick={() => setDel(null)} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text-2)', borderRadius: 6, padding: '4px 8px', fontSize: 10, cursor: 'pointer' }}>No</button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => setModal(entry)} className="row-action" style={{ background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer', padding: 5, borderRadius: 6, display: 'flex' }} title="Edit">
                            <Pencil size={12} />
                          </button>
                          <button onClick={() => setDel(entry.id)} className="row-action" style={{ background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer', padding: 5, borderRadius: 6, display: 'flex' }} title="Delete">
                            <Trash2 size={12} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Footer totals */}
              <div style={{
                display: 'grid', gridTemplateColumns: '120px 90px 1fr 160px 120px 64px',
                padding: '12px 16px', gap: 8, alignItems: 'center',
                background: 'var(--surface-2)', borderTop: '1px solid var(--border)',
              }}>
                <div style={{ gridColumn: '1 / 5', fontSize: 11, color: 'var(--text-3)', fontWeight: 500 }}>
                  {filtered.length} transaction{filtered.length !== 1 ? 's' : ''}
                  {hasFilters && ` (filtered from ${sorted.length})`}
                </div>
                <div style={{
                  fontSize: 13, fontWeight: 800, fontVariantNumeric: 'tabular-nums', textAlign: 'right',
                  color: totals.net >= 0 ? '#34d399' : '#f87171',
                }}>
                  {totals.net >= 0 ? '+' : ''}{peso(totals.net)}
                </div>
                <div /><div />
              </div>
            </>
          )}
        </div>
      </div>

      <style>{`
        input[type=number]::-webkit-outer-spin-button,
        input[type=number]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        input[type=number] { -moz-appearance: textfield; }
        .account-card:hover { filter: brightness(1.08); }
        .tx-row:hover { background: var(--surface-2) !important; }
        .row-action:hover { color: var(--text-1) !important; background: var(--surface-3) !important; }

        /* ── Mobile ── */
        @media (max-width: 768px) {
          /* Bank cards: 1 per row on small screens */
          .account-cards-row { flex-direction: column !important; }

          /* Hide table header */
          .tx-header { display: none !important; }

          /* Existing rows: card layout */
          .tx-row {
            display: flex !important; flex-direction: column !important;
            gap: 8px !important; padding: 14px 16px !important;
          }

          /* Inline new-row: stacked form */
          .inline-row {
            display: flex !important; flex-direction: column !important;
            gap: 10px !important; padding: 14px 16px !important;
          }

          /* Footer: simplify */
          .tx-footer { grid-template-columns: 1fr 1fr !important; }
          .tx-footer-count { grid-column: 1 / 2 !important; }
        }

        @media (max-width: 480px) {
          /* Filter bar: stack search full width */
          .filter-bar { flex-direction: column !important; align-items: stretch !important; }
        }
      `}</style>

      {modal && (
        <EntryModal
          entry={modal === 'new' ? null : modal}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
