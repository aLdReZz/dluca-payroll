import React, { useState, useMemo, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import { format, parse, differenceInMinutes, eachDayOfInterval, getDaysInMonth, startOfWeek } from 'date-fns';
import { ChevronDown, ChevronRight, Clock, DollarSign, Users, TrendingUp, Shield, FileSpreadsheet, MoreVertical, Printer, Mail, Download, Upload, Eye, X, Plus, Calendar } from 'lucide-react';
import { useApp } from '../context/AppContext';
import DateRangePicker from '../components/DateRangePicker';
import { peso, parseSCManualCSV, getEmployeeDisplayName, getEmployeeMatchKey } from '../lib/utils';
import { parseTime as parseT2, LATE_THRESHOLD_MINUTES, calcDailyPaid, getTodayPH, computeSCDistribution } from '../lib/attendanceUtils';
import { openAllPayslips, downloadPayrollCSV, buildPayslipFullHtml } from '../lib/exportUtils';
import { auth } from '../lib/firebase';
import PayslipModal from '../components/PayslipModal';
import ActivityLogPanel from '../components/ActivityLogPanel';


function minsToHr(m) {
  if (!m || m <= 0) return '0h';
  const h = Math.floor(m / 60), min = m % 60;
  return min === 0 ? `${h}h` : `${h}h ${min}m`;
}

function calcLate(record, daySched) {
  if (!record?.inTime) return 0;
  if (!daySched || daySched.isOff || !daySched.in) return 0;
  const si = parseT2(daySched.in), ai = parseT2(record.inTime);
  if (!si || !ai) return 0;
  const diff = differenceInMinutes(ai, si);
  return diff > LATE_THRESHOLD_MINUTES ? diff : 0;
}

function getDailySC(transactions, dateStr) {
  let pool = 0;
  for (const tx of transactions) {
    if (tx.refunded || !tx.date) continue;
    try {
      if (format(parse(tx.date, 'd MMM yyyy', new Date()), 'yyyy-MM-dd') === dateStr)
        pool += tx.serviceAmount || 0;
    } catch {}
  }
  return pool;
}

// ─── Shared color tokens ──────────────────────────────────────────
const C = {
  bg:        '#0b0d13',
  surface:   '#131620',
  surface2:  '#1a1d28',
  surface3:  '#222632',
  border:    'rgba(255,255,255,0.06)',
  text1:     '#e8eaef',
  text2:     '#9ca3af',
  text3:     '#5b6270',
  accent:    '#c5a050',
  accentBg:  'rgba(197,160,80,0.1)',
  green:     '#34d399',
  greenBg:   'rgba(52,211,153,0.08)',
  red:       '#f87171',
  redBg:     'rgba(248,113,113,0.08)',
  yellow:    '#fbbf24',
  yellowBg:  'rgba(251,191,36,0.08)',
  radius:    14,
  radiusSm:  10,
};

// ─── Mini status pill ─────────────────────────────────────────────
function StatusPill({ status }) {
  const cfg = {
    PRESENT:    [C.green, C.greenBg],
    ABSENT:     [C.red, C.redBg],
    OFF:        [C.text3, 'rgba(255,255,255,0.04)'],
    INCOMPLETE: [C.yellow, C.yellowBg],
  };
  const [c, bg] = cfg[status] || cfg.OFF;
  return (
    <span style={{
      display: 'inline-block', background: bg, color: c,
      padding: '2px 8px', borderRadius: 20, fontSize: 9,
      fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em',
    }}>{status}</span>
  );
}

// ─── FAB menu ─────────────────────────────────────────────────────
function FAB({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'fixed', bottom: 100, right: 20, zIndex: 100 }}>
      {open && (
        <div style={{
          position: 'absolute', bottom: 60, right: 0,
          minWidth: 200, background: C.surface2, border: `1px solid ${C.border}`,
          borderRadius: C.radius, padding: 6,
          boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
          display: 'flex', flexDirection: 'column', gap: 2,
        }}>
          {items.map((item, i) => (
            <button key={i} onClick={() => { item.onClick(); setOpen(false); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                width: '100%', padding: '12px 14px', border: 'none', borderRadius: C.radiusSm,
                background: 'transparent', color: item.danger ? C.red : C.text1,
                fontSize: 13, fontWeight: 500, cursor: 'pointer', textAlign: 'left',
              }}
              onMouseEnter={e => e.currentTarget.style.background = C.surface3}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              {item.icon} {item.label}
            </button>
          ))}
        </div>
      )}
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          width: 52, height: 52, borderRadius: '50%',
          background: open ? C.surface2 : C.accent,
          border: 'none', color: open ? C.text2 : '#1a1a1a',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', boxShadow: '0 6px 24px rgba(0,0,0,0.4)',
          transition: 'transform 0.2s, background 0.2s',
          transform: open ? 'rotate(45deg)' : 'rotate(0deg)',
        }}
      >
        <Plus size={24} strokeWidth={2} />
      </button>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────
export default function PayrollTest() {
  const { employees, staffRecords, transactions, otApprovals, lateForgivenKeys, approveOT, rejectOT, forgiveLate, unforgiveLate, getWeekSchedule, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd, setSCDistribution } = useApp();

  const _now = new Date();
  const _d = _now.getDate();
  const _y = _now.getFullYear();
  const _m = _now.getMonth();
  const _defaultFrom = _d <= 15
    ? format(new Date(_y, _m, 1),  'yyyy-MM-dd')
    : format(new Date(_y, _m, 16), 'yyyy-MM-dd');
  const _defaultTo = _d <= 15
    ? format(new Date(_y, _m, 15), 'yyyy-MM-dd')
    : format(new Date(_y, _m, getDaysInMonth(new Date(_y, _m))), 'yyyy-MM-dd');

  const customStart = sharedDateStart || _defaultFrom;
  const customEnd   = sharedDateEnd   || _defaultTo;
  const [expandedEmp, setExpandedEmp] = useState(null);
  const [payslipModal, setPayslipModal] = useState(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [emailSending, setEmailSending] = useState(new Set());
  const [emailToast, setEmailToast] = useState(null);
  useEffect(() => {
    if (emailToast) { const t = setTimeout(() => setEmailToast(null), 5000); return () => clearTimeout(t); }
  }, [emailToast]);
  const [scManualMinutes, setScManualMinutes] = useState({});
  const [scCsvToast, setScCsvToast] = useState(null);
  const scCsvFileRef = useRef(null);
  useEffect(() => {
    if (scCsvToast) { const t = setTimeout(() => setScCsvToast(null), 5000); return () => clearTimeout(t); }
  }, [scCsvToast]);
  const todayPHStr = getTodayPH();

  const periodDays = useMemo(() => {
    if (!customStart || !customEnd) return [];
    try {
      const s = new Date(customStart + 'T00:00:00');
      const e = new Date(customEnd   + 'T00:00:00');
      return s <= e ? eachDayOfInterval({ start: s, end: e }) : [];
    } catch { return []; }
  }, [customStart, customEnd]);

  const periodLabel = customStart && customEnd
    ? `${format(new Date(customStart + 'T00:00:00'), 'MMM d')} – ${format(new Date(customEnd + 'T00:00:00'), 'MMM d, yyyy')}`
    : 'Select a date range';

  const scByDay = useMemo(() => {
    const map = {};
    for (const day of periodDays) {
      const ds = format(day, 'yyyy-MM-dd');
      map[ds] = getDailySC(transactions, ds);
    }
    return map;
  }, [periodDays, transactions]);

  const recordMap = useMemo(() => { const m = new Map(); for (const r of staffRecords) m.set(`${r.staff}_${r.inDate}`, r); return m; }, [staffRecords]);
  const recordsByDate = useMemo(() => { const m = new Map(); for (const r of staffRecords) { if (!m.has(r.inDate)) m.set(r.inDate, []); m.get(r.inDate).push(r); } return m; }, [staffRecords]);

  const scDistribution = useMemo(() => {
    return computeSCDistribution(scByDay, periodDays, employees, recordMap, getWeekSchedule, startOfWeek, scManualMinutes);
  }, [scByDay, periodDays, employees, recordMap, getWeekSchedule, scManualMinutes]);

  const scDistSentRef = useRef(null);
  useEffect(() => {
    const key = scDistribution.ghostTotals.total;
    if (scDistSentRef.current !== key) {
      scDistSentRef.current = key;
      setSCDistribution(scDistribution);
    }
  }, [scDistribution, setSCDistribution]);

  const empPayroll = useMemo(() => employees.map(emp => {
    let regMinsTotal = 0, otMinsTotal = 0, approvedOTMins = 0, pendingOTMins = 0;
    let lateMinsTotal = 0, appliedLateMins = 0, scTotal = 0;
    const days = [];
    for (const day of periodDays) {
      const nameKey = getEmployeeMatchKey(emp);
      const ds = format(day, 'yyyy-MM-dd');
      const dn = format(day, 'EEE');
      const weekStartStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const daySched = getWeekSchedule(emp, weekStartStr)?.[dn];
      const isOff = !daySched || daySched.isOff || !daySched.in;
      const rec = recordMap.get(`${nameKey}_${ds}`);
      const { paidMins: effectivePaid, otMins, schedMins: rawSched } = calcDailyPaid(rec, daySched);
      const reg = effectivePaid;
      const ot  = otMins;
      const schedMins = rawSched >= 300 ? rawSched - 60 : rawSched;
      const late = calcLate(rec, daySched);
      const otKey = `${nameKey}_${ds}`;
      const otStatus = ot > 0 ? (otApprovals[otKey] || 'pending') : null;
      const lateKey = `${nameKey}_${ds}`;
      const forgiven = lateForgivenKeys.includes(lateKey);
      const sc = scDistribution.employeeShares.get(emp.id)?.daily[ds] || 0;
      regMinsTotal += reg; otMinsTotal += ot;
      if (otStatus === 'approved') approvedOTMins += ot;
      if (otStatus === 'pending' && ot > 0) pendingOTMins += ot;
      lateMinsTotal += late;
      if (!forgiven) appliedLateMins += late;
      scTotal += sc;
      const status = !rec ? (isOff ? 'OFF' : ds > todayPHStr ? '—' : 'ABSENT') : rec.missingClockOut ? 'INCOMPLETE' : 'PRESENT';
      days.push({ ds, dn, date: format(day,'MMM d'), status, isOff, rec, paid: effectivePaid, reg, ot, otKey, otStatus, late, lateKey, forgiven, appLate: forgiven ? 0 : late, sc });
    }
    const r = emp.rate || 0;
    const regPay = (regMinsTotal / 60) * r;
    const otPay  = (approvedOTMins / 60) * r * 1.25;
    const lateDed = (appliedLateMins / 60) * r;
    const periodAdj = (emp.adjustments || []).filter(a => a.date >= customStart && a.date <= customEnd);
    const adjIncome = periodAdj.filter(a => a.type === 'income').reduce((s,a) => s+a.amount, 0);
    const adjDed    = periodAdj.filter(a => a.type === 'deduction').reduce((s,a) => s+a.amount, 0);
    const adjNet    = adjIncome - adjDed;
    const payDate = (() => {
      try {
        const end = new Date(customEnd + 'T00:00:00');
        if (end.getDate() <= 15) {
          end.setDate(20);
        } else {
          end.setMonth(end.getMonth() + 1, 5);
        }
        return end.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
      } catch { return ''; }
    })();
    return { emp, days, regMinsTotal, otMinsTotal, approvedOTMins, pendingOTMins, lateMinsTotal, appliedLateMins, scTotal, regPay, otPay, lateDed, adjIncome, adjDed, adjNet, periodAdj, netSalary: regPay + otPay + adjNet, payDate };
  }), [employees, staffRecords, recordMap, periodDays, otApprovals, lateForgivenKeys, scDistribution, customStart, customEnd]);

  const totals = useMemo(() => empPayroll.reduce((acc, ep) => ({
    regPay: acc.regPay + ep.regPay, otPay: acc.otPay + ep.otPay,
    lateDed: acc.lateDed + ep.lateDed, netSalary: acc.netSalary + ep.netSalary,
    scTotal: acc.scTotal + ep.scTotal, adjIncome: acc.adjIncome + ep.adjIncome,
    adjDed: acc.adjDed + ep.adjDed, pendingOT: acc.pendingOT + ep.pendingOTMins,
  }), { regPay: 0, otPay: 0, lateDed: 0, netSalary: 0, scTotal: 0, adjIncome: 0, adjDed: 0, pendingOT: 0 }), [empPayroll]);

  const ghostSC   = scDistribution.ghostTotals.total;
  const ghostSC1  = ghostSC * 0.45;
  const ghostSC2  = ghostSC * 0.45;
  const ghostSC3  = ghostSC * 0.10;

  const FUNC_URL = 'https://us-central1-dluca-v2.cloudfunctions.net/sendPayslip';
  const MONEY_EMOJIS = ['💰','💵','💸','🤑','🪙','💲','💳'];
  const randomMoneyEmoji = () => MONEY_EMOJIS[Math.floor(Math.random() * MONEY_EMOJIS.length)];

  const sendEmail = async (ep) => {
    if (!ep.emp.email) {
      setEmailToast({ text: `${getEmployeeDisplayName(ep.emp)} has no email address set.`, type: 'error' });
      return;
    }
    setEmailSending(prev => new Set(prev).add(ep.emp.id));
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Not signed in');
      const token = await user.getIdToken();
      const html = buildPayslipFullHtml(ep, periodLabel);
      const resp = await fetch(FUNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ to: ep.emp.email, subject: `D'Luca Payroll ${randomMoneyEmoji()} – Payslip – ${getEmployeeDisplayName(ep.emp)} – ${periodLabel}`, html, employeeName: getEmployeeDisplayName(ep.emp), periodLabel }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || `Server error (${resp.status})`);
      }
      setEmailToast({ text: `Payslip sent to ${getEmployeeDisplayName(ep.emp)}`, type: 'success' });
    } catch (err) {
      setEmailToast({ text: `Failed to send to ${getEmployeeDisplayName(ep.emp)}: ${err.message}`, type: 'error' });
    } finally {
      setEmailSending(prev => { const next = new Set(prev); next.delete(ep.emp.id); return next; });
    }
  };

  const sendAllEmails = async () => {
    const withEmail = empPayroll.filter(ep => ep.emp.email && (ep.regMinsTotal > 0 || ep.scTotal > 0));
    const withoutEmail = empPayroll.filter(ep => !ep.emp.email && (ep.regMinsTotal > 0 || ep.scTotal > 0));
    if (withEmail.length === 0) {
      setEmailToast({ text: 'No employees with email addresses to send to.', type: 'error' });
      return;
    }
    const ids = withEmail.map(ep => ep.emp.id);
    setEmailSending(new Set(ids));
    const user = auth.currentUser;
    if (!user) { setEmailSending(new Set()); return; }
    const token = await user.getIdToken();
    let sent = 0, failed = 0;
    for (const ep of withEmail) {
      try {
        const html = buildPayslipFullHtml(ep, periodLabel);
        const resp = await fetch(FUNC_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ to: ep.emp.email, subject: `D'Luca Payroll ${randomMoneyEmoji()} – Payslip – ${getEmployeeDisplayName(ep.emp)} – ${periodLabel}`, html, employeeName: getEmployeeDisplayName(ep.emp), periodLabel }),
        });
        if (!resp.ok) throw new Error('Request failed');
        sent++;
      } catch { failed++; }
    }
    setEmailSending(new Set());
    let msg = `Sent ${sent} payslip${sent !== 1 ? 's' : ''}`;
    if (failed > 0) msg += `, ${failed} failed`;
    if (withoutEmail.length > 0) msg += `. Skipped ${withoutEmail.length} without email.`;
    setEmailToast({ text: msg, type: failed > 0 || withoutEmail.length > 0 ? 'warn' : 'success' });
  };

  const fabItems = [
    { label: 'Print All', icon: <Printer size={16} />, onClick: () => openAllPayslips(empPayroll, periodLabel) },
    { label: emailSending.size > 0 ? 'Sending...' : 'Email All', icon: <Mail size={16} />, onClick: sendAllEmails },
    { label: 'Export CSV', icon: <Download size={16} />, onClick: () => downloadPayrollCSV(empPayroll, periodLabel) },
    { label: 'Upload SC Minutes', icon: <Upload size={16} />, onClick: () => scCsvFileRef.current?.click() },
    ...(Object.keys(scManualMinutes).length > 0
      ? [{ label: 'Clear SC Minutes', icon: <X size={16} />, onClick: () => { setScManualMinutes({}); setScCsvToast({ text: 'Manual SC minutes cleared', type: 'success' }); }, danger: true }]
      : []),
    { label: 'Activity Log', icon: <Eye size={16} />, onClick: () => setActivityOpen(true) },
  ];

  const hasData = empPayroll.some(ep => ep.regMinsTotal > 0 || ep.scTotal > 0);

  return (
    <div style={{
      background: C.bg, minHeight: '100vh',
      fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
      paddingBottom: 120,
    }}>
      {/* ── Header ─────────────────────────────────────────────── */}
      <div style={{
        padding: '20px 16px 12px',
        position: 'sticky', top: 0, zIndex: 50,
        background: C.bg,
        borderBottom: `1px solid ${C.border}`,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: C.text1, letterSpacing: '-0.02em' }}>
              Payroll Page Test
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: C.text2 }}>{periodLabel}</p>
          </div>
          <button
            onClick={() => setActivityOpen(true)}
            style={{
              width: 38, height: 38, borderRadius: C.radiusSm,
              background: C.surface2, border: `1px solid ${C.border}`,
              color: C.text2, display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Clock size={16} />
          </button>
        </div>

        {/* Date picker + pay date */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <DateRangePicker value="custom" customOnly={true} customStart={customStart} customEnd={customEnd}
            onChange={(key, cs, ce) => { if (cs) setSharedDateStart(cs); if (ce) setSharedDateEnd(ce); }} />
          {empPayroll[0]?.payDate && (
            <span style={{
              fontSize: 11, color: C.accent, fontWeight: 600,
              background: C.accentBg, padding: '4px 10px', borderRadius: 20,
            }}>
              Pay by {empPayroll[0].payDate}
            </span>
          )}
        </div>

        {/* Hidden CSV input */}
        <input type="file" accept=".csv" style={{ display: 'none' }}
          ref={scCsvFileRef}
          onChange={e => {
            const file = e.target.files[0];
            if (!file) return;
            Papa.parse(file, {
              header: true, skipEmptyLines: true,
              complete: (results) => {
                const { manualMinutes, errors } = parseSCManualCSV(results.data);
                setScManualMinutes(manualMinutes);
                if (errors.length) {
                  setScCsvToast({ text: `Imported with ${errors.length} issues: ${errors.slice(0, 3).join('; ')}`, type: 'warn' });
                } else {
                  setScCsvToast({ text: `SC minutes imported for ${Object.keys(manualMinutes).length} days`, type: 'success' });
                }
              },
              error: (err) => setScCsvToast({ text: err.message, type: 'error' }),
            });
            e.target.value = '';
          }}
        />
      </div>

      <ActivityLogPanel page="payroll" open={activityOpen} onClose={() => setActivityOpen(false)} />

      {/* ── Summary chips (horizontal scroll) ──────────────────── */}
      <div style={{
        padding: '12px 0',
        margin: '0 16px',
        overflowX: 'auto',
        WebkitOverflowScrolling: 'touch',
        display: 'flex', gap: 8,
        scrollbarWidth: 'none',
      }}>
        {[
          { label: 'Regular Pay', val: peso(totals.regPay), icon: DollarSign, color: C.accent, bg: C.accentBg },
          { label: 'OT Pay', val: peso(totals.otPay), icon: TrendingUp, color: C.green, bg: C.greenBg, sub: totals.pendingOT > 0 ? `${minsToHr(totals.pendingOT)} pending` : null },
          { label: 'Late Ded', val: '-' + peso(totals.lateDed), icon: Clock, color: C.red, bg: C.redBg },
          { label: 'SC Share', val: peso(totals.scTotal), icon: Users, color: C.green, bg: C.greenBg },
          { label: 'Ghost SC', val: peso(ghostSC), icon: Shield, color: C.text2, bg: C.surface3 },
          { label: 'Net Pay', val: peso(totals.netSalary), icon: DollarSign, color: C.accent, bg: C.accentBg },
        ].map(({ label, val, icon: Icon, color, bg, sub }) => (
          <div key={label} style={{
            flexShrink: 0,
            display: 'flex', flexDirection: 'column', gap: 2,
            padding: '10px 14px',
            background: bg,
            borderRadius: C.radiusSm,
            border: `1px solid ${C.border}`,
            minWidth: 90,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon size={12} style={{ color }} />
              <span style={{ fontSize: 9, fontWeight: 700, color: C.text3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</span>
            </div>
            <span style={{ fontSize: 16, fontWeight: 800, color, lineHeight: 1.2 }}>{val}</span>
            {sub && <span style={{ fontSize: 9, color: C.text3, marginTop: 2 }}>{sub}</span>}
          </div>
        ))}
      </div>

      {/* ── Ghost breakdown (collapsible) ──────────────────────── */}
      {ghostSC > 0 && (
        <div style={{
          margin: '0 16px 8px',
          padding: '10px 14px',
          background: C.surface,
          borderRadius: C.radiusSm,
          border: `1px solid ${C.border}`,
          display: 'flex', gap: 16, justifyContent: 'space-around',
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 9, color: C.text3, fontWeight: 600, textTransform: 'uppercase' }}>Ghost 1</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text2 }}>{peso(ghostSC1)}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 9, color: C.text3, fontWeight: 600, textTransform: 'uppercase' }}>Ghost 2</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text2 }}>{peso(ghostSC2)}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 9, color: C.text3, fontWeight: 600, textTransform: 'uppercase' }}>Ghost 3</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text2 }}>{peso(ghostSC3)}</div>
          </div>
        </div>
      )}

      {/* ── Employee cards ─────────────────────────────────────── */}
      <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {empPayroll.map(ep => {
          const isExpanded = expandedEmp === ep.emp.id;
          const active = ep.regMinsTotal > 0 || ep.scTotal > 0;

          return (
            <div key={ep.emp.id} style={{
              background: C.surface,
              borderRadius: C.radius,
              border: `1px solid ${isExpanded ? C.accent : C.border}`,
              overflow: 'hidden',
              transition: 'border-color 0.2s',
              opacity: active ? 1 : 0.45,
            }}>
              {/* ── Card header (always visible) ────────────────── */}
              <button
                onClick={() => setExpandedEmp(isExpanded ? null : ep.emp.id)}
                style={{
                  width: '100%', padding: '14px',
                  background: 'transparent', border: 'none',
                  display: 'flex', alignItems: 'center', gap: 10,
                  cursor: 'pointer', textAlign: 'left', color: C.text1,
                }}
              >
                {/* Avatar */}
                <div style={{
                  width: 42, height: 42, borderRadius: '50%',
                  background: active ? C.accentBg : C.surface3,
                  border: `2px solid ${active ? C.accent : C.border}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 16, fontWeight: 800, color: active ? C.accent : C.text3,
                  flexShrink: 0,
                }}>
                  {getEmployeeDisplayName(ep.emp)[0]}
                </div>

                {/* Name + Role */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: C.text1 }}>
                    {getEmployeeDisplayName(ep.emp)}
                  </div>
                  <div style={{ fontSize: 11, color: C.text2 }}>
                    {ep.emp.role} · ₱{ep.emp.rate}/hr
                  </div>
                </div>

                {/* Net salary */}
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 10, color: C.text3, fontWeight: 600, textTransform: 'uppercase' }}>Net</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: C.accent }}>
                    {peso(ep.netSalary)}
                  </div>
                </div>

                {/* Chevron */}
                <div style={{ color: C.text3, flexShrink: 0 }}>
                  {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </div>
              </button>

              {/* ── Quick stats row (always visible) ────────────── */}
              <div style={{
                display: 'flex', gap: 4, padding: '0 14px 12px',
                overflowX: 'auto', scrollbarWidth: 'none',
              }}>
                {[
                  { label: 'Paid', val: minsToHr(ep.regMinsTotal + ep.approvedOTMins), color: C.text1 },
                  { label: 'OT', val: ep.approvedOTMins > 0 ? minsToHr(ep.approvedOTMins) : '—', color: ep.approvedOTMins > 0 ? C.green : C.text3 },
                  { label: 'Late', val: ep.lateMinsTotal > 0 ? `${ep.lateMinsTotal}m` : '—', color: ep.lateMinsTotal > 0 ? C.red : C.text3 },
                  { label: 'SC', val: ep.scTotal > 0 ? peso(ep.scTotal) : '—', color: ep.scTotal > 0 ? C.green : C.text3 },
                ].map(({ label, val, color }) => (
                  <div key={label} style={{
                    flex: '1 1 0',
                    textAlign: 'center',
                    padding: '6px 4px',
                    background: C.surface2,
                    borderRadius: 8,
                  }}>
                    <div style={{ fontSize: 9, color: C.text3, fontWeight: 600, textTransform: 'uppercase', marginBottom: 1 }}>{label}</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color }}>{val}</div>
                  </div>
                ))}
              </div>

              {/* ── Expanded day-by-day ─────────────────────────── */}
              {isExpanded && (
                <div style={{
                  borderTop: `1px solid ${C.border}`,
                  background: C.surface2,
                  padding: '10px 12px 12px',
                }}>
                  {/* Day-by-day header */}
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 4,
                    padding: '0 4px 8px',
                    fontSize: 9, fontWeight: 700, color: C.text3,
                    textTransform: 'uppercase', letterSpacing: '0.05em',
                  }}>
                    <span style={{ flex: 2 }}>Date</span>
                    <span style={{ flex: 1, textAlign: 'center' }}>Status</span>
                    <span style={{ flex: 1, textAlign: 'center' }}>Paid</span>
                    <span style={{ flex: 1, textAlign: 'center' }}>OT</span>
                    <span style={{ flex: 1, textAlign: 'center' }}>Late</span>
                    <span style={{ flex: 1, textAlign: 'right' }}>SC</span>
                  </div>

                  {ep.days.map(d => {
                    const regPay = (d.reg / 60) * (ep.emp.rate || 0);
                    const otPay = d.otStatus === 'approved' ? (d.ot / 60) * (ep.emp.rate || 0) * 1.25 : 0;
                    const lateDed = !d.forgiven ? (d.appLate / 60) * (ep.emp.rate || 0) : 0;
                    const total = regPay + otPay;
                    const scSkipped = (ep.emp.scEnabled === false || (ep.emp.scStartDate && d.ds < ep.emp.scStartDate));
                    const poolToday = scByDay[d.ds] || 0;

                    return (
                      <div key={d.ds} style={{
                        display: 'flex', alignItems: 'center', gap: 4,
                        padding: '8px 4px',
                        borderBottom: `1px solid rgba(255,255,255,0.03)`,
                        fontSize: 11,
                      }}>
                        <div style={{ flex: 2 }}>
                          <span style={{ fontWeight: 700, color: C.text1 }}>{d.date}</span>
                          <span style={{ marginLeft: 6, fontSize: 10, color: C.text3 }}>{d.dn}</span>
                        </div>
                        <span style={{ flex: 1, textAlign: 'center' }}><StatusPill status={d.status} /></span>
                        <span style={{ flex: 1, textAlign: 'center', color: d.reg > 0 ? C.text1 : C.text3, fontWeight: 600 }}>
                          {d.reg > 0 ? minsToHr(d.reg) : '—'}
                        </span>
                        <span style={{ flex: 1, textAlign: 'center', color: d.ot > 0 && d.otStatus === 'approved' ? C.green : C.text3, fontWeight: 600 }}>
                          {d.ot > 0 && d.otStatus === 'approved' ? minsToHr(d.ot) : '—'}
                        </span>
                        <span style={{ flex: 1, textAlign: 'center', color: d.late > 0 ? C.red : C.text3, fontWeight: 600 }}>
                          {d.late > 0 ? `${d.late}m` : '—'}
                        </span>
                        <span style={{ flex: 1, textAlign: 'right', color: d.sc > 0 ? C.green : C.text3, fontWeight: 600 }}>
                          {d.sc > 0 ? peso(d.sc) : scSkipped && poolToday > 0 ? '⊘' : '—'}
                        </span>
                      </div>
                    );
                  })}

                  {/* Employee totals + actions */}
                  <div style={{
                    marginTop: 8,
                    padding: '12px',
                    background: C.surface,
                    borderRadius: C.radiusSm,
                    border: `1px solid ${C.border}`,
                  }}>
                    <div style={{
                      display: 'grid', gridTemplateColumns: '1fr 1fr',
                      gap: '6px 12px', marginBottom: 10,
                    }}>
                      <div>
                        <span style={{ fontSize: 9, color: C.text3, textTransform: 'uppercase', fontWeight: 600 }}>Reg Pay</span>
                        <span style={{ float: 'right', fontSize: 13, fontWeight: 700, color: C.text1 }}>{peso(ep.regPay)}</span>
                      </div>
                      <div>
                        <span style={{ fontSize: 9, color: C.text3, textTransform: 'uppercase', fontWeight: 600 }}>OT Pay</span>
                        <span style={{ float: 'right', fontSize: 13, fontWeight: 700, color: C.green }}>{ep.otPay > 0 ? peso(ep.otPay) : '—'}</span>
                      </div>
                      <div>
                        <span style={{ fontSize: 9, color: C.text3, textTransform: 'uppercase', fontWeight: 600 }}>Late Ded</span>
                        <span style={{ float: 'right', fontSize: 13, fontWeight: 700, color: C.red }}>{ep.lateDed > 0 ? '-' + peso(ep.lateDed) : '—'}</span>
                      </div>
                      <div>
                        <span style={{ fontSize: 9, color: C.text3, textTransform: 'uppercase', fontWeight: 600 }}>SC Share</span>
                        <span style={{ float: 'right', fontSize: 13, fontWeight: 700, color: C.green }}>{ep.scTotal > 0 ? peso(ep.scTotal) : '—'}</span>
                      </div>
                      {ep.adjIncome > 0 && (
                        <div>
                          <span style={{ fontSize: 9, color: C.text3, textTransform: 'uppercase', fontWeight: 600 }}>+Income</span>
                          <span style={{ float: 'right', fontSize: 13, fontWeight: 700, color: C.green }}>{peso(ep.adjIncome)}</span>
                        </div>
                      )}
                      {ep.adjDed > 0 && (
                        <div>
                          <span style={{ fontSize: 9, color: C.text3, textTransform: 'uppercase', fontWeight: 600 }}>-Deduct</span>
                          <span style={{ float: 'right', fontSize: 13, fontWeight: 700, color: C.red }}>{'-' + peso(ep.adjDed)}</span>
                        </div>
                      )}
                      <div style={{ gridColumn: '1 / -1', borderTop: `1px solid ${C.border}`, paddingTop: 6, marginTop: 2 }}>
                        <span style={{ fontSize: 10, color: C.text3, textTransform: 'uppercase', fontWeight: 700 }}>Net Salary</span>
                        <span style={{ float: 'right', fontSize: 15, fontWeight: 800, color: C.accent }}>{peso(ep.netSalary)}</span>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={() => setPayslipModal({ ep, periodLabel })} style={{
                        flex: 1, padding: '10px 0',
                        background: C.accent, border: 'none', borderRadius: C.radiusSm,
                        color: '#1a1a1a', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                      }}>
                        🧾 Payslip
                      </button>
                      <button onClick={() => sendEmail(ep)} disabled={emailSending.has(ep.emp.id)} style={{
                        flex: 1, padding: '10px 0',
                        background: emailSending.has(ep.emp.id) ? C.surface3 : C.green,
                        border: 'none', borderRadius: C.radiusSm,
                        color: '#fff', fontSize: 12, fontWeight: 700,
                        cursor: emailSending.has(ep.emp.id) ? 'default' : 'pointer',
                      }}>
                        ✉️ {emailSending.has(ep.emp.id) ? 'Sending...' : 'Email'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* ── Empty state ──────────────────────────────────────── */}
        {!hasData && (
          <div style={{
            textAlign: 'center', padding: '48px 24px',
            background: C.surface, borderRadius: C.radius,
            border: `1px solid ${C.border}`,
          }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: C.text1, marginBottom: 6 }}>
              No attendance data for this period
            </div>
            <div style={{ fontSize: 13, color: C.text2 }}>
              Upload a Staff CSV on the Attendance page to populate payroll.
            </div>
          </div>
        )}
      </div>

      {/* ── Sticky bottom bar ──────────────────────────────────── */}
      {hasData && (
        <div style={{
          position: 'fixed', bottom: 64, left: 0, right: 0, zIndex: 90,
          padding: '10px 16px',
          background: 'rgba(19,22,32,0.95)',
          backdropFilter: 'blur(12px)',
          borderTop: `1px solid ${C.border}`,
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 9, color: C.text3, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Grand Total
            </div>
            <div style={{ fontSize: 14, fontWeight: 800, color: C.accent }}>
              {peso(totals.netSalary)}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 16, fontSize: 11 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: C.text3, fontSize: 9, marginBottom: 1 }}>Reg</div>
              <div style={{ fontWeight: 700, color: C.text1 }}>{peso(totals.regPay)}</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: C.text3, fontSize: 9, marginBottom: 1 }}>OT</div>
              <div style={{ fontWeight: 700, color: C.green }}>{peso(totals.otPay)}</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: C.text3, fontSize: 9, marginBottom: 1 }}>Ded</div>
              <div style={{ fontWeight: 700, color: C.red }}>−{peso(totals.lateDed)}</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ color: C.text3, fontSize: 9, marginBottom: 1 }}>SC</div>
              <div style={{ fontWeight: 700, color: C.green }}>{peso(totals.scTotal)}</div>
            </div>
          </div>
        </div>
      )}

      {/* ── FAB ────────────────────────────────────────────────── */}
      <FAB items={fabItems} />

      {/* ── Modals & Toasts ────────────────────────────────────── */}
      {payslipModal && (
        <PayslipModal
          ep={payslipModal.ep}
          periodLabel={payslipModal.periodLabel}
          onClose={() => setPayslipModal(null)}
        />
      )}

      {emailToast && (
        <div style={{
          position: 'fixed', bottom: 140, left: 16, right: 16, zIndex: 9999,
          padding: '12px 16px', borderRadius: C.radiusSm,
          background: emailToast.type === 'success' ? C.green : emailToast.type === 'error' ? C.red : C.yellow,
          color: '#fff', fontSize: 13, fontWeight: 600,
          boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
          cursor: 'pointer', textAlign: 'center',
        }} onClick={() => setEmailToast(null)}>
          {emailToast.text}
        </div>
      )}

      {scCsvToast && (
        <div style={{
          position: 'fixed', bottom: 140, left: 16, right: 16, zIndex: 9999,
          padding: '12px 16px', borderRadius: C.radiusSm,
          background: scCsvToast.type === 'success' ? C.green : scCsvToast.type === 'error' ? C.red : C.yellow,
          color: '#fff', fontSize: 13, fontWeight: 600,
          boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
          cursor: 'pointer', textAlign: 'center',
        }} onClick={() => setScCsvToast(null)}>
          {scCsvToast.text}
        </div>
      )}
    </div>
  );
}
