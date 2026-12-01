import { useState, useEffect, useCallback, useRef } from 'react';
import { X, Clock, Edit3, Upload, CheckCircle, XCircle, ShieldOff, DollarSign, UserPlus, UserMinus, FileText, ChevronDown } from 'lucide-react';
import { readAuditPage } from '../lib/auditService';
import { format, isToday, isYesterday, parse } from 'date-fns';

// ─── Action style config ──────────────────────────────────────
const ACTION_CONFIG = {
  staff_record_update:   { color: '#5b9cff', bg: 'rgba(91,156,255,0.08)',  icon: Edit3 },
  csv_upload_staff:      { color: '#4ade80', bg: 'rgba(74,222,128,0.08)',   icon: Upload },
  csv_upload_legacy:     { color: '#4ade80', bg: 'rgba(74,222,128,0.08)',   icon: Upload },
  csv_upload_transactions:{ color: '#4ade80', bg: 'rgba(74,222,128,0.08)',  icon: Upload },
  ot_approve:            { color: '#fbbf24', bg: 'rgba(251,191,36,0.08)',   icon: CheckCircle },
  ot_reject:             { color: '#f87171', bg: 'rgba(248,113,113,0.08)',   icon: XCircle },
  ot_unset:              { color: '#94a3b8', bg: 'rgba(148,163,184,0.08)',  icon: ShieldOff },
  late_forgive:          { color: '#2dd4bf', bg: 'rgba(45,212,191,0.08)',   icon: CheckCircle },
  late_unforgive:        { color: '#f59e0b', bg: 'rgba(245,158,11,0.08)',   icon: XCircle },
  paid_leave:            { color: '#5b9cff', bg: 'rgba(91,156,255,0.08)',  icon: CheckCircle },
  expense_add:           { color: '#f87171', bg: 'rgba(248,113,113,0.08)',   icon: DollarSign },
  expense_delete:        { color: '#94a3b8', bg: 'rgba(148,163,184,0.08)',  icon: DollarSign },
  income_add:            { color: '#34d399', bg: 'rgba(52,211,153,0.08)',   icon: DollarSign },
  adjustment_add:        { color: '#a78bfa', bg: 'rgba(167,139,250,0.08)',  icon: FileText },
  adjustment_remove:     { color: '#94a3b8', bg: 'rgba(148,163,184,0.08)',  icon: FileText },
  employee_edit:         { color: '#818cf8', bg: 'rgba(129,140,248,0.08)',  icon: UserPlus },
  employee_delete:       { color: '#f87171', bg: 'rgba(248,113,113,0.08)',   icon: UserMinus },
};

const FIELD_LABELS = {
  inTime: 'Time In', outTime: 'Time Out',
  inDate: 'Date', outDate: 'Out Date',
  paidMinutes: 'Paid Minutes', breakMinutes: 'Break Minutes',
};

function fmtDate(dateStr) {
  if (!dateStr) return '';
  try {
    const d = parse(dateStr, 'yyyy-MM-dd', new Date());
    return format(d, 'MMM d, yyyy');
  } catch { return dateStr; }
}

function formatAction(log) {
  switch (log.action) {
    case 'staff_record_update': {
      const changes = log.details?.changes || [];
      const lines = changes.map(c => {
        const label = FIELD_LABELS[c.field] || c.field;
        return `Changed ${label} from "${c.from}" to "${c.to}"`;
      });
      return {
        title: `Attendance — ${log.target}`,
        subtitle: log.details?.inDate ? fmtDate(log.details.inDate) : '',
        lines,
      };
    }
    case 'csv_upload_staff': {
      const added = log.details?.added || 0;
      const updated = log.details?.updated || 0;
      const lines = [`${added} new record${added !== 1 ? 's' : ''}`, `${updated} existing record${updated !== 1 ? 's' : ''} updated`];
      return {
        title: 'Staff CSV uploaded',
        subtitle: `${added + updated} total records`,
        lines,
      };
    }
    case 'csv_upload_legacy': {
      const records = log.details?.addedRecords || 0;
      const schedules = log.details?.addedScheds || 0;
      const lines = [`${records} attendance record${records !== 1 ? 's' : ''}`, `${schedules} schedule week${schedules !== 1 ? 's' : ''}`];
      return {
        title: 'Legacy attendance imported',
        subtitle: `${records} records, ${schedules} schedules`,
        lines,
      };
    }
    case 'csv_upload_transactions': {
      const count = log.details?.count || 0;
      return {
        title: 'Sales CSV uploaded',
        subtitle: `${count} transaction${count !== 1 ? 's' : ''}`,
        lines: [`${count} transaction${count !== 1 ? 's' : ''} imported`],
      };
    }
    case 'ot_approve': {
      const otDate = log.details?.key?.split('_')[1];
      return {
        title: `OT Approved — ${log.target}`,
        subtitle: otDate ? fmtDate(otDate) : '',
        lines: [`Overtime for ${otDate ? fmtDate(otDate) : 'this day'} was approved`],
      };
    }
    case 'ot_reject': {
      const otDate = log.details?.key?.split('_')[1];
      return {
        title: `OT Rejected — ${log.target}`,
        subtitle: otDate ? fmtDate(otDate) : '',
        lines: [`Overtime for ${otDate ? fmtDate(otDate) : 'this day'} was rejected`],
      };
    }
    case 'ot_unset': {
      const otDate = log.details?.key?.split('_')[1];
      return {
        title: `OT Cleared — ${log.target}`,
        subtitle: otDate ? fmtDate(otDate) : '',
        lines: [`OT status for ${otDate ? fmtDate(otDate) : 'this day'} was cleared`],
      };
    }
    case 'late_forgive': {
      const lateDate = log.details?.key?.split('_')[1];
      return {
        title: `Late Forgiven — ${log.target}`,
        subtitle: lateDate ? fmtDate(lateDate) : '',
        lines: [`Late minutes for ${lateDate ? fmtDate(lateDate) : 'this day'} were forgiven`],
      };
    }
    case 'late_unforgive': {
      const lateDate = log.details?.key?.split('_')[1];
      return {
        title: `Late Unforgiven — ${log.target}`,
        subtitle: lateDate ? fmtDate(lateDate) : '',
        lines: [`Late forgiveness for ${lateDate ? fmtDate(lateDate) : 'this day'} was removed`],
      };
    }
    case 'paid_leave': {
      const added = log.details?.added || [];
      const removed = log.details?.removed || [];
      const lines = [
        ...added.map(d => `Paid leave added for ${fmtDate(d)} (8 hours)`),
        ...removed.map(d => `Paid leave removed for ${fmtDate(d)}`),
      ];
      return {
        title: `Paid Leave — ${log.target}`,
        subtitle: `${added.length} added · ${removed.length} removed`,
        lines,
      };
    }
    case 'expense_add':
      return {
        title: 'Expense Added',
        subtitle: `${log.details?.category || ''}`,
        lines: [`Amount: ₱${log.details?.amount}`, `Category: ${log.details?.category || '—'}`],
      };
    case 'expense_delete':
      return {
        title: 'Expense Deleted',
        subtitle: `${log.details?.category || ''}`,
        lines: [`Amount: ₱${log.details?.amount}`, `Category: ${log.details?.category || '—'}`],
      };
    case 'income_add':
      return {
        title: 'Income Added',
        subtitle: `₱${log.details?.amount}`,
        lines: [`Amount: ₱${log.details?.amount}`],
      };
    case 'adjustment_add': {
      const type = log.details?.type === 'income' ? 'Bonus' : 'Deduction';
      return {
        title: `${type} Added — ${log.target}`,
        subtitle: `₱${log.details?.amount}`,
        lines: [`Amount: ₱${log.details?.amount}`, `Date: ${fmtDate(log.details?.date)}`],
      };
    }
    case 'adjustment_remove': {
      const type = log.details?.type === 'income' ? 'Bonus' : 'Deduction';
      return {
        title: `${type} Removed — ${log.target}`,
        subtitle: `₱${log.details?.amount}`,
        lines: [`Amount: ₱${log.details?.amount}`, `Date: ${fmtDate(log.details?.date)}`],
      };
    }
    case 'employee_edit':
      return { title: `Profile Updated — ${log.target}` };
    case 'employee_delete':
      return { title: `Employee Removed — ${log.target}`, subtitle: log.details?.role, lines: [`Role: ${log.details?.role || '—'}`] };
    default:
      return { title: log.action };
  }
}

function formatDateLabel(date) {
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'EEEE, MMMM d');
}

const PAGE_ACTIONS = {
  attendance: [
    'csv_upload_staff', 'csv_upload_legacy', 'staff_record_update',
    'late_forgive', 'late_unforgive', 'adjustment_add', 'adjustment_remove',
    'ot_approve', 'ot_reject', 'ot_unset', 'paid_leave',
  ],
  payroll: [
    'ot_approve', 'ot_reject', 'ot_unset',
    'adjustment_add', 'adjustment_remove', 'paid_leave',
  ],
  sales: ['csv_upload_transactions'],
  dashboard: ['expense_add', 'expense_delete', 'income_add', 'employee_edit', 'employee_delete'],
};

function LogEntry({ log }) {
  const [expanded, setExpanded] = useState(false);
  const cfg = ACTION_CONFIG[log.action] || { color: '#94a3b8', bg: 'rgba(148,163,184,0.08)', icon: FileText };
  const Icon = cfg.icon;
  const { title, subtitle, lines } = formatAction(log);
  const time = log.timestamp ? format(log.timestamp, 'h:mm a') : '';
  const hasDetails = lines?.length > 0;

  return (
    <div
      onClick={() => hasDetails && setExpanded(e => !e)}
      style={{
        padding: '10px 12px', borderRadius: 10, marginBottom: 6,
        background: expanded ? cfg.bg : 'transparent',
        border: expanded ? `1px solid ${cfg.color}15` : '1px solid transparent',
        cursor: hasDetails ? 'pointer' : 'default',
        transition: 'all 0.15s ease',
      }}
      onMouseEnter={e => { if (!expanded) e.currentTarget.style.background = 'rgba(255,255,255,0.02)'; }}
      onMouseLeave={e => { if (!expanded) e.currentTarget.style.background = 'transparent'; }}
    >
      {/* Minimized row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        {/* Color dot + icon */}
        <div style={{
          width: 32, height: 32, borderRadius: 8, flexShrink: 0,
          background: cfg.bg, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon size={14} color={cfg.color} />
        </div>

        {/* Content */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#e4e4e7', lineHeight: 1.4 }}>
              {title}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {hasDetails && (
                <ChevronDown size={12} color="rgba(255,255,255,0.3)" style={{
                  transform: expanded ? 'rotate(180deg)' : 'none', transition: '0.2s',
                }} />
              )}
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', whiteSpace: 'nowrap' }}>{time}</span>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
            {subtitle && (
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)' }}>{subtitle}</span>
            )}
            <span style={{ fontSize: 10, color: cfg.color, fontWeight: 500 }}>
              {log.displayName || log.email}
            </span>
          </div>
        </div>
      </div>

      {/* Expanded details */}
      {expanded && lines && lines.length > 0 && (
        <div style={{
          marginTop: 10, marginLeft: 42,
          padding: '8px 10px', borderRadius: 6,
          background: 'rgba(255,255,255,0.03)',
          borderLeft: `2px solid ${cfg.color}40`,
        }}>
          {lines.map((line, j) => (
            <div key={j} style={{
              fontSize: 11, color: 'rgba(255,255,255,0.55)',
              lineHeight: 1.7,
              padding: '1px 0',
            }}>
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ActivityLogPanel({ page, open, onClose }) {
  return open ? <OpenActivityLog key={page} page={page} onClose={onClose} /> : null;
}

function OpenActivityLog({ page, onClose }) {
  const [position, setPosition] = useState({ index: 0, cursors: [null] });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef(null);
  const list = useRef(null);
  const requestKey = `${position.index}:${attempt}`;
  const current = result?.key === requestKey ? result : null;
  const logs = current?.logs || [];
  const loading = !current;
  const cursor = position.cursors[position.index];

  useEffect(() => {
    let cancelled = false;
    readAuditPage({ actions: PAGE_ACTIONS[page] || [], pageSize: 100, cursor }).then(data => {
      if (!cancelled) { setResult({ ...data, key: requestKey }); list.current?.scrollTo({ top: 0 }); }
    }).catch(() => {
      if (!cancelled) setResult({ key: requestKey, logs: [], error: 'Could not load activity. Check your connection and retry.' });
    });
    return () => { cancelled = true; };
  }, [page, cursor, requestKey]);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const startClose = useCallback(() => {
    setClosing(true);
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(onClose, 200);
  }, [onClose]);
  useEffect(() => {
    function keyDown(event) { if (event.key === 'Escape') startClose(); }
    document.addEventListener('keydown', keyDown);
    return () => document.removeEventListener('keydown', keyDown);
  }, [startClose]);

  function older() {
    if (!current?.nextCursor || loading) return;
    setPosition(previous => ({ index: previous.index + 1, cursors: [...previous.cursors.slice(0, previous.index + 1), current.nextCursor] }));
  }
  function newer() { setPosition(previous => ({ ...previous, index: Math.max(0, previous.index - 1) })); }

  // Group logs by date
  const grouped = {};
  for (const log of logs) {
    const dateKey = log.timestamp ? format(log.timestamp, 'yyyy-MM-dd') : 'unknown';
    if (!grouped[dateKey]) grouped[dateKey] = { date: log.timestamp, items: [] };
    grouped[dateKey].items.push(log);
  }

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={startClose}
        style={{
          position: 'fixed', inset: 0, zIndex: 1000,
          background: 'rgba(0,0,0,0.6)',
          animation: closing ? 'fadeOut 0.2s ease forwards' : 'fadeIn 0.2s ease forwards',
        }}
      />

      {/* Panel */}
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0,
        width: 420, maxWidth: '92vw', zIndex: 1001,
        background: '#13151a', borderLeft: '1px solid rgba(255,255,255,0.06)',
        display: 'flex', flexDirection: 'column',
        animation: closing ? 'slideOutRight 0.2s ease forwards' : 'slideInRight 0.25s ease forwards',
        boxShadow: '-8px 0 48px rgba(0,0,0,0.5)',
      }}>
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 18px', borderBottom: '1px solid rgba(255,255,255,0.06)',
          flexShrink: 0, background: '#13151a',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Clock size={16} color="rgba(255,255,255,0.4)" />
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>Activity Log</div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginTop: 1 }}>
                {page.charAt(0).toUpperCase() + page.slice(1)} changes
              </div>
            </div>
          </div>
          <button onClick={startClose} aria-label="Close activity log"
            style={{
              background: 'rgba(255,255,255,0.05)', border: 'none', color: 'rgba(255,255,255,0.4)',
              cursor: 'pointer', padding: 6, borderRadius: 8, display: 'flex',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* List */}
        <div ref={list} style={{ flex: 1, overflow: 'auto', padding: '12px 14px 24px' }}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: 40, color: 'rgba(255,255,255,0.25)', fontSize: 13 }}>
              Loading...
            </div>
          ) : current.error ? (
            <div role="alert">{current.error} <button className="btn btn-ghost btn-sm" onClick={() => setAttempt(value => value + 1)}>Retry activity</button></div>
          ) : logs.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 48 }}>
              <div style={{ fontSize: 32, marginBottom: 8, opacity: 0.25 }}>📋</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.4)', marginBottom: 4 }}>
                {position.index ? 'No older activity' : 'No activity yet'}
              </div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.2)' }}>
                Changes made on this page will appear here.
              </div>
            </div>
          ) : (
            Object.entries(grouped).map(([dateKey, group]) => (
              <div key={dateKey} style={{ marginBottom: 14 }}>
                {/* Date header */}
                <div style={{
                  fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.3)',
                  textTransform: 'uppercase', letterSpacing: '0.08em',
                  padding: '2px 0 8px', marginBottom: 2,
                  position: 'sticky', top: 0, background: '#13151a', zIndex: 1,
                }}>
                  {formatDateLabel(group.date)}
                </div>

                {group.items.map((log, i) => (
                  <LogEntry key={log.id || i} log={log} />
                ))}
              </div>
            ))
          )}
        </div>
        <nav aria-label="Activity history pages" style={{ padding: '10px 14px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span role="status" style={{ fontSize: 11, color: 'var(--text-2)' }}>Page {position.index + 1} · {loading ? 'Loading…' : current.error ? 'Unavailable' : `${logs.length} events`}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-ghost btn-sm" disabled={loading || position.index === 0} onClick={newer}>Newer activity</button>
            <button className="btn btn-ghost btn-sm" disabled={loading || !current?.nextCursor} onClick={older}>Older activity</button>
          </div>
        </nav>
      </div>

      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); }
          to { transform: translateX(0); }
        }
        @keyframes slideOutRight {
          from { transform: translateX(0); }
          to { transform: translateX(100%); }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes fadeOut {
          from { opacity: 1; }
          to { opacity: 0; }
        }
      `}</style>
    </>
  );
}
