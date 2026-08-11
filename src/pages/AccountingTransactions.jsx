import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { Plus, Trash2, Pencil, X, ChevronDown, Search, Check, ArrowUpRight, ArrowDownLeft, ArrowLeftRight, Upload, FileSpreadsheet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { format, parseISO, isValid } from 'date-fns';
import { getDateRange } from '../lib/utils';
import DateRangePicker, { MiniCalendar } from '../components/DateRangePicker';
import { categoriesForTxType } from '../lib/accounts';
import { parseBankCSV } from '../lib/bankImport';
import { parseExcelWorkbook } from '../lib/excelImport';
import { computeAccountBalance, latestReconcile, isReconciled } from '../lib/accounting';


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

// Page numbers with ellipsis: 1 … 4 5 [6] 7 8 … 20
function getPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('…');
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 1) pages.push('…');
  pages.push(total);
  return pages;
}


// ─── Custom checkbox ──────────────────────────────────────────────
function Checkbox({ checked, indeterminate, onChange }) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onChange(); }} style={{
      width: 16, height: 16, borderRadius: 5, flexShrink: 0, cursor: 'pointer', padding: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: (checked || indeterminate) ? 'var(--accent)' : 'var(--surface-2)',
      border: `1px solid ${(checked || indeterminate) ? 'var(--accent)' : 'var(--border-hover)'}`,
      transition: 'all 0.12s',
    }}>
      {checked && <Check size={11} color="#fff" strokeWidth={3} />}
      {indeterminate && !checked && <div style={{ width: 8, height: 2, background: '#fff', borderRadius: 1 }} />}
    </button>
  );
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
function ModalSelect({ value, onChange, options, placeholder, compact = false, triggerRef, onTabNext }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const [hi, setHi] = useState(0);
  const internalRef = useRef(null);
  const btnRef = triggerRef || internalRef;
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

  function openMenu() {
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: r.left, width: r.width });
    }
    const idx = options.findIndex(o => o.value === value);
    setHi(idx >= 0 ? idx : 0);
    setOpen(true);
  }

  function choose(opt) {
    onChange(opt.value);
    setOpen(false);
    btnRef.current?.focus(); // keep focus on the field so Tab continues
  }

  function handleKey(e) {
    if (!open) {
      // Closed: open on Enter/Space/Down; advance on Tab
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); openMenu(); }
      else if (e.key === 'Tab' && !e.shiftKey && onTabNext) { e.preventDefault(); onTabNext(); }
      return;
    }
    // Open: navigate
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(options[hi]); }
    else if (e.key === 'Tab') { e.preventDefault(); if (options[hi]) choose(options[hi]); if (!e.shiftKey && onTabNext) onTabNext(); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
  }

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <button ref={btnRef} type="button" onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKey}
        style={{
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
          borderRadius: 9, border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.8)',
          padding: 3, maxHeight: 200, overflowY: 'auto',
        }}>
          {options.map((o, i) => (
            <button key={o.value} type="button" onMouseDown={e => { e.preventDefault(); choose(o); }} style={{
              display: 'block', width: '100%', textAlign: 'left',
              padding: '6px 10px', border: 'none', borderRadius: 6,
              background: i === hi ? 'rgba(232,124,58,0.15)' : (value === o.value ? 'rgba(255,255,255,0.08)' : 'transparent'),
              color: i === hi ? 'var(--accent)' : (value === o.value ? 'var(--text-1)' : 'var(--text-2)'),
              fontSize: 12, fontWeight: value === o.value ? 600 : 400, cursor: 'pointer',
            }}
            onMouseEnter={() => setHi(i)}
            >{o.label}</button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

// ─── Add / Edit Modal ─────────────────────────────────────────────
function EntryModal({ entry, onClose, onSave, accounts }) {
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

  const cats = categoriesForTxType(accounts, type);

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
function InlineDatePicker({ value, onChange, onTabNext, autoFocus }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);

  useEffect(() => { if (autoFocus) btnRef.current?.focus(); }, [autoFocus]);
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
      <button ref={btnRef} type="button" onClick={handleOpen}
        onKeyDown={e => {
          if (e.key === 'Tab' && !e.shiftKey && onTabNext) { e.preventDefault(); setOpen(false); onTabNext(); }
          else if (!open && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) { e.preventDefault(); handleOpen(); }
          else if (e.key === 'Escape') setOpen(false);
        }}
        style={{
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
            onDateClick={d => { onChange(format(d, 'yyyy-MM-dd')); setOpen(false); btnRef.current?.focus(); }}
            defaultMonth={date || new Date()}
          />
        </div>,
        document.body
      )}
    </div>
  );
}

// ─── Typeahead Category ───────────────────────────────────────────
function TypeaheadCategory({ value, onChange, options, onTab, onEnter, inputRef: externalRef }) {
  const [query, setQuery]     = useState(value || '');
  const [open, setOpen]       = useState(false);
  const [pos, setPos]         = useState({ top: 0, left: 0, width: 0 });
  const [highlighted, setHi]  = useState(0);
  const internalRef           = useRef(null);
  const inputRef              = externalRef || internalRef;
  const portalClass           = 'typeahead-portal';

  const matches = useMemo(() => {
    if (!query) return options;
    return options.filter(o => o.toLowerCase().includes(query.toLowerCase()));
  }, [query, options]);

  useEffect(() => { setQuery(value || ''); }, [value]);
  useEffect(() => { setHi(0); }, [matches]);

  useEffect(() => {
    if (!open) return;
    const handler = e => {
      if (inputRef.current && !inputRef.current.contains(e.target) &&
          !e.target.closest('.' + portalClass)) { setOpen(false); }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  function openDropdown() {
    if (inputRef.current) {
      const r = inputRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 2, left: r.left, width: r.width });
    }
    setOpen(true);
  }

  function select(opt) {
    onChange(opt);
    setQuery(opt);
    setOpen(false);
  }

  function handleKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && matches[highlighted]) { select(matches[highlighted]); } if (onEnter) onEnter(); }
    else if (e.key === 'Tab' && !e.shiftKey) { if (open && matches[highlighted]) { select(matches[highlighted]); } if (onTab) { e.preventDefault(); setOpen(false); onTab(); } }
    else if (e.key === 'Escape') { setOpen(false); }
  }

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <input
        ref={inputRef}
        type="text"
        className="typeahead-portal-input"
        value={query}
        placeholder="Category"
        onChange={e => { setQuery(e.target.value); openDropdown(); }}
        onFocus={openDropdown}
        onKeyDown={handleKey}
        style={{
          width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
          borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 11,
          outline: 'none', boxSizing: 'border-box',
        }}
      />
      {open && matches.length > 0 && createPortal(
        <div className={portalClass} style={{
          position: 'fixed', top: pos.top, left: pos.left, width: Math.max(pos.width, 200),
          zIndex: 9999,
          background: 'rgba(22,22,28,0.97)',
          backdropFilter: 'blur(24px) saturate(200%)',
          WebkitBackdropFilter: 'blur(24px) saturate(200%)',
          borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.8)',
          padding: 5, maxHeight: 200, overflowY: 'auto',
        }}>
          {matches.map((opt, i) => (
            <button key={opt} type="button" onMouseDown={e => { e.preventDefault(); select(opt); }}
              style={{
                display: 'block', width: '100%', textAlign: 'left',
                padding: '8px 12px', border: 'none', borderRadius: 8,
                background: i === highlighted ? 'rgba(232,124,58,0.15)' : 'transparent',
                color: i === highlighted ? 'var(--accent)' : 'var(--text-2)',
                fontSize: 12, cursor: 'pointer',
              }}
              onMouseEnter={() => setHi(i)}
            >
              {/* Bold matching part */}
              {query ? opt.split(new RegExp(`(${query})`, 'i')).map((part, j) =>
                part.toLowerCase() === query.toLowerCase()
                  ? <strong key={j} style={{ color: 'var(--text-1)' }}>{part}</strong>
                  : part
              ) : opt}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

// ─── Accounting Amount Input ──────────────────────────────────────
const AmountInput = React.forwardRef(function AmountInput({ value, onChange, onEnter, style = {} }, ref) {
  function handleChange(e) {
    // numbers + one decimal point only
    let v = e.target.value.replace(/[^0-9.]/g, '');
    const parts = v.split('.');
    if (parts.length > 2) v = parts[0] + '.' + parts.slice(1).join('');
    onChange(v);
  }

  function handleKey(e) {
    if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); }
  }

  return (
    <input
      ref={ref}
      type="text"
      inputMode="decimal"
      value={value || ''}
      onChange={handleChange}
      onKeyDown={handleKey}
      placeholder="0.00"
      style={{
        background: 'var(--surface-2)', border: '1px solid var(--border)',
        borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)',
        fontSize: 12, outline: 'none', textAlign: 'right',
        width: '100%', boxSizing: 'border-box', ...style,
      }}
    />
  );
});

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
  const navigate = useNavigate();
  const { ledgerEntries, addLedgerEntry, updateLedgerEntry, deleteLedgerEntry, importLedgerEntries, deleteLedgerEntries, bulkUpdateLedgerEntries, clearAccountingData, accountSettings, reconciliations, chartOfAccounts } = useApp();
  const fileInputRef = useRef(null);
  const excelInputRef = useRef(null);
  const [excelPreview, setExcelPreview] = useState(null); // { entries, stats } parsed, not yet imported

  function handleImportExcelFile(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-importing same file
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const result = parseExcelWorkbook(ev.target.result);
        if (!result.entries.length) { alert('No transactions found in this file.'); return; }
        setExcelPreview(result);
      } catch (err) {
        alert('Could not read this Excel file: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function handleImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-importing same file
    if (!file) return;
    if (!fAcct) { alert('Select an account first (RCBC, Cash, or GCash), then import.'); return; }
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const entries = parseBankCSV(String(ev.target.result));
        if (!entries.length) { alert('No transactions found in this file.'); return; }
        const accLabel = ACCOUNTS.find(a => a.value === fAcct)?.label || fAcct;
        if (!window.confirm(`Import ${entries.length} transactions into ${accLabel}? Categories will be left blank for you to fill in.`)) return;
        const n = importLedgerEntries(entries.map(x => ({ ...x, account: fAcct })));
        alert(`Imported ${n} transactions into ${accLabel}.`);
      } catch (err) {
        alert('Could not read this CSV: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  const [modal,       setModal]       = useState(null); // null | entry object (edit only)
  const [addingInline, setAddingInline] = useState(false);

  // ── Inline new row state ──────────────────────────────────────
  const today = format(new Date(), 'yyyy-MM-dd');
  // Refs for tab navigation between inline fields
  const typeBtnRef = useRef(null);
  const payeeRef   = useRef(null);
  const catInputRef = useRef(null);
  const amountRef  = useRef(null);
  const saveRef    = useRef(null);

  const [inType,    setInType]    = useState('expense');
  const [inAccount, setInAccount] = useState('rcbc');
  const [inToAccount, setInToAccount] = useState('');
  const [inDate,    setInDate]    = useState(today);
  const [inPayee,   setInPayee]   = useState('');
  const [inCat,     setInCat]     = useState('');
  const [inDesc,    setInDesc]    = useState('');
  const [inAmount,  setInAmount]  = useState('');
  const [inStatus,  setInStatus]  = useState('uncleared');

  function openInline() {
    setInType('expense'); setInAccount(fAcct || 'rcbc'); setInToAccount('');
    setInDate(today); setInPayee(''); setInCat('');
    setInDesc(''); setInAmount(''); setInStatus('uncleared');
    setAddingInline(true);
  }

  function saveInline() {
    if (!inDate || !inAmount || isNaN(parseFloat(inAmount))) return;
    if (inType === 'transfer' && !inToAccount) return; // require destination
    addLedgerEntry({
      type: inType, account: fAcct || inAccount, date: inDate,
      payee: inPayee.trim(),
      category: inType === 'transfer' ? 'Internal Transfer' : inCat,
      description: inDesc.trim(), amount: parseFloat(inAmount), status: 'uncleared',
      ...(inType === 'transfer' ? { toAccount: inToAccount } : {}),
    });
    setAddingInline(false);
  }
  const [search,  setSearch]  = useState('');
  const [fType,   setFType]   = useState('');   // '' | 'income' | 'expense' | 'transfer'
  const [fAcct,   setFAcct]   = useState('');   // '' | 'cash' | 'rcbc'
  const [fCat,    setFCat]    = useState('');
  const [fStatus,   setFStatus]   = useState('');
  const [viewTab,   setViewTab]   = useState('uncategorized'); // 'uncategorized' | 'categorized' | 'excluded'
  const [dRangeKey, setDRangeKey] = useState('');
  const [dStart,    setDStart]    = useState('');
  const [dEnd,      setDEnd]      = useState('');
  const [delConfirm, setDel]  = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkCat, setBulkCat]   = useState('');
  const [sortKey, setSortKey]   = useState('date');
  const [sortDir, setSortDir]   = useState('desc');
  const [page, setPage]         = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [expandedId, setExpandedId] = useState(null);
  const [collapsingId, setCollapsingId] = useState(null);

  function toggleExpand(id) {
    if (expandedId === id) {
      setCollapsingId(id);
      setExpandedId(null);
      setTimeout(() => setCollapsingId(c => (c === id ? null : c)), 180);
    } else {
      setCollapsingId(null);
      setExpandedId(id);
    }
  }

  const sorted = useMemo(() =>
    [...(ledgerEntries || [])].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt?.localeCompare(a.createdAt || '') || 0),
    [ledgerEntries]
  );

  const filtered = useMemo(() => sorted.filter(e => {
    // View tab
    if (viewTab === 'excluded')     { if (!e.excluded) return false; }
    else if (viewTab === 'categorized') { if (e.excluded || !e.category) return false; }
    else /* uncategorized */        { if (e.excluded || e.category) return false; }
    if (fType   && e.type    !== fType)    return false;
    if (fAcct   && e.account !== fAcct)    return false;
    if (fCat    && e.category !== fCat)    return false;
    if (dStart  && e.date < dStart)        return false;
    if (dEnd    && e.date > dEnd)          return false;
    if (search) {
      const q = search.toLowerCase();
      if (!((e.payee || '').toLowerCase().includes(q) ||
            (e.description || '').toLowerCase().includes(q) ||
            (e.category || '').toLowerCase().includes(q))) return false;
    }
    return true;
  }), [sorted, fType, fAcct, fCat, fStatus, viewTab, dStart, dEnd, search]);

  // ── Sort ──────────────────────────────────────────────────────
  const sortedFiltered = useMemo(() => {
    const arr = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      let av, bv;
      switch (sortKey) {
        case 'amount': av = a.amount || 0; bv = b.amount || 0; break;
        case 'type':   av = a.type || '';  bv = b.type || ''; break;
        case 'payee':  av = (a.payee || '').toLowerCase(); bv = (b.payee || '').toLowerCase(); break;
        case 'category': av = (a.category || '').toLowerCase(); bv = (b.category || '').toLowerCase(); break;
        case 'date':
        default: av = a.date || ''; bv = b.date || ''; break;
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      // tiebreaker by createdAt
      return ((b.createdAt || '').localeCompare(a.createdAt || '')) * dir;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  // ── Pagination ────────────────────────────────────────────────
  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(
    () => sortedFiltered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedFiltered, safePage, pageSize]
  );

  // Reset to page 1 when filters/sort/pageSize change
  useEffect(() => { setPage(1); }, [fType, fAcct, fCat, fStatus, viewTab, dStart, dEnd, search, sortKey, sortDir, pageSize]);

  function toggleSort(key) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir(key === 'date' || key === 'amount' ? 'desc' : 'asc'); }
  }

  const totals = useMemo(() => {
    const income   = filtered.filter(e => e.type === 'income').reduce((s, e)  => s + e.amount, 0);
    const expense  = filtered.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
    return { income, expense, net: income - expense };
  }, [filtered]);

  const accountTotals = useMemo(() => {
    return ACCOUNTS.map(a => {
      const entries = (ledgerEntries || []).filter(e => e.account === a.value && e.type !== 'transfer' && !e.excluded);
      const inAmt  = entries.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0);
      const outAmt = entries.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
      // Most recently updated entry
      const lastEntry = [...entries].sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))[0];
      const lastDate  = lastEntry?.date || null;
      const lastBy    = lastEntry?.updatedBy || lastEntry?.createdBy || null;
      const settings = (accountSettings || []).find(s => s.account === a.value);
      const starting = settings?.startingBalance || 0;
      const rec = latestReconcile(reconciliations, a.value);
      const recOk = isReconciled(rec);
      const net = computeAccountBalance(ledgerEntries, a.value, '', starting);
      return { ...a, in: inAmt, out: outAmt, net, count: entries.length, lastDate, lastBy, rec, recOk };
    });
  }, [ledgerEntries, accountSettings, reconciliations]);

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

  // ── Multi-select ──────────────────────────────────────────────
  function toggleRow(id) {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  function toggleAll(rows) {
    setSelected(prev => {
      const allSelected = rows.length > 0 && rows.every(r => prev.has(r.id));
      if (allSelected) return new Set();
      return new Set(rows.map(r => r.id));
    });
  }
  function clearSelection() { setSelected(new Set()); setBulkCat(''); }
  function bulkDelete() {
    const ids = [...selected];
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} selected transaction${ids.length > 1 ? 's' : ''}? This cannot be undone.`)) return;
    deleteLedgerEntries(ids);
    clearSelection();
  }
  function bulkSetCategory(cat) {
    const ids = [...selected];
    if (!ids.length || !cat) return;
    bulkUpdateLedgerEntries(ids, { category: cat });
    clearSelection();
  }
  function bulkSetStatus(status) {
    const ids = [...selected];
    if (!ids.length) return;
    bulkUpdateLedgerEntries(ids, { status });
    clearSelection();
  }
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  async function handleClearAll() {
    if (!window.confirm('Clear ALL accounting transactions and expenses? This cannot be undone. Your categories (Chart of Accounts) and sales data will be kept.')) return;
    await clearAccountingData();
    setConfirmClearAll(false);
    setFAcct('');
    clearSelection();
  }

  return (
    <div>
      {/* Page header */}
      <div className="page-header">
        <div>
          <div className="page-title">Transactions</div>
          <div className="page-subtitle">All income, expenses, and transfers</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="hdr-action" title="Clear all accounting data" onClick={handleClearAll} style={{
              display: 'flex', alignItems: 'center', gap: 7,
              background: 'rgba(248,113,113,0.08)', color: 'var(--red)',
              border: '1px solid rgba(248,113,113,0.25)', borderRadius: 10, padding: '10px 16px',
              fontSize: 13, fontWeight: 600, cursor: 'pointer',
            }}>
              <Trash2 size={15} /> <span className="hdr-action-label">Clear All</span>
            </button>
            <input ref={fileInputRef} type="file" accept=".csv" onChange={handleImportFile} style={{ display: 'none' }} />
            <input ref={excelInputRef} type="file" accept=".xlsx,.xls" onChange={handleImportExcelFile} style={{ display: 'none' }} />
            <button className="hdr-action" title="Import historical Excel" onClick={() => excelInputRef.current?.click()} style={{
              display: 'flex', alignItems: 'center', gap: 7,
              background: 'var(--surface-2)', color: 'var(--text-1)',
              border: '1px solid var(--border)', borderRadius: 10, padding: '10px 16px',
              fontSize: 13, fontWeight: 600, cursor: 'pointer',
            }}>
              <FileSpreadsheet size={15} /> <span className="hdr-action-label">Import Excel</span>
            </button>
            <button className="hdr-action" title="Import CSV" onClick={() => (fAcct ? fileInputRef.current?.click() : null)} style={{
              display: 'flex', alignItems: 'center', gap: 7,
              background: 'var(--surface-2)', color: fAcct ? 'var(--text-1)' : 'var(--text-3)',
              border: '1px solid var(--border)', borderRadius: 10, padding: '10px 16px',
              fontSize: 13, fontWeight: 600,
              cursor: fAcct ? 'pointer' : 'not-allowed', opacity: fAcct ? 1 : 0.6,
            }}>
              <Upload size={15} /> <span className="hdr-action-label">Import CSV</span>
            </button>
            <button className="hdr-action" title="New Transaction" onClick={fAcct ? openInline : undefined} style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: fAcct ? 'var(--accent)' : 'var(--surface-2)',
              color: fAcct ? '#fff' : 'var(--text-3)',
              border: 'none', borderRadius: 10, padding: '10px 18px',
              fontSize: 13, fontWeight: 700,
              cursor: fAcct ? 'pointer' : 'not-allowed',
              opacity: fAcct ? 1 : 0.6,
            }}>
              <Plus size={16} /> <span className="hdr-action-label">New Transaction</span>
            </button>
          </div>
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
                <button onClick={(e) => { e.stopPropagation(); navigate('/accounting/reconcile?account=' + a.value); }} style={{ marginTop: 8, fontSize: 10, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  {a.rec ? (
                    <>
                      <span style={{
                        color: a.recOk ? '#34d399' : '#f87171',
                        background: a.recOk ? 'rgba(52,211,153,0.1)' : 'rgba(248,113,113,0.1)',
                        padding: '2px 8px', borderRadius: 99,
                      }}>
                        {a.recOk ? '✓ Reconciled' : `△ Diff ${peso(a.rec.variance)}`}
                      </span>
                      <span style={{ color: 'var(--text-3)', fontWeight: 400 }}>{format(parseISO(a.rec.asOfDate), 'MMM d')}</span>
                    </>
                  ) : (
                    <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>Not reconciled yet →</span>
                  )}
                </button>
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

          {hasFilters && (
            <button onClick={clearFilters} style={{
              display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: 'none',
              color: 'var(--text-3)', fontSize: 11, cursor: 'pointer', padding: '6px 8px',
            }}><X size={11} /> Clear</button>
          )}
        </div>

        {/* View tabs */}
        {fAcct && (
        <div key={'tabs-' + fAcct} className="anim-fade" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)' }}>
          {[
            { v: 'uncategorized', l: 'Uncategorized' },
            { v: 'categorized', l: 'Categorized' },
            { v: 'excluded', l: 'Excluded' },
          ].map(t => {
            const active = viewTab === t.v;
            const count = (ledgerEntries || []).filter(e => {
              if (fAcct && e.account !== fAcct) return false;
              if (t.v === 'excluded') return e.excluded;
              if (t.v === 'categorized') return !e.excluded && e.category;
              return !e.excluded && !e.category;
            }).length;
            return (
              <button key={t.v} onClick={() => setViewTab(t.v)} style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: '8px 14px', fontSize: 13, fontWeight: active ? 700 : 500,
                color: active ? 'var(--accent)' : 'var(--text-2)',
                borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                marginBottom: -1, display: 'flex', alignItems: 'center', gap: 6,
              }}>
                {t.l}
                <span style={{ fontSize: 11, fontWeight: 600, color: active ? 'var(--accent)' : 'var(--text-3)', background: active ? 'rgba(232,124,58,0.12)' : 'var(--surface-3)', borderRadius: 10, padding: '1px 7px' }}>{count}</span>
              </button>
            );
          })}
        </div>
        )}

        {/* Bulk action bar */}
        {selected.size > 0 && (
          <div className="anim-pop" style={{
            display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
            background: 'var(--surface)', border: '1px solid var(--accent)',
            borderRadius: 'var(--radius-lg)', padding: '10px 16px',
          }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent)' }}>
              {selected.size} selected
            </span>
            <div style={{ width: 1, height: 20, background: 'var(--border)' }} />

            {/* Bulk set category */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Set category:</span>
              <select value={bulkCat} onChange={e => { bulkSetCategory(e.target.value); }} style={{
                background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 7,
                padding: '6px 10px', color: 'var(--text-2)', fontSize: 12, outline: 'none', cursor: 'pointer', colorScheme: 'dark',
              }}>
                <option value="">Choose…</option>
                {[...chartOfAccounts].sort((a,b)=>a.name.localeCompare(b.name)).map(a => (
                  <option key={a.id} value={a.name}>{a.name}</option>
                ))}
              </select>
            </div>

            {/* Exclude / Include */}
            <button onClick={() => { bulkUpdateLedgerEntries([...selected], { excluded: viewTab !== 'excluded' }); clearSelection(); }} style={{
              background: viewTab === 'excluded' ? 'rgba(52,211,153,0.12)' : 'rgba(248,113,113,0.12)',
              border: `1px solid ${viewTab === 'excluded' ? 'rgba(52,211,153,0.3)' : 'rgba(248,113,113,0.3)'}`,
              borderRadius: 7, padding: '6px 12px', color: viewTab === 'excluded' ? '#34d399' : '#f87171', fontSize: 12, fontWeight: 700, cursor: 'pointer',
            }}>{viewTab === 'excluded' ? 'Include' : 'Exclude'}</button>

            {/* Delete */}
            <button onClick={bulkDelete} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 12px', color: 'var(--text-3)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <Trash2 size={13} /> Delete
            </button>

            <button onClick={clearSelection} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--text-3)', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
              <X size={13} /> Clear
            </button>
          </div>
        )}

        {/* Transaction table */}
        <div key={'tbl-' + (fAcct || 'none')} className="anim-fade" style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', overflow: 'visible',
        }}>
          {!fAcct ? (
            <div style={{ textAlign: 'center', padding: '72px 24px' }}>
              <div style={{ fontSize: 40, marginBottom: 14 }}>🏦</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)', marginBottom: 6 }}>
                Select an account
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
                Click a bank card above (RCBC, Cash, or GCash) to view its transactions.
              </div>
            </div>
          ) : filtered.length === 0 && !addingInline ? (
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
              <div className="tx-header" style={{ display: 'grid', gridTemplateColumns: '34px 110px 88px 1fr 150px 110px 60px', padding: '9px 16px', borderBottom: '1px solid var(--border)', gap: 8, alignItems: 'center' }}>
                <div />
                {['Date','Type','Payee / Memo','Category','Amount',''].map(h => (
                  <div key={h} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</div>
                ))}
              </div>
              {/* inline row rendered below in the else branch — re-render here */}
              <div className="inline-row" style={{ display: 'grid', gridTemplateColumns: '34px 110px 88px 1fr 150px 110px 60px', padding: '8px 16px', gap: 8, alignItems: 'center', background: 'rgba(232,124,58,0.04)', borderLeft: '2px solid var(--accent)' }}>
                <div />
                <InlineDatePicker value={inDate} onChange={setInDate} />
                <ModalSelect compact value={inType} onChange={v => { setInType(v); setInCat(''); }} options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' }]} />
                <input type="text" value={inPayee} onChange={e => setInPayee(e.target.value)} placeholder="Payee / memo" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: '100%', boxSizing: 'border-box' }} />
                {inType === 'transfer'
                  ? <ModalSelect compact value={inToAccount} onChange={setInToAccount} placeholder="Transfer to…" options={ACCOUNTS.filter(a => a.value !== (fAcct || inAccount)).map(a => ({ value: a.value, label: `→ ${a.label}` }))} />
                  : <ModalSelect compact value={inCat} onChange={setInCat} placeholder="Category" options={categoriesForTxType(chartOfAccounts, inType).map(c => ({ value: c, label: c }))} />}
                <AmountInput value={inAmount} onChange={setInAmount} onEnter={saveInline} />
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
                display: 'grid', gridTemplateColumns: '34px 110px 88px 1fr 150px 110px 60px',
                padding: '9px 16px', borderBottom: '1px solid var(--border)', gap: 8, alignItems: 'center',
              }}>
                <Checkbox
                  checked={paged.length > 0 && paged.every(r => selected.has(r.id))}
                  indeterminate={paged.some(r => selected.has(r.id)) && !paged.every(r => selected.has(r.id))}
                  onChange={() => toggleAll(paged)}
                />
                {[
                  { key: 'date', label: 'Date', align: 'left' },
                  { key: 'type', label: 'Type', align: 'left' },
                  { key: 'payee', label: 'Payee / Memo', align: 'left' },
                  { key: 'category', label: 'Category', align: 'left' },
                  { key: 'amount', label: 'Amount', align: 'right' },
                ].map(col => (
                  <button key={col.key} onClick={() => toggleSort(col.key)} style={{
                    display: 'flex', alignItems: 'center', gap: 3, background: 'none', border: 'none',
                    cursor: 'pointer', padding: 0, fontSize: 10, fontWeight: 700,
                    color: sortKey === col.key ? 'var(--accent)' : 'var(--text-3)',
                    textTransform: 'uppercase', letterSpacing: '0.06em',
                    justifyContent: col.align === 'right' ? 'flex-end' : 'flex-start',
                  }}>
                    {col.label}
                    {sortKey === col.key && <ChevronDown size={11} style={{ transform: sortDir === 'asc' ? 'rotate(180deg)' : 'none' }} />}
                  </button>
                ))}
                <div />
              </div>

              {/* Inline new row */}
              {addingInline && (
                <div style={{
                  display: 'grid', gridTemplateColumns: '34px 110px 88px 1fr 150px 110px 60px',
                  padding: '8px 16px', borderBottom: '1px solid var(--border)',
                  gap: 8, alignItems: 'center',
                  background: 'rgba(232,124,58,0.04)', borderLeft: '2px solid var(--accent)',
                }} className="inline-row anim-pop">
                  <div />
                  {/* Date */}
                  <InlineDatePicker autoFocus value={inDate} onChange={setInDate} onTabNext={() => typeBtnRef.current?.focus()} />
                  {/* Type */}
                  <ModalSelect compact triggerRef={typeBtnRef} value={inType}
                    onChange={v => { setInType(v); setInCat(''); }}
                    onTabNext={() => payeeRef.current?.focus()}
                    options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' }]} />
                  {/* Payee */}
                  <input
                    ref={payeeRef}
                    type="text" value={inPayee} onChange={e => setInPayee(e.target.value)}
                    placeholder="Payee / memo"
                    onKeyDown={e => { if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); (catInputRef.current || document.querySelector('.typeahead-portal-input'))?.focus(); } }}
                    style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: '100%', boxSizing: 'border-box' }}
                  />
                  {/* Category (or Transfer-To when type is transfer) */}
                  {inType === 'transfer'
                    ? <ModalSelect compact triggerRef={catInputRef} value={inToAccount} onChange={setInToAccount} onTabNext={() => amountRef.current?.focus()} placeholder="Transfer to…" options={ACCOUNTS.filter(a => a.value !== (fAcct || inAccount)).map(a => ({ value: a.value, label: `→ ${a.label}` }))} />
                    : <TypeaheadCategory
                        inputRef={catInputRef}
                        value={inCat}
                        onChange={setInCat}
                        options={categoriesForTxType(chartOfAccounts, inType)}
                        onTab={() => amountRef.current?.focus()}
                        onEnter={() => amountRef.current?.focus()}
                      />}
                  {/* Amount */}
                  <AmountInput
                    ref={amountRef}
                    value={inAmount}
                    onChange={setInAmount}
                    onEnter={saveInline}
                  />
                  {/* Save / Cancel */}
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button ref={saveRef} onClick={saveInline} onKeyDown={e => e.key === 'Enter' && saveInline()} style={{ background: 'var(--accent)', border: 'none', borderRadius: 6, padding: '5px 8px', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Save</button>
                    <button onClick={() => setAddingInline(false)} style={{ background: 'var(--surface-3)', border: 'none', borderRadius: 6, padding: '5px 6px', color: 'var(--text-2)', fontSize: 11, cursor: 'pointer' }}><X size={11} /></button>
                  </div>
                </div>
              )}

              {/* Rows */}
              {paged.map(entry => {
                const tc = typeConfig(entry.type);
                const isExpanded = expandedId === entry.id;
                const isCollapsing = collapsingId === entry.id;
                const showPanel = isExpanded || isCollapsing;
                return (
                  <React.Fragment key={entry.id}>
                  <div className="tx-row" onClick={() => toggleExpand(entry.id)} style={{
                    display: 'grid', gridTemplateColumns: '34px 110px 88px 1fr 150px 110px 60px',
                    padding: '7px 16px', borderBottom: showPanel ? 'none' : '1px solid var(--border)',
                    gap: 8, alignItems: 'center', transition: 'background 0.1s', cursor: 'pointer',
                    background: selected.has(entry.id) ? 'rgba(232,124,58,0.07)' : (showPanel ? 'var(--surface-2)' : undefined),
                  }}>
                    <Checkbox checked={selected.has(entry.id)} onChange={() => toggleRow(entry.id)} />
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
                      {entry.type === 'transfer' && entry.toAccount
                        ? `→ ${accountConfig(entry.toAccount).label}`
                        : entry.category}
                    </div>
                    <div style={{
                      fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                      color: entry.type === 'income' ? '#34d399' : entry.type === 'expense' ? '#f87171' : '#a78bfa',
                      textAlign: 'right',
                    }}>
                      {entry.type === 'income' ? '+' : entry.type === 'expense' ? '−' : ''}{peso(entry.amount)}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', color: 'var(--text-3)' }}>
                      <ChevronDown size={14} style={{ transition: 'transform 0.2s', transform: isExpanded ? 'rotate(180deg)' : 'none' }} />
                    </div>
                  </div>

                  {/* Expanded detail panel (QBO-style) */}
                  {showPanel && (
                    <div className={isCollapsing ? 'anim-collapse' : 'anim-expand'} style={{
                      borderBottom: '1px solid var(--border)', borderLeft: '2px solid var(--accent)',
                      background: 'var(--surface-2)', padding: '14px 20px 16px 50px',
                    }}>
                      <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                        {/* Date */}
                        <div style={{ width: 130 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Date</div>
                          <InlineDatePicker value={entry.date} onChange={d => updateLedgerEntry(entry.id, { date: d })} />
                        </div>
                        {/* Type */}
                        <div style={{ width: 110 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Type</div>
                          <ModalSelect compact value={entry.type}
                            onChange={v => updateLedgerEntry(entry.id, { type: v, category: '' })}
                            options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' }]} />
                        </div>
                        {/* Category or Transfer-To */}
                        <div style={{ width: 200 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                            {entry.type === 'transfer' ? 'Transfer To' : 'Category'}
                          </div>
                          {entry.type === 'transfer'
                            ? <ModalSelect compact value={entry.toAccount} onChange={v => updateLedgerEntry(entry.id, { toAccount: v })} placeholder="Transfer to…" options={ACCOUNTS.filter(a => a.value !== entry.account).map(a => ({ value: a.value, label: `→ ${a.label}` }))} />
                            : <TypeaheadCategory value={entry.category} onChange={v => updateLedgerEntry(entry.id, { category: v })} options={categoriesForTxType(chartOfAccounts, entry.type)} />}
                        </div>
                        {/* Amount */}
                        <div style={{ width: 120 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Amount</div>
                          <AmountInput value={String(entry.amount)} onChange={v => updateLedgerEntry(entry.id, { amount: parseFloat(v) || 0 })} />
                        </div>
                        {/* Payee */}
                        <div style={{ width: 170 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Payee</div>
                          <input defaultValue={entry.payee || ''} onBlur={e => { if (e.target.value !== (entry.payee || '')) updateLedgerEntry(entry.id, { payee: e.target.value }); }}
                            placeholder="Payee" style={{ width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', boxSizing: 'border-box' }} />
                        </div>
                        {/* Memo */}
                        <div style={{ flex: '1 1 170px', minWidth: 150 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Memo</div>
                          <input defaultValue={entry.description || ''} onBlur={e => { if (e.target.value !== (entry.description || '')) updateLedgerEntry(entry.id, { description: e.target.value }); }}
                            placeholder="Memo" style={{ width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', boxSizing: 'border-box' }} />
                        </div>
                      </div>
                      <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 14, display: 'flex', gap: 8, alignItems: 'center' }}>
                        <button onClick={() => updateLedgerEntry(entry.id, { excluded: !entry.excluded })} style={{
                          display: 'flex', alignItems: 'center', gap: 6,
                          background: entry.excluded ? 'rgba(52,211,153,0.12)' : 'rgba(248,113,113,0.12)',
                          color: entry.excluded ? '#34d399' : '#f87171',
                          border: `1px solid ${entry.excluded ? 'rgba(52,211,153,0.3)' : 'rgba(248,113,113,0.3)'}`,
                          borderRadius: 8, padding: '7px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                        }}>
                          {entry.excluded ? 'Include' : 'Exclude'}
                        </button>
                        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>Changes save automatically</span>
                        {(entry.updatedBy || entry.createdBy) && (
                          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-3)' }}>
                            Last updated by {entry.updatedBy || entry.createdBy}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                  </React.Fragment>
                );
              })}

              {/* Footer totals */}
              <div style={{
                display: 'grid', gridTemplateColumns: '34px 110px 88px 1fr 150px 110px 60px',
                padding: '10px 16px', gap: 8, alignItems: 'center',
                background: 'var(--surface-2)', borderTop: '1px solid var(--border)',
              }}>
                <div style={{ gridColumn: '1 / 6', fontSize: 11, color: 'var(--text-3)', fontWeight: 500 }}>
                  {filtered.length} transaction{filtered.length !== 1 ? 's' : ''}
                  {hasFilters && ` (filtered from ${sorted.length})`}
                </div>
                <div style={{
                  fontSize: 13, fontWeight: 800, fontVariantNumeric: 'tabular-nums', textAlign: 'right',
                  color: totals.net >= 0 ? '#34d399' : '#f87171',
                }}>
                  {totals.net >= 0 ? '+' : ''}{peso(totals.net)}
                </div>
                <div />
              </div>

              {/* Pagination bar */}
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12,
                padding: '12px 16px', borderTop: '1px solid var(--border)',
              }}>
                {/* Page size */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-3)' }}>
                  <span>Show</span>
                  {[30, 50, 100].map(n => (
                    <button key={n} onClick={() => setPageSize(n)} style={{
                      padding: '4px 10px', borderRadius: 7, border: '1px solid',
                      borderColor: pageSize === n ? 'var(--accent)' : 'var(--border)',
                      background: pageSize === n ? 'rgba(232,124,58,0.12)' : 'transparent',
                      color: pageSize === n ? 'var(--accent)' : 'var(--text-2)',
                      fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    }}>{n}</button>
                  ))}
                  <span>per page</span>
                </div>

                {/* Page numbers */}
                {totalPages > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={safePage === 1} style={{
                      padding: '5px 10px', borderRadius: 7, border: '1px solid var(--border)',
                      background: 'transparent', color: safePage === 1 ? 'var(--text-3)' : 'var(--text-2)',
                      fontSize: 12, cursor: safePage === 1 ? 'not-allowed' : 'pointer', opacity: safePage === 1 ? 0.5 : 1,
                    }}>Prev</button>

                    {getPageNumbers(safePage, totalPages).map((p, i) => (
                      p === '…'
                        ? <span key={`e${i}`} style={{ color: 'var(--text-3)', fontSize: 12, padding: '0 4px' }}>…</span>
                        : <button key={p} onClick={() => setPage(p)} style={{
                            minWidth: 30, padding: '5px 8px', borderRadius: 7, border: '1px solid',
                            borderColor: safePage === p ? 'var(--accent)' : 'var(--border)',
                            background: safePage === p ? 'rgba(232,124,58,0.12)' : 'transparent',
                            color: safePage === p ? 'var(--accent)' : 'var(--text-2)',
                            fontSize: 12, fontWeight: safePage === p ? 700 : 500, cursor: 'pointer',
                          }}>{p}</button>
                    ))}

                    <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={safePage === totalPages} style={{
                      padding: '5px 10px', borderRadius: 7, border: '1px solid var(--border)',
                      background: 'transparent', color: safePage === totalPages ? 'var(--text-3)' : 'var(--text-2)',
                      fontSize: 12, cursor: safePage === totalPages ? 'not-allowed' : 'pointer', opacity: safePage === totalPages ? 0.5 : 1,
                    }}>Next</button>
                  </div>
                )}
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

        /* ── Animations ── */
        @keyframes popIn {
          from { opacity: 0; transform: translateY(-8px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes expandIn {
          from { opacity: 0; max-height: 0; transform: translateY(-4px); }
          to   { opacity: 1; max-height: 420px; transform: translateY(0); }
        }
        @keyframes collapseOut {
          from { opacity: 1; max-height: 420px; }
          to   { opacity: 0; max-height: 0; padding-top: 0; padding-bottom: 0; }
        }
        /* Smooth, springy easing */
        @keyframes fadeSlide {
          from { opacity: 0; transform: translateY(10px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .anim-fade { animation: fadeSlide 0.32s cubic-bezier(0.16, 1, 0.3, 1); }
        .anim-pop { animation: popIn 0.28s cubic-bezier(0.16, 1, 0.3, 1); }
        .anim-expand { animation: expandIn 0.32s cubic-bezier(0.16, 1, 0.3, 1); overflow: hidden; }
        .anim-collapse { animation: collapseOut 0.26s cubic-bezier(0.4, 0, 0.2, 1) forwards; overflow: hidden; }
        .modal-select-portal, .inline-cal-portal, .typeahead-portal { animation: popIn 0.2s cubic-bezier(0.16, 1, 0.3, 1); transform-origin: top; }
        .tx-row { transition: background 0.2s ease, border-color 0.2s ease; }
        .detail-edit:hover { background: var(--surface-3); }

        /* Active field highlight in the inline new-transaction row */
        .inline-row input:focus,
        .inline-row button:focus {
          border-color: var(--accent) !important;
        }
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
          /* Filter bar: stack search full width. Children must size to their
             content height — otherwise the search wrapper's row-oriented
             flex-basis (180px) becomes a 180px-tall column item and the
             absolutely-positioned search icon floats away from its input. */
          .filter-bar { flex-direction: column !important; align-items: stretch !important; }
          .filter-bar > * { flex: 0 0 auto !important; }
        }
      `}</style>

      {modal && (
        <EntryModal
          entry={modal === 'new' ? null : modal}
          onClose={() => setModal(null)}
          onSave={handleSave}
          accounts={chartOfAccounts}
        />
      )}

      {/* Excel import preview */}
      {excelPreview && (
        <div className="modal-overlay" onClick={() => setExcelPreview(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 520, width: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>Import Historical Excel</div>
              <button className="btn-icon" onClick={() => setExcelPreview(null)}><X size={18} /></button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 16 }}>
              {[
                { label: 'Expenses', val: excelPreview.stats.expense, c: '#f87171' },
                { label: 'Income', val: excelPreview.stats.income, c: '#34d399' },
                { label: 'Transfers', val: excelPreview.stats.transfer, c: '#a78bfa' },
              ].map(s => (
                <div key={s.label} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px', textAlign: 'center' }}>
                  <div style={{ fontSize: 22, fontWeight: 800, color: s.c }}>{s.val}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 2 }}>{s.label}</div>
                </div>
              ))}
            </div>

            <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px', marginBottom: 16, fontSize: 12, color: 'var(--text-2)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>Total rows: <strong style={{ color: 'var(--text-1)' }}>{excelPreview.stats.total}</strong></div>
              <div>Excluded (Sales from Excel + Owner's Pay): <strong style={{ color: 'var(--text-1)' }}>{excelPreview.stats.excluded}</strong> — skipped so Utak sales don't double-count</div>
              <div>Uncategorized: <strong style={{ color: excelPreview.stats.uncategorized ? 'var(--red)' : 'var(--text-1)' }}>{excelPreview.stats.uncategorized}</strong> — you'll categorize these in the app</div>
            </div>

            <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 16, lineHeight: 1.6 }}>
              Rows with a description were auto-categorized. Transfers (Cash-in, own-account moves) are imported as transfers. This can be re-run safely — duplicate rows are prevented on import.
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setExcelPreview(null)}>Cancel</button>
              <button className="btn btn-primary" style={{ background: 'var(--accent)', color: '#fff', border: 'none' }} onClick={() => {
                // Dedup against existing entries (date + payee + amount + account)
                const existing = new Set((ledgerEntries || []).map(e => `${e.date}|${e.payee}|${e.amount}|${e.account}`));
                const fresh = excelPreview.entries.filter(e => !existing.has(`${e.date}|${e.payee}|${e.amount}|${e.account}`));
                const n = importLedgerEntries(fresh);
                setExcelPreview(null);
                const dupes = excelPreview.entries.length - fresh.length;
                alert(`Imported ${n} historical transactions${dupes ? ` (${dupes} already existed, skipped)` : ''}.`);
              }}>Import {excelPreview.stats.total} Transactions</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
