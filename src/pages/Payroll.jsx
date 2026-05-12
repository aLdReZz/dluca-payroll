import React, { useState, useMemo, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import { format, parse, differenceInMinutes, eachDayOfInterval, getDaysInMonth, startOfWeek } from 'date-fns';
import { ChevronDown, ChevronRight, Check, X, AlertCircle, Clock, DollarSign, Users, TrendingUp, Shield, FileSpreadsheet, MoreVertical, Printer, Mail, Download, Upload, Eye } from 'lucide-react';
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

function StatusBadge({ status }) {
  const cfg = { PRESENT: ['var(--green)', 'rgba(52,211,153,0.1)'], ABSENT: ['var(--red)', 'rgba(248,113,113,0.1)'], OFF: ['var(--text-3)', 'rgba(255,255,255,0.05)'], INCOMPLETE: ['var(--yellow)', 'rgba(251,191,36,0.1)'] };
  const [c, bg] = cfg[status] || cfg.OFF;
  return <span style={{ background: bg, color: c, padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700 }}>{status}</span>;
}

function MoreMenu({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn btn-ghost btn-sm" onClick={() => setOpen(o => !o)} style={{ padding: '6px 8px' }}>
        <MoreVertical size={16} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: 0, zIndex: 50,
          minWidth: 180, background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius)', padding: 4, boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
        }}>
          {items.map((item, i) => (
            <button key={i} onClick={() => { item.onClick(); setOpen(false); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%',
                padding: '8px 12px', border: 'none', borderRadius: 6,
                background: 'transparent', color: item.danger ? 'var(--red)' : 'var(--text-1)',
                fontSize: 12, fontWeight: 500, cursor: 'pointer', textAlign: 'left',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              {item.icon} {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SummaryChip({ label, value, color, icon: Icon }) {
  return (
    <div style={{
      flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8,
      padding: '8px 14px', background: 'var(--surface-2)', borderRadius: 'var(--radius)',
      border: '1px solid var(--border)',
    }}>
      {Icon && <Icon size={14} style={{ color }} />}
      <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</span>
      <span style={{ fontSize: 16, fontWeight: 800, color }}>{value}</span>
    </div>
  );
}

export default function Payroll() {
  const { employees, staffRecords, transactions, otApprovals, lateForgivenKeys, approveOT, rejectOT, forgiveLate, unforgiveLate, getWeekSchedule, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd, setSCDistribution } = useApp();
  // Default to current semi-monthly period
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

  // O(1) lookup maps
  const recordMap = useMemo(() => { const m = new Map(); for (const r of staffRecords) m.set(`${r.staff}_${r.inDate}`, r); return m; }, [staffRecords]);
  const recordsByDate = useMemo(() => { const m = new Map(); for (const r of staffRecords) { if (!m.has(r.inDate)) m.set(r.inDate, []); m.get(r.inDate).push(r); } return m; }, [staffRecords]);

  // SC distribution (60/40 ghost/employee split)
  const scDistribution = useMemo(() => {
    return computeSCDistribution(scByDay, periodDays, employees, recordMap, getWeekSchedule, startOfWeek, scManualMinutes);
  }, [scByDay, periodDays, employees, recordMap, getWeekSchedule, scManualMinutes]);

  // Sync SC distribution to context so other components (e.g. Employee Profile) can reuse it.
  // Use a ref guard to avoid infinite re-renders from unstable getWeekSchedule reference.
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
      console.log('[Payroll] Sending payslip email to', ep.emp.email, 'via', FUNC_URL);
      const resp = await fetch(FUNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ to: ep.emp.email, subject: `D'Luca Payroll ${randomMoneyEmoji()} – Payslip – ${getEmployeeDisplayName(ep.emp)} – ${periodLabel}`, html, employeeName: ep.emp.name, periodLabel }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        console.error('[Payroll] sendPayslip failed:', resp.status, data);
        throw new Error(data.error || `Server error (${resp.status})`);
      }
      const result = await resp.json();
      console.log('[Payroll] sendPayslip success:', result);
      setEmailToast({ text: `Payslip sent to ${getEmployeeDisplayName(ep.emp)}`, type: 'success' });
    } catch (err) {
      console.error('[Payroll] sendEmail error:', err);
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

  const moreItems = [
    { label: 'Print All Payslips', icon: <Printer size={14} />, onClick: () => openAllPayslips(empPayroll, periodLabel) },
    { label: emailSending.size > 0 ? 'Sending...' : 'Email All', icon: <Mail size={14} />, onClick: sendAllEmails },
    { label: 'Export CSV', icon: <Download size={14} />, onClick: () => downloadPayrollCSV(empPayroll, periodLabel) },
    { label: 'Upload SC Minutes', icon: <Upload size={14} />, onClick: () => scCsvFileRef.current?.click() },
    ...(Object.keys(scManualMinutes).length > 0
      ? [{ label: 'Clear SC Minutes', icon: <X size={14} />, onClick: () => { setScManualMinutes({}); setScCsvToast({ text: 'Manual SC minutes cleared', type: 'success' }); }, danger: true }]
      : []),
    { label: 'Activity Log', icon: <Eye size={14} />, onClick: () => setActivityOpen(true) },
  ];

  return (
    <div className="fade-in">
      {/* Header */}
      <div className="page-header" style={{ flexWrap: 'wrap', gap: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="page-title">Payroll</div>
          <div className="page-subtitle">{periodLabel}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div className="desktop-only" style={{ display: 'flex', gap: 4 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => openAllPayslips(empPayroll, periodLabel)}>
              <Printer size={13} /> Print All
            </button>
            <button className="btn btn-ghost btn-sm" onClick={sendAllEmails} disabled={emailSending.size > 0}>
              <Mail size={13} /> {emailSending.size > 0 ? 'Sending...' : 'Email All'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => downloadPayrollCSV(empPayroll, periodLabel)}>
              <Download size={13} /> Export CSV
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => scCsvFileRef.current?.click()}>
              <FileSpreadsheet size={13} /> SC Minutes
            </button>
            {Object.keys(scManualMinutes).length > 0 && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setScManualMinutes({}); setScCsvToast({ text: 'Manual SC minutes cleared', type: 'success' }); }} style={{ color: 'var(--red)' }}>
                <X size={13} /> Clear SC
              </button>
            )}
            <button className="btn btn-ghost btn-sm" onClick={() => setActivityOpen(true)}>
              <Clock size={13} /> Activity
            </button>
          </div>
          <DateRangePicker value="custom" customOnly={true} customStart={customStart} customEnd={customEnd}
            onChange={(key, cs, ce) => { if (cs) setSharedDateStart(cs); if (ce) setSharedDateEnd(ce); }} />
          <div className="mobile-only">
            <MoreMenu items={moreItems} />
          </div>
        </div>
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

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Summary cards — desktop */}
        <div className="desktop-only metric-grid">
          {[
            { label: 'Regular Pay', val: peso(totals.regPay), icon: DollarSign, c: 'var(--accent)', cl: 'var(--accent-light)' },
            { label: 'OT Pay', val: peso(totals.otPay), icon: TrendingUp, c: 'var(--green)', cl: 'rgba(52,211,153,0.1)', sub: totals.pendingOT > 0 ? `+${minsToHr(totals.pendingOT)} pending` : null },
            { label: 'Late Deductions', val: `−${peso(totals.lateDed)}`, icon: Clock, c: 'var(--red)', cl: 'rgba(248,113,113,0.1)' },
            { label: 'Employee SC', val: peso(totals.scTotal), icon: Users, c: 'var(--green)', cl: 'rgba(52,211,153,0.1)', sub: '40% employee share' },
            { label: 'Ghost Share', val: peso(ghostSC), icon: Shield, c: 'var(--text-2)', cl: 'rgba(255,255,255,0.06)', sub: '60% of pool', ghost1: ghostSC1, ghost2: ghostSC2, ghost3: ghostSC3 },
            { label: 'Total Net Salary', val: peso(totals.netSalary), icon: DollarSign, c: 'var(--accent)', cl: 'var(--accent-light)', sub: 'Excl. SC' },
          ].map(({ label, val, icon: Icon, c, cl, sub, ghost1, ghost2, ghost3 }) => (
            <div key={label} className="metric-card fade-in" style={{ position: 'relative' }}>
              <div className="metric-header"><span className="metric-label">{label}</span><div className="metric-icon" style={{ background: cl, color: c }}><Icon size={15} /></div></div>
              <div className="metric-value" style={{ color: c }}>{val}</div>
              {sub && <div className="metric-sub" style={{ color: c === 'var(--red)' ? 'var(--red)' : 'var(--text-3)' }}>{sub}</div>}
              {ghost1 !== undefined && (
                <div className="ghost-tooltip">
                  <div className="ghost-tooltip-row"><span>Ghost 1</span><span>{peso(ghost1)}</span></div>
                  <div className="ghost-tooltip-row"><span>Ghost 2</span><span>{peso(ghost2)}</span></div>
                  <div className="ghost-tooltip-row"><span>Ghost 3</span><span>{peso(ghost3)}</span></div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Summary chips — mobile */}
        <div className="mobile-only" style={{
          display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4,
          WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none',
        }}>
          <SummaryChip label="Reg Pay" value={peso(totals.regPay)} color="var(--accent)" icon={DollarSign} />
          <SummaryChip label="OT" value={peso(totals.otPay)} color="var(--green)" icon={TrendingUp} />
          <SummaryChip label="Late" value={`−${peso(totals.lateDed)}`} color="var(--red)" icon={Clock} />
          <SummaryChip label="SC Share" value={peso(totals.scTotal)} color="var(--green)" icon={Users} />
          <SummaryChip label="Ghost" value={peso(ghostSC)} color="var(--text-2)" icon={Shield} />
          <SummaryChip label="Net" value={peso(totals.netSalary)} color="var(--accent)" icon={DollarSign} />
        </div>

        {/* Employee cards — mobile */}
        <div className="mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {empPayroll.map(ep => {
            const isExpanded = expandedEmp === ep.emp.id;
            const paidHrs = ep.regMinsTotal + ep.approvedOTMins;
            return (
            <div key={ep.emp.id} style={{
              background: 'var(--surface)', borderRadius: 'var(--radius)',
              border: isExpanded ? '1px solid var(--border-hover)' : '1px solid var(--border)',
              overflow: 'hidden', transition: 'border-color 0.15s',
            }}>
              {/* Card summary — tap targets full card */}
              <div
                onClick={() => setExpandedEmp(isExpanded ? null : ep.emp.id)}
                style={{ cursor: 'pointer', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10 }}
              >
                <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--surface-2)', border: '2px solid var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, color: 'var(--accent)', flexShrink: 0 }}>
                  {getEmployeeDisplayName(ep.emp)[0]}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)', lineHeight: 1.2 }}>{getEmployeeDisplayName(ep.emp)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', lineHeight: 1.4 }}>{ep.emp.role} · ₱{ep.emp.rate}/hr</div>
                  {/* Quick stats row */}
                  <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
                    <span style={{ fontSize: 10, color: 'var(--text-2)' }}>
                      <span style={{ color: 'var(--text-3)' }}>Hrs</span>{' '}
                      <span style={{ fontWeight: 700, color: 'var(--text-1)' }}>{minsToHr(paidHrs)}</span>
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--text-2)' }}>
                      <span style={{ color: 'var(--text-3)' }}>SC</span>{' '}
                      <span style={{ fontWeight: 700, color: ep.scTotal > 0 ? 'var(--green)' : 'var(--text-3)' }}>{peso(ep.scTotal)}</span>
                    </span>
                    {ep.approvedOTMins > 0 && (
                      <span style={{ fontSize: 10, color: 'var(--text-2)' }}>
                        <span style={{ color: 'var(--text-3)' }}>OT</span>{' '}
                        <span style={{ fontWeight: 700, color: 'var(--green)' }}>{minsToHr(ep.approvedOTMins)}</span>
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 16 }}>{peso(ep.netSalary)}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-3)' }}>net</div>
                </div>
                <div style={{ color: 'var(--text-3)', flexShrink: 0 }}>
                  {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </div>
              </div>

              {/* Expanded: day-by-day vertical list */}
              {isExpanded && (
                <div style={{ borderTop: '1px solid var(--border)', padding: 0 }}>
                  {ep.days.filter(d => d.paid > 0 || d.ot > 0 || d.late > 0 || d.sc > 0 || d.status !== 'OFF').map((d, i) => {
                    const regPay = (d.reg / 60) * (ep.emp.rate || 0);
                    const otPay = d.otStatus === 'approved' ? (d.ot / 60) * (ep.emp.rate || 0) * 1.25 : 0;
                    const lateDed = !d.forgiven ? (d.appLate / 60) * (ep.emp.rate || 0) : 0;
                    const dayTotal = regPay + otPay;
                    const scSkipped = (ep.emp.scEnabled === false || (ep.emp.scStartDate && d.ds < ep.emp.scStartDate));
                    return (
                    <div key={d.ds} style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px',
                      borderBottom: i < ep.days.length - 1 ? '1px solid rgba(255,255,255,0.03)' : 'none',
                      background: i % 2 === 0 ? 'transparent' : 'var(--bg-2)',
                    }}>
                      {/* Date + status */}
                      <div style={{ minWidth: 56 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-1)' }}>{d.date}</div>
                        <div style={{ fontSize: 9, color: 'var(--text-3)' }}>{d.dn}</div>
                      </div>
                      <StatusBadge status={d.status} />
                      {/* Hours + OT + Late */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11, color: 'var(--text-2)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {d.reg > 0 && <span>Paid {minsToHr(d.reg)}</span>}
                          {d.ot > 0 && <span style={{ color: 'var(--green)', fontWeight: 600 }}>OT {minsToHr(d.ot)}</span>}
                          {d.late > 0 && <span style={{ color: 'var(--red)', fontWeight: 600 }}>Late {d.late}m</span>}
                          {d.reg <= 0 && d.status !== 'OFF' && d.status !== 'ABSENT' && <span style={{ color: 'var(--text-3)' }}>—</span>}
                        </div>
                        {/* SC / deduction notes */}
                        <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 1 }}>
                          {d.sc > 0 && <span style={{ color: 'var(--green)' }}>+{peso(d.sc)} SC</span>}
                          {scSkipped && (scByDay[d.ds] || 0) > 0 && <span style={{ color: 'var(--text-3)' }}>⊘ SC excluded</span>}
                          {d.late > 0 && d.forgiven && <span style={{ color: 'var(--yellow)', marginLeft: 4 }}>(forgiven)</span>}
                          {d.ot > 0 && d.otStatus === 'pending' && <span style={{ color: 'var(--yellow)', marginLeft: 4 }}>OT pending</span>}
                        </div>
                      </div>
                      {/* Day total */}
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>{peso(dayTotal)}</div>
                        {lateDed > 0 && <div style={{ fontSize: 10, color: 'var(--red)' }}>−{peso(lateDed)}</div>}
                      </div>
                    </div>
                    );
                  })}

                  {/* Employee totals */}
                  <div style={{
                    padding: '10px 14px', background: 'var(--surface-2)',
                    borderTop: '1px solid var(--border)',
                    display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                  }}>
                    <div style={{ display: 'flex', gap: 12, flex: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase' }}>Reg <span style={{ color: 'var(--text-1)', fontSize: 12 }}>{peso(ep.regPay)}</span></span>
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase' }}>OT <span style={{ color: 'var(--green)', fontSize: 12 }}>{peso(ep.otPay)}</span></span>
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase' }}>Late <span style={{ color: 'var(--red)', fontSize: 12 }}>−{peso(ep.lateDed)}</span></span>
                      {ep.adjIncome > 0 && <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase' }}>+Inc <span style={{ color: 'var(--green)', fontSize: 12 }}>{peso(ep.adjIncome)}</span></span>}
                      {ep.adjDed > 0 && <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase' }}>−Ded <span style={{ color: 'var(--red)', fontSize: 12 }}>{peso(ep.adjDed)}</span></span>}
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase' }}>SC <span style={{ color: 'var(--green)', fontSize: 12 }}>{peso(ep.scTotal)}</span></span>
                      <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--accent)', marginLeft: 'auto' }}>{peso(ep.netSalary)}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button onClick={e => { e.stopPropagation(); setPayslipModal({ ep, periodLabel }); }}
                        style={{ padding: '7px 14px', background: 'var(--accent)', border: 'none', borderRadius: 8, color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                        <Printer size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                        Payslip
                      </button>
                      <button onClick={e => { e.stopPropagation(); sendEmail(ep); }}
                        disabled={emailSending.has(ep.emp.id)}
                        style={{ padding: '7px 14px', background: emailSending.has(ep.emp.id) ? 'var(--text-3)' : 'var(--green)', border: 'none', borderRadius: 8, color: '#fff', fontSize: 11, fontWeight: 700, cursor: emailSending.has(ep.emp.id) ? 'default' : 'pointer' }}>
                        <Mail size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                        {emailSending.has(ep.emp.id) ? 'Sending...' : 'Email'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            );
          })}
        </div>

        {/* Desktop payroll table */}
        <div className="desktop-only card" style={{ padding: 0, overflow: 'hidden' }}>
          {/* Desktop header */}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 0.9fr 0.9fr 0.8fr 1fr 1fr 1fr 1fr 1fr', gap: 0, padding: '10px 16px', background: 'var(--surface-2)', borderBottom: '1px solid var(--glass-border)' }}>
            {['Employee', 'Paid Hrs', 'OT Hrs', 'Late', 'Reg Pay', 'OT Pay', 'Late Ded', 'SC Share', 'Net Salary'].map(h => (
              <div key={h} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</div>
            ))}
          </div>

          {empPayroll.map(ep => (
            <div key={ep.emp.id} style={{ borderBottom: '1px solid var(--glass-border)' }}>
              {/* Summary row */}
              <div
                onClick={() => setExpandedEmp(expandedEmp === ep.emp.id ? null : ep.emp.id)}
                style={{ cursor: 'pointer', padding: '12px 16px', display: 'grid', gridTemplateColumns: '2fr 0.9fr 0.9fr 0.8fr 1fr 1fr 1fr 1fr 1fr', alignItems: 'center', transition: 'background 0.15s' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: 'var(--text-3)', flexShrink: 0 }}>{expandedEmp === ep.emp.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
                  <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--surface-3)', border: '2px solid var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 800, color: 'var(--accent)', flexShrink: 0 }}>{getEmployeeDisplayName(ep.emp)[0]}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{getEmployeeDisplayName(ep.emp)}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{ep.emp.role} · ₱{ep.emp.rate}/hr</div>
                  </div>
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{minsToHr(ep.regMinsTotal + ep.approvedOTMins)}</span>
                <span style={{ fontSize: 12 }}>
                  {ep.approvedOTMins > 0
                    ? <span style={{ color: 'var(--green)' }}>{minsToHr(ep.approvedOTMins)}</span>
                    : <span style={{ color: 'var(--text-3)' }}>—</span>}
                </span>
                <span style={{ fontSize: 12, color: ep.lateMinsTotal > 0 ? 'var(--red)' : 'var(--text-3)' }}>{ep.lateMinsTotal > 0 ? `${ep.lateMinsTotal}m` : '—'}</span>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{peso(ep.regPay)}</span>
                <span style={{ fontSize: 12, color: 'var(--green)' }}>{ep.otPay > 0 ? peso(ep.otPay) : '—'}</span>
                <span style={{ fontSize: 12, color: 'var(--red)' }}>{ep.lateDed > 0 ? `−${peso(ep.lateDed)}` : '—'}</span>
                <span style={{ fontSize: 12, color: 'var(--green)' }}>{ep.scTotal > 0 ? peso(ep.scTotal) : '—'}</span>
                <span style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 14 }}>{peso(ep.netSalary)}</span>
              </div>

              {/* Expanded day-by-day grid */}
              {expandedEmp === ep.emp.id && (
                <div style={{ background: 'var(--bg-2)', borderTop: '1px solid var(--glass-border)', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.7fr 0.8fr 0.9fr 0.9fr 0.8fr 1fr 1fr 1fr 1fr 1fr', padding: '6px 10px', fontSize: 9, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--glass-border)' }}>
                    <span>Date</span><span>Day</span><span>Status</span><span>Paid</span><span>OT</span><span>Late</span><span>Reg Pay</span><span>OT Pay</span><span>Late Ded</span><span>SC Share</span><span style={{ textAlign: 'right' }}>Total</span>
                  </div>
                  {ep.days.map(d => {
                    const regPay = (d.reg / 60) * (ep.emp.rate || 0);
                    const otPay = d.otStatus === 'approved' ? (d.ot / 60) * (ep.emp.rate || 0) * 1.25 : 0;
                    const lateDed = !d.forgiven ? (d.appLate / 60) * (ep.emp.rate || 0) : 0;
                    const total = regPay + otPay;
                    return (
                    <div key={d.ds} style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.7fr 0.8fr 0.9fr 0.9fr 0.8fr 1fr 1fr 1fr 1fr 1fr', padding: '8px 10px', borderBottom: '1px solid rgba(255,255,255,0.03)', fontSize: 11, alignItems: 'center' }}>
                      <span style={{ fontWeight: 700, color: 'var(--text-1)' }}>{d.date}</span>
                      <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 10 }}>{d.dn}</span>
                      <span><StatusBadge status={d.status} /></span>
                      <span style={{ color: 'var(--text-2)' }}>{d.reg > 0 ? minsToHr(d.reg) : '—'}</span>
                      <span>
                        {d.ot > 0 && d.otStatus === 'approved' ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: 'rgba(52,211,153,0.08)', borderRadius: 4, color: 'var(--green)', fontWeight: 600, fontSize: 10 }}>
                            <Clock size={10} />{minsToHr(d.ot)}
                          </span>
                        ) : <span style={{ color: 'var(--text-3)' }}>—</span>}
                      </span>
                      <span>
                        {d.late > 0 ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: 'rgba(248,113,113,0.06)', borderRadius: 4, color: 'var(--red)', fontWeight: 600, fontSize: 10 }}>{d.late}m</span>
                        ) : <span style={{ color: 'var(--text-3)' }}>—</span>}
                      </span>
                      <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>{d.paid > 0 ? peso(regPay) : '—'}</span>
                      <span style={{ fontWeight: 600, color: otPay > 0 ? 'var(--green)' : 'var(--text-3)' }}>{otPay > 0 ? peso(otPay) : '—'}</span>
                      <span style={{ fontWeight: 600, color: lateDed > 0 ? 'var(--red)' : 'var(--text-3)' }}>{lateDed > 0 ? `−${peso(lateDed)}` : '—'}</span>
                      {(() => {
                        const scSkipped = (ep.emp.scEnabled === false || (ep.emp.scStartDate && d.ds < ep.emp.scStartDate));
                        const poolToday = scByDay[d.ds] || 0;
                        return (
                          <span style={{ fontWeight: 600, color: d.sc > 0 ? 'var(--green)' : 'var(--text-3)' }}>
                            {d.sc > 0 ? peso(d.sc) : scSkipped && poolToday > 0 ? '⊘' : '—'}
                          </span>
                        );
                      })()}
                      <span style={{ fontWeight: 700, color: 'var(--accent)', textAlign: 'right' }}>{peso(total)}</span>
                    </div>
                    );
                  })}

                  {/* Employee totals */}
                  <div style={{ display: 'flex', justifyContent: 'space-evenly', flexWrap: 'wrap', gap: '8px 16px', padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 10, borderTop: '1px solid var(--glass-border)', marginTop: 4, alignItems: 'center' }}>
                    {[['Reg Pay', peso(ep.regPay), 'var(--text-1)'], ['OT Pay', peso(ep.otPay), 'var(--green)'], ['Late Ded', `−${peso(ep.lateDed)}`, 'var(--red)'],
                      ...(ep.adjIncome > 0 ? [['+Income', peso(ep.adjIncome), 'var(--green)']] : []),
                      ...(ep.adjDed > 0 ? [['−Deduct', `−${peso(ep.adjDed)}`, 'var(--red)']] : []),
                      ['SC Share', peso(ep.scTotal), 'var(--green)'], ['Net Salary', peso(ep.netSalary), 'var(--accent)']].map(([l, v, c]) => (
                      <div key={l} style={{ textAlign: 'center', flex: '0 0 auto' }}>
                        <div style={{ fontSize: 9, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{l}</div>
                        <div style={{ fontSize: 14, fontWeight: 800, color: c }}>{v}</div>
                      </div>
                    ))}
                    <button onClick={e => { e.stopPropagation(); setPayslipModal({ ep, periodLabel }); }}
                      style={{ padding: '7px 16px', background: 'var(--accent)', border: 'none', borderRadius: 8, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      🧾 Payslip
                    </button>
                    <button onClick={e => { e.stopPropagation(); sendEmail(ep); }}
                      disabled={emailSending.has(ep.emp.id)}
                      style={{ padding: '7px 16px', background: emailSending.has(ep.emp.id) ? 'var(--text-3)' : 'var(--green)', border: 'none', borderRadius: 8, color: '#fff', fontSize: 12, fontWeight: 700, cursor: emailSending.has(ep.emp.id) ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
                      ✉️ {emailSending.has(ep.emp.id) ? 'Sending...' : 'Email'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Grand total row */}
          <div style={{ padding: '14px 16px', background: 'var(--surface)', borderTop: '2px solid var(--glass-border)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)', flex: 1 }}>Grand Total</span>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              {[['Regular', peso(totals.regPay), 'var(--text-1)'], ['OT', peso(totals.otPay), 'var(--green)'], ['Deductions', `−${peso(totals.lateDed)}`, 'var(--red)'], ['SC Pool', peso(totals.scTotal), 'var(--green)'], ['Total Net', peso(totals.netSalary), 'var(--accent)']].map(([l, v, c]) => (
                <div key={l} style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 9, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase' }}>{l}</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: c }}>{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* No data hint */}
        {empPayroll.every(ep => ep.regMinsTotal === 0) && (
          <div className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>📋</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>No attendance data for this period</div>
            <div style={{ fontSize: 13, color: 'var(--text-2)' }}>Upload a Staff CSV on the Attendance page to populate payroll.</div>
          </div>
        )}
      </div>

      {payslipModal && (
        <PayslipModal
          ep={payslipModal.ep}
          periodLabel={payslipModal.periodLabel}
          onClose={() => setPayslipModal(null)}
        />
      )}

      {emailToast && (
        <div style={{
          position: 'fixed', bottom: 24, right: 24, zIndex: 9999,
          padding: '12px 20px', borderRadius: 10,
          background: emailToast.type === 'success' ? 'var(--green)' : emailToast.type === 'error' ? 'var(--red)' : 'var(--yellow)',
          color: '#fff', fontSize: 13, fontWeight: 600,
          boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
          cursor: 'pointer',
        }} onClick={() => setEmailToast(null)}>
          {emailToast.text}
        </div>
      )}

      {scCsvToast && (
        <div style={{
          position: 'fixed', bottom: 80, right: 24, zIndex: 9999,
          padding: '12px 20px', borderRadius: 10,
          background: scCsvToast.type === 'success' ? 'var(--green)' : scCsvToast.type === 'error' ? 'var(--red)' : 'var(--yellow)',
          color: '#fff', fontSize: 13, fontWeight: 600,
          boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
          cursor: 'pointer',
        }} onClick={() => setScCsvToast(null)}>
          {scCsvToast.text}
        </div>
      )}
    </div>
  );
}
