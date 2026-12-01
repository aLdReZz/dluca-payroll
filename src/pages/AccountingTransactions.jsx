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
import { parseReviewedHistory } from '../lib/reviewedHistoryImport';
import ReviewedHistoryPreview from '../components/ReviewedHistoryPreview';
import HistoryImportInput from '../components/HistoryImportInput';
import AccountingEntryEditor from '../components/AccountingEntryEditor';
import { validateManualEntry } from '../lib/profitLoss';
import { computeAccountBalance, latestReconcile, isReconciled, accountMovement } from '../lib/accounting';
import './AccountingTransactions.css';
import './MobileUsability.css';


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
function Checkbox({ checked, indeterminate, onChange, label = 'Select transactions' }) {
  return (
    <button className="mobile-check-target" type="button" role="checkbox" aria-label={label} aria-checked={indeterminate ? 'mixed' : checked} onClick={(e) => { e.stopPropagation(); onChange(); }} style={{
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
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: c.bg, color: c.color, padding: '2px 6px', borderRadius: 5, fontSize: 10, fontWeight: 500, whiteSpace: 'nowrap' }}>
      <Icon size={10} /> {c.label}
    </span>
  );
}

function AccountBadge({ account }) {
  const a = accountConfig(account);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--surface-3)', color: a.color, padding: '2px 6px', borderRadius: 5, fontSize: 10, fontWeight: 500, whiteSpace: 'nowrap' }}>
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
              fontSize: 12, fontWeight: value === o.value ? 500 : 400, cursor: 'pointer',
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
              fontSize: 12, fontWeight: value === o.v ? 500 : 400, cursor: 'pointer',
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
      <div style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 500, color, letterSpacing: '-0.5px', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {count !== undefined && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>{count} transactions</div>}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
export default function AccountingTransactions() {
  const navigate = useNavigate();
  const { ledgerEntries, addLedgerEntry, updateLedgerEntry, deleteLedgerEntry, importLedgerEntries, deleteLedgerEntries, bulkUpdateLedgerEntries, clearAccountingData, importReviewedHistory, accountSettings, reconciliations, chartOfAccounts, accountingLoading, accountingError } = useApp();
  const fileInputRef = useRef(null);
  const excelInputRef = useRef(null);
  const [excelPreview, setExcelPreview] = useState(null); // { entries, stats } parsed, not yet imported
  const [historyInputOpen, setHistoryInputOpen] = useState(false);

  function handleImportExcelFile(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-importing same file
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const result = parseReviewedHistory(ev.target.result);
        if (!result.entries.length) { alert('No transactions found in this file.'); return; }
        setExcelPreview(result);
        setHistoryInputOpen(false);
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
    const importAccount = fAcct;
    const reader = new FileReader();
    reader.onerror = () => alert('Could not read this file. Please retry.');
    reader.onload = async ev => {
      try {
        const entries = parseBankCSV(String(ev.target.result));
        if (!entries.length) { alert('No transactions found in this file.'); return; }
        const accLabel = ACCOUNTS.find(a => a.value === importAccount)?.label || importAccount;
        if (!window.confirm(`Import ${entries.length} transactions into ${accLabel}? Categories will be left blank for you to fill in.`)) return;
        const n = await importLedgerEntries(entries.map(x => ({ ...x, account: importAccount })));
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
  const [inlineBusy, setInlineBusy] = useState(false);

  function openInline() {
    setInType('expense'); setInAccount(fAcct || 'rcbc'); setInToAccount('');
    setInDate(today); setInPayee(''); setInCat('');
    setInDesc(''); setInAmount('');
    setAddingInline(true);
  }

  async function saveInline() {
    if (inlineBusy) return;
    const entry = {
      type: inType, account: fAcct || inAccount, date: inDate,
      payee: inPayee.trim(),
      category: inType === 'transfer' ? 'Internal Transfer' : inCat,
      description: inDesc.trim(), amount: Number(inAmount), status: 'uncleared',
      ...(inType === 'transfer' ? { toAccount: inToAccount } : {}),
    };
    const problem = validateManualEntry(entry, chartOfAccounts);
    if (problem) { alert(problem); return; }
    // The full editor handles reconciliation acknowledgements.
    if (reconciliations.some(r => r.asOfDate >= entry.date && [entry.account, entry.toAccount].includes(r.account))) {
      setModal(entry); setAddingInline(false); return;
    }
    setInlineBusy(true);
    try {
      const result = await addLedgerEntry(entry);
      if (result === false) throw new Error('Could not save. Your draft is still here; retry after checking the connection.');
      setAddingInline(false); setViewTab(entry.category ? 'categorized' : 'uncategorized');
    } catch (error) { alert(error.message); } finally { setInlineBusy(false); }
  }
  const [search,  setSearch]  = useState('');
  const [fType,   setFType]   = useState('');   // '' | 'income' | 'expense' | 'transfer'
  const [fAcct,   setFAcct]   = useState('');   // '' | 'cash' | 'rcbc'
  const [fCat,    setFCat]    = useState('');
  const [fStatus,   setFStatus]   = useState('');
  const [viewTab,   setViewTab]   = useState('all'); // 'uncategorized' | 'categorized' | 'excluded'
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
  const sorted = useMemo(() =>
    [...(ledgerEntries || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.createdAt?.localeCompare(a.createdAt || '') || 0),
    [ledgerEntries]
  );

  const filtered = useMemo(() => sorted.filter(e => {
    // View tab
    if (viewTab === 'excluded')     { if (!e.excluded) return false; }
    else if (viewTab === 'review') { if (e.excluded || !e.reviewRequired) return false; }
    else if (viewTab === 'categorized') { if (e.excluded || !e.category) return false; }
    else if (viewTab === 'uncategorized') { if (e.excluded || e.category) return false; }
    else if (e.excluded) return false;
    if (fType   && e.type    !== fType)    return false;
    if (fAcct && e.account !== fAcct && !(e.type === 'transfer' && e.toAccount === fAcct)) return false;
    if (fCat    && e.category !== fCat)    return false;
    if (fStatus && e.status !== fStatus) return false;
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
  useEffect(() => { setPage(1); setSelected(new Set()); }, [fType, fAcct, fCat, fStatus, viewTab, dStart, dEnd, search, sortKey, sortDir, pageSize]);

  function toggleSort(key) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir(key === 'date' || key === 'amount' ? 'desc' : 'asc'); }
  }

  const totals = useMemo(() => {
    const income = filtered.reduce((sum, e) => sum + (fAcct ? accountMovement(e, fAcct).moneyIn : e.type === 'income' ? Number(e.amount) : 0), 0);
    const expense = filtered.reduce((sum, e) => sum + (fAcct ? accountMovement(e, fAcct).moneyOut : e.type === 'expense' ? Number(e.amount) : 0), 0);
    return { income, expense, net: income - expense };
  }, [filtered, fAcct]);

  const accountTotals = useMemo(() => {
    return ACCOUNTS.map(a => {
      const entries = (ledgerEntries || []).filter(e => !e.excluded && (e.account === a.value || (e.type === 'transfer' && e.toAccount === a.value)));
      const inAmt  = entries.reduce((s, e) => s + accountMovement(e, a.value).moneyIn, 0);
      const outAmt = entries.reduce((s, e) => s + accountMovement(e, a.value).moneyOut, 0);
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

  async function handleSave(entry) {
    if (entry.id) {
      const current = ledgerEntries.find(e => e.id === entry.id);
      if (!current) throw new Error('This entry was removed. Close the editor and refresh the list.');
      if (current.updatedAt !== modal.updatedAt) throw new Error('This entry changed. Close and reopen it to use the latest version.');
    }
    const result = entry.id ? await updateLedgerEntry(entry.id, entry) : await addLedgerEntry(entry);
    if (result !== false) { setViewTab(entry.excluded ? 'excluded' : 'all'); if (fAcct) setFAcct(entry.account); }
    return result;
  }

  async function handleDelete(id) { if (await runWrite(() => deleteLedgerEntry(id))) setDel(null); }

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
  const [writeBusy, setWriteBusy] = useState(false);
  async function runWrite(action) {
    if (writeBusy) return false;
    setWriteBusy(true);
    try { if (await action() === false) throw new Error('Changes were not saved. Check your connection and retry.'); return true; }
    catch (error) { alert(error.message); return false; }
    finally { setWriteBusy(false); }
  }
  async function bulkDelete() {
    const ids = [...selected];
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} selected transaction${ids.length > 1 ? 's' : ''}? This cannot be undone.`)) return;
    if (await runWrite(() => deleteLedgerEntries(ids))) clearSelection();
  }
  async function bulkSetCategory(cat) {
    const ids = [...selected];
    if (!ids.length || !cat) return;
    if (await runWrite(() => bulkUpdateLedgerEntries(ids, { category: cat }))) clearSelection();
  }
  async function bulkSetStatus(status) {
    const ids = [...selected];
    if (!ids.length) return;
    if (await runWrite(() => bulkUpdateLedgerEntries(ids, { status }))) clearSelection();
  }
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  async function handleClearAll() {
    if (!window.confirm('Clear ALL accounting transactions and expenses? This cannot be undone. Your categories (Chart of Accounts) and sales data will be kept.')) return;
    if (!await runWrite(() => clearAccountingData())) return;
    setConfirmClearAll(false);
    setFAcct('');
    clearSelection();
  }

  if (accountingError) return <div className="page-body" role="alert">{accountingError}</div>;
  if (accountingLoading) return <div className="page-body">Loading accounting entries…</div>;
  return (
    <div className="accounting-transactions" aria-busy={writeBusy}>
      {/* Page header */}
      <div className="page-header">
        <div>
          <div className="page-title">Transactions</div>
          <div className="page-subtitle">All income, expenses, and transfers</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button className="hdr-action" aria-label="Clear all accounting data" title="Clear all accounting data" onClick={handleClearAll} style={{
              display: 'flex', alignItems: 'center', gap: 7,
              background: 'rgba(248,113,113,0.08)', color: 'var(--red)',
              border: '1px solid rgba(248,113,113,0.25)', borderRadius: 7, padding: '7px 11px',
              fontSize: 12, fontWeight: 500, cursor: 'pointer',
            }}>
              <Trash2 size={15} /> <span className="hdr-action-label">Clear All</span>
            </button>
            <input ref={fileInputRef} type="file" accept=".csv" onChange={handleImportFile} style={{ display: 'none' }} />
            <input ref={excelInputRef} type="file" accept=".xlsx,.xls" onChange={handleImportExcelFile} style={{ display: 'none' }} />
            <button className="hdr-action" aria-label="Import reviewed accounting workbook" title="Import reviewed accounting workbook" onClick={() => setHistoryInputOpen(true)} style={{
              display: 'flex', alignItems: 'center', gap: 7,
              background: 'var(--surface-2)', color: 'var(--text-1)',
              border: '1px solid var(--border)', borderRadius: 7, padding: '7px 11px',
              fontSize: 12, fontWeight: 500, cursor: 'pointer',
            }}>
              <FileSpreadsheet size={15} /> <span className="hdr-action-label">Import history</span>
            </button>
            <button className="hdr-action" aria-label={fAcct ? 'Import CSV' : 'Choose an account before importing CSV'} title="Import CSV" onClick={() => (fAcct ? fileInputRef.current?.click() : null)} style={{
              display: 'flex', alignItems: 'center', gap: 7,
              background: 'var(--surface-2)', color: fAcct ? 'var(--text-1)' : 'var(--text-3)',
              border: '1px solid var(--border)', borderRadius: 7, padding: '7px 11px',
              fontSize: 12, fontWeight: 500,
              cursor: fAcct ? 'pointer' : 'not-allowed', opacity: fAcct ? 1 : 0.6,
            }}>
              <Upload size={15} /> <span className="hdr-action-label">Import CSV</span>
            </button>
            <button className="hdr-action" aria-label="New transaction" title="New Transaction" onClick={() => setModal({ type: 'expense', account: fAcct || 'cash' })} style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: 'var(--accent)',
              color: '#fff',
              border: 'none', borderRadius: 7, padding: '7px 12px',
              fontSize: 12, fontWeight: 500,
              cursor: 'pointer',
            }}>
              <Plus size={16} /> <span className="hdr-action-label">New Transaction</span>
            </button>
          </div>
          {fAcct && <button className="accounting-button" onClick={openInline}>Quick entry row</button>}
        </div>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>

        {/* Account balance cards — click to filter */}
        <div className="account-cards-row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {accountTotals.map(a => {
            const isActive = fAcct === a.value;
            return (
              <div key={a.value} role="button" tabIndex={0} aria-label={a.label + ' account transactions'} aria-pressed={isActive}
                onKeyDown={e => { if (e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) { e.preventDefault(); setFAcct(isActive ? '' : a.value); } }}
                onClick={() => setFAcct(isActive ? '' : a.value)}
                style={{
                  background: isActive ? 'var(--surface-2)' : 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 12, padding: '10px 14px',
                  flex: 1, minWidth: 150, position: 'relative', overflow: 'visible',
                  cursor: 'pointer', transition: 'background 0.15s', outline: 'none',
                }}
                className="account-card"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: isActive ? 'var(--text-1)' : 'var(--text-3)', display: 'inline-block', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, fontWeight: 500, color: isActive ? 'var(--text-1)' : 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{a.label}</span>
                  {isActive && <span style={{ fontSize: 10, color: 'var(--text-2)', background: 'var(--surface-3)', padding: '1px 6px', borderRadius: 4, fontWeight: 500, marginLeft: 'auto' }}>Viewing</span>}
                </div>
                <div style={{ fontSize: 18, fontWeight: 500, color: a.net >= 0 ? 'var(--text-1)' : '#f87171', letterSpacing: '-0.5px', fontVariantNumeric: 'tabular-nums', marginBottom: 5 }}>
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
                <button onClick={(e) => { e.stopPropagation(); navigate('/accounting/reconcile?account=' + a.value); }} style={{ marginTop: 8, fontSize: 10, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  {a.rec ? (
                    <>
                      <span style={{
                        color: a.recOk ? '#34d399' : '#f87171',
                        background: a.recOk ? 'rgba(52,211,153,0.1)' : 'rgba(248,113,113,0.1)',
                        padding: '2px 8px', borderRadius: 99,
                      }}>
                        {a.rec.invalidatedAt ? 'Needs recheck' : a.recOk ? '✓ Reconciled' : `△ Diff ${peso(a.rec.variance)}`}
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
          borderRadius: 12, padding: '8px 12px',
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
        {(
        <div key={'tabs-' + fAcct} className="anim-fade tx-tabs" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)' }}>
          {[
            { v: 'all', l: 'All entries' },
            { v: 'uncategorized', l: 'Uncategorized' },
            { v: 'review', l: 'Needs review' },
            { v: 'categorized', l: 'Categorized' },
            { v: 'excluded', l: 'Excluded' },
          ].map(t => {
            const active = viewTab === t.v;
            const count = (ledgerEntries || []).filter(e => {
              if (fAcct && e.account !== fAcct && !(e.type === 'transfer' && e.toAccount === fAcct)) return false;
              if (t.v === 'all') return !e.excluded;
              if (t.v === 'excluded') return e.excluded;
              if (t.v === 'review') return !e.excluded && e.reviewRequired;
              if (t.v === 'categorized') return !e.excluded && e.category;
              return !e.excluded && !e.category;
            }).length;
            return (
              <button key={t.v} onClick={() => setViewTab(t.v)} style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: '6px 10px', fontSize: 12, fontWeight: active ? 500 : 400,
                color: active ? 'var(--accent)' : 'var(--text-2)',
                borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                marginBottom: -1, display: 'flex', alignItems: 'center', gap: 6,
              }}>
                {t.l}
                <span style={{ fontSize: 11, fontWeight: 500, color: active ? 'var(--accent)' : 'var(--text-3)', background: active ? 'rgba(232,124,58,0.12)' : 'var(--surface-3)', borderRadius: 10, padding: '1px 7px' }}>{count}</span>
              </button>
            );
          })}
        </div>
        )}

        {/* Bulk action bar */}
        {selected.size > 0 && (
          <div className="anim-pop tx-bulk-actions" style={{
            display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
            background: 'var(--surface)', border: '1px solid var(--accent)',
            borderRadius: 'var(--radius-lg)', padding: '8px 12px',
          }}>
            <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--accent)' }}>
              {selected.size} selected
            </span>
            <div style={{ width: 1, height: 20, background: 'var(--border)' }} />

            {/* Bulk set category */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Set category:</span>
              <select disabled={writeBusy} aria-label="Bulk category" value={bulkCat} onChange={e => { bulkSetCategory(e.target.value); }} style={{
                background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 7,
                padding: '6px 10px', color: 'var(--text-2)', fontSize: 12, outline: 'none', cursor: 'pointer', colorScheme: 'dark',
              }}>
                <option value="">Choose…</option>
                {chartOfAccounts.filter(a => !a.archived).sort((a,b)=>a.name.localeCompare(b.name)).map(a => (
                  <option key={a.id} value={a.name}>{a.name}</option>
                ))}
              </select>
            </div>

            {/* Exclude / Include */}
            <button disabled={writeBusy} onClick={async () => { if (await runWrite(() => bulkUpdateLedgerEntries([...selected], { excluded: viewTab !== 'excluded' }))) clearSelection(); }} style={{
              background: viewTab === 'excluded' ? 'rgba(52,211,153,0.12)' : 'rgba(248,113,113,0.12)',
              border: `1px solid ${viewTab === 'excluded' ? 'rgba(52,211,153,0.3)' : 'rgba(248,113,113,0.3)'}`,
              borderRadius: 7, padding: '6px 12px', color: viewTab === 'excluded' ? '#34d399' : '#f87171', fontSize: 12, fontWeight: 500, cursor: 'pointer',
            }}>{viewTab === 'excluded' ? 'Include' : 'Exclude'}</button>

            {/* Delete */}
            <button disabled={writeBusy} onClick={bulkDelete} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 7, padding: '6px 12px', color: 'var(--text-3)', fontSize: 12, fontWeight: 500, cursor: 'pointer' }}>
              <Trash2 size={13} /> Delete
            </button>

            <button onClick={clearSelection} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--text-3)', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
              <X size={13} /> Clear
            </button>
          </div>
        )}

        {/* Transaction table */}
        <div key={'tbl-' + (fAcct || 'none')} className="anim-fade tx-table" style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', overflow: 'visible',
        }}>
          {filtered.length === 0 && !addingInline ? (
            <div style={{ textAlign: 'center', padding: '72px 24px' }}>
              <div style={{ fontSize: 40, marginBottom: 14 }}>📒</div>
              <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-1)', marginBottom: 6 }}>
                {hasFilters ? 'No transactions match' : 'No transactions yet'}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
                {hasFilters ? 'Try adjusting your filters.' : 'Click "New Transaction" to get started.'}
              </div>
            </div>
          ) : filtered.length === 0 && addingInline ? (
            <>
              <div className="tx-header" style={{ display: 'grid', gridTemplateColumns: '24px 98px 78px minmax(140px, 1.5fr) minmax(130px, 1fr) 112px 32px', padding: '7px 12px', borderBottom: '1px solid var(--border)', gap: 8, alignItems: 'center' }}>
                <div />
                {['Date','Type','Payee / Memo','Category','Amount',''].map(h => (
                  <div key={h} style={{ fontSize: 10, fontWeight: 500, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</div>
                ))}
              </div>
              {/* inline row rendered below in the else branch — re-render here */}
              <div className="inline-row" style={{ display: 'grid', gridTemplateColumns: '24px 98px 78px minmax(140px, 1.5fr) minmax(130px, 1fr) 112px 32px', padding: '8px 16px', gap: 8, alignItems: 'center', background: 'rgba(232,124,58,0.04)', borderLeft: '2px solid var(--accent)' }}>
                <div />
                <InlineDatePicker value={inDate} onChange={setInDate} />
                <ModalSelect compact value={inType} onChange={v => { setInType(v); setInCat(''); }} options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' }]} />
                <input type="text" value={inPayee} onChange={e => setInPayee(e.target.value)} placeholder="Payee / memo" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: '100%', boxSizing: 'border-box' }} />
                {inType === 'transfer'
                  ? <ModalSelect compact value={inToAccount} onChange={setInToAccount} placeholder="Transfer to…" options={ACCOUNTS.filter(a => a.value !== (fAcct || inAccount)).map(a => ({ value: a.value, label: `→ ${a.label}` }))} />
                  : <ModalSelect compact value={inCat} onChange={setInCat} placeholder="Category" options={categoriesForTxType(chartOfAccounts, inType).map(c => ({ value: c, label: c }))} />}
                <AmountInput value={inAmount} onChange={setInAmount} onEnter={saveInline} />
                <div style={{ display: 'flex', gap: 4 }}>
                  <button onClick={saveInline} disabled={inlineBusy} style={{ background: 'var(--accent)', border: 'none', borderRadius: 6, padding: '5px 8px', color: '#fff', fontSize: 11, fontWeight: 500, cursor: 'pointer' }}>Save</button>
                  <button onClick={() => setAddingInline(false)} style={{ background: 'var(--surface-3)', border: 'none', borderRadius: 6, padding: '5px 6px', color: 'var(--text-2)', fontSize: 11, cursor: 'pointer' }}><X size={11} /></button>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Table header */}
              <div className="tx-header" style={{
                display: 'grid', gridTemplateColumns: '24px 98px 78px minmax(140px, 1.5fr) minmax(130px, 1fr) 112px 32px',
                padding: '7px 12px', borderBottom: '1px solid var(--border)', gap: 8, alignItems: 'center',
              }}>
                <Checkbox label="Select all transactions on this page"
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
                    cursor: 'pointer', padding: 0, fontSize: 10, fontWeight: 500,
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
                  display: 'grid', gridTemplateColumns: '24px 98px 78px minmax(140px, 1.5fr) minmax(130px, 1fr) 112px 32px',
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
                    <button ref={saveRef} onClick={saveInline} disabled={inlineBusy} style={{ background: 'var(--accent)', border: 'none', borderRadius: 6, padding: '5px 8px', color: '#fff', fontSize: 11, fontWeight: 500, cursor: 'pointer' }}>Save</button>
                    <button onClick={() => setAddingInline(false)} style={{ background: 'var(--surface-3)', border: 'none', borderRadius: 6, padding: '5px 6px', color: 'var(--text-2)', fontSize: 11, cursor: 'pointer' }}><X size={11} /></button>
                  </div>
                </div>
              )}

              {/* Rows */}
              {paged.map(entry => {
                return (
                  <React.Fragment key={entry.id}>
                  <div className="tx-row" onClick={() => setModal(entry)} style={{
                    display: 'grid', gridTemplateColumns: '24px 98px 78px minmax(140px, 1.5fr) minmax(130px, 1fr) 112px 32px',
                    padding: '5px 12px', borderBottom: '1px solid var(--border)',
                    gap: 8, alignItems: 'center', transition: 'background 0.1s', cursor: 'pointer',
                    background: selected.has(entry.id) ? 'rgba(232,124,58,0.07)' : undefined,
                  }}>
                    <Checkbox label={`Select ${entry.payee || 'transaction'} on ${entry.date}`} checked={selected.has(entry.id)} onChange={() => toggleRow(entry.id)} />
                    <div style={{ fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                      {isValid(parseISO(entry.date || '')) ? format(parseISO(entry.date), 'MMM d, yyyy') : 'Invalid date'}
                    </div>
                    <div><TypeBadge type={entry.type} /></div>
                    <div className="tx-payee-cell" style={{ minWidth: 0 }}>
                      <div className="tx-payee-heading"><div className="tx-payee-name" style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {entry.payee || <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>No payee</span>}
                      </div>
                      {!fAcct && <AccountBadge account={entry.account} />}</div>
                      {entry.description && entry.description !== entry.payee && (
                        <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                          {entry.description}
                        </div>
                      )}
                    </div>
                    <div title={entry.type === 'transfer' ? 'Transfer' : entry.category} style={{ fontSize: 11, color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.type === 'transfer' && entry.toAccount
                        ? `→ ${accountConfig(entry.toAccount).label}`
                        : entry.category}
                    </div>
                    <div style={{
                      fontSize: 12, fontWeight: 400, fontVariantNumeric: 'tabular-nums',
                      color: entry.type === 'income' ? '#34d399' : entry.type === 'expense' ? '#f87171' : '#a78bfa',
                      textAlign: 'right',
                    }}>
                      {entry.type === 'income' ? '+' : entry.type === 'expense' ? '−' : ''}{peso(entry.amount)}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', color: 'var(--text-3)' }}>
                      <button className="accounting-icon-button" aria-label={`Edit ${entry.payee || 'transaction'} on ${entry.date}`} onClick={event => { event.stopPropagation(); setModal(entry); }}><Pencil size={14} /></button>
                    </div>
                  </div>

                  </React.Fragment>
                );
              })}

              {/* Footer totals */}
              <div className="tx-footer" style={{
                display: 'grid', gridTemplateColumns: '24px 98px 78px minmax(140px, 1.5fr) minmax(130px, 1fr) 112px 32px',
                padding: '8px 12px', gap: 8, alignItems: 'center',
                background: 'var(--surface-2)', borderTop: '1px solid var(--border)',
              }}>
                <div style={{ gridColumn: '1 / 6', fontSize: 11, color: 'var(--text-3)', fontWeight: 500 }}>
                  {filtered.length} transaction{filtered.length !== 1 ? 's' : ''}
                  {hasFilters && ` (filtered from ${sorted.length})`}
                </div>
                <div style={{
                  fontSize: 12, fontWeight: 500, fontVariantNumeric: 'tabular-nums', textAlign: 'right',
                  color: totals.net >= 0 ? '#34d399' : '#f87171',
                }}>
                  {totals.net >= 0 ? '+' : ''}{peso(totals.net)}
                </div>
                <div />
              </div>

              {/* Pagination bar */}
              <div className="tx-pagination" style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12,
                padding: '8px 12px', borderTop: '1px solid var(--border)',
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
                      fontSize: 12, fontWeight: 500, cursor: 'pointer',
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
                            fontSize: 12, fontWeight: safePage === p ? 500 : 400, cursor: 'pointer',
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
        <AccountingEntryEditor
          entry={modal}
          onClose={() => setModal(null)}
          onSave={handleSave}
          accounts={chartOfAccounts}
          reconciliations={reconciliations}
        />
      )}

      {historyInputOpen && <HistoryImportInput onChooseFile={() => excelInputRef.current?.click()} onPreview={parsed => { setExcelPreview(parsed); setHistoryInputOpen(false); }} onClose={() => setHistoryInputOpen(false)} />}
      {excelPreview && <ReviewedHistoryPreview parsed={excelPreview} entries={ledgerEntries} accounts={chartOfAccounts}
        onImport={importReviewedHistory} onClose={() => { setExcelPreview(null); clearFilters(); setViewTab('all'); }}
        onViewReport={() => { const {start,end} = excelPreview.stats; setExcelPreview(null); navigate(`/accounting/pnl?start=${start}&end=${end}`); }} />}

    </div>
  );
}
