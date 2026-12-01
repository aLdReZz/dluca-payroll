import { useState, useMemo, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import { format, eachDayOfInterval, getDaysInMonth, startOfWeek } from 'date-fns';
import { ChevronDown, ChevronRight, Clock, DollarSign, Users, TrendingUp, Shield, MoreVertical, Printer, Mail, Download, Upload, Eye, X, FileSpreadsheet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import DateRangePicker from '../components/DateRangePicker';
import { peso, parseSCManualCSV, getEmployeeDisplayName } from '../lib/utils';
import { getTodayPH, computeSCDistribution } from '../lib/attendanceUtils';
import { openAllPayslips, downloadPayrollCSV, buildPayslipFullHtml } from '../lib/exportUtils';
import { auth } from '../lib/firebase';
import PayslipModal from '../components/PayslipModal';
import ActivityLogPanel from '../components/ActivityLogPanel';
import { calculatePayroll } from '../lib/payrollCalculation';
import { buildPayrollLookups, buildDailyServiceCharge } from '../lib/payrollData';
import PayrollDayDetails from '../components/PayrollDayDetails';
import { CountUp, Stagger, Rise, GlassHero, Ambient } from '../components/DashMotion';
import '../styles/glassV2.css';

const pesoWhole = (n) => '₱' + Math.round(n).toLocaleString('en-PH');

// Gradient hero: period net salary counting up, pay breakdown, and how many
// active staff have pay this period.
function PayrollHero({ totals, empPayroll, periodLabel }) {
  const paid = empPayroll.filter(ep => ep.regMinsTotal > 0 || ep.scTotal > 0).length;
  const total = empPayroll.length;
  return (
    <GlassHero
      chip={periodLabel} label="Total net salary" value={totals.netSalary} format={pesoWhole}
      stats={[
        { label: 'Regular pay', value: totals.regPay, format: pesoWhole },
        { label: 'OT pay', value: totals.otPay, format: pesoWhole },
        { label: 'SC share', value: totals.scTotal, format: pesoWhole },
      ]}
      ring={{ pct: total ? paid / total : 0, value: paid, format: (n) => `${Math.round(n)}/${total}`, label: 'Staff paid' }}
    />
  );
}


function minsToHr(m) {
  if (!m || m <= 0) return '0h';
  const h = Math.floor(m / 60), min = m % 60;
  return min === 0 ? `${h}h` : `${h}h ${min}m`;
}

// ─── Desktop helpers ──────────────────────────────────────────────
function StatusBadge({ status }) {
  const cfg = { PRESENT: ['var(--green)', 'rgba(52,211,153,0.1)'], ABSENT: ['var(--red)', 'rgba(248,113,113,0.1)'], OFF: ['var(--text-3)', 'rgba(255,255,255,0.05)'], INCOMPLETE: ['var(--yellow)', 'rgba(251,191,36,0.1)'], RDOT: ['var(--purple, #a78bfa)', 'rgba(167,139,250,0.15)'], LEAVE: ['var(--accent)', 'rgba(91,156,255,0.14)'] };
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
      <button onClick={() => setOpen(o => !o)} style={{
        width: 38, height: 38, borderRadius: 12,
        background: open ? C.glass3 : C.glass2, border: `1px solid ${C.border}`,
        color: C.text2, display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', boxShadow: '0 1px 2px rgba(0,0,0,0.4)',
      }}>
        <MoreVertical size={16} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: 0, zIndex: 60,
          minWidth: 200, background: 'rgba(22,22,28,0.85)',
          backdropFilter: 'blur(24px) saturate(200%)',
          WebkitBackdropFilter: 'blur(24px) saturate(200%)',
          borderRadius: 16, border: `1px solid ${C.borderLit}`,
          padding: 6, marginTop: 6,
          boxShadow: '0 8px 32px rgba(0,0,0,0.7)',
        }}>
          {items.map((item, i) => (
            <button key={i} onClick={() => { item.onClick(); setOpen(false); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 12, width: '100%',
                padding: '12px 14px', border: 'none', borderRadius: 12,
                background: 'transparent', color: item.danger ? C.red : C.text1,
                fontSize: 13, fontWeight: 500, cursor: 'pointer', textAlign: 'left',
              }}
              onMouseEnter={e => e.currentTarget.style.background = C.glass3}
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

// ─── Design tokens ──────────────────────────────────────────────────
const C = {
  bg:        '#111116',
  glass:     'rgba(255,255,255,0.04)',
  glass2:    'rgba(255,255,255,0.06)',
  glass3:    'rgba(255,255,255,0.09)',
  glass4:    'rgba(255,255,255,0.12)',
  border:    'rgba(255,255,255,0.08)',
  borderLit: 'rgba(255,255,255,0.14)',
  text1:     'rgba(255,255,255,0.92)',
  text2:     'rgba(255,255,255,0.50)',
  text3:     'rgba(255,255,255,0.25)',
  accent:    '#5b9cff',
  accentBg:  'rgba(91,156,255,0.10)',
  accentG:   'rgba(91,156,255,0.08)',
  green:     '#6ee7a8',
  greenBg:   'rgba(110,231,168,0.10)',
  red:       '#f08080',
  redBg:     'rgba(240,128,128,0.10)',
  orange:    '#f6ad55',
  blue:      '#7db4ff',
  purple:    '#bfa3ff',
  yellow:    '#ffd97a',
  radius:    16,
  radiusSm:  12,
  shadowS:   '0 1px 2px rgba(0,0,0,0.4)',
  shadowM:   '0 4px 20px rgba(0,0,0,0.5)',
  shadowL:   '0 8px 32px rgba(0,0,0,0.6)',
  shadowI:   'inset 0 1px 0 rgba(255,255,255,0.04)',
};

// ─── Reusable glass surface style ──────────────────────────────────
const glass = (extraBump) => ({
  background: extraBump ? C.glass2 : C.glass,
  backdropFilter: 'blur(16px) saturate(180%)',
  WebkitBackdropFilter: 'blur(16px) saturate(180%)',
  borderRadius: C.radius,
  border: `1px solid ${C.border}`,
  boxShadow: `${C.shadowM}, ${C.shadowI}`,
});

// ─── Status pill ────────────────────────────────────────────────────
function StatusPill({ status }) {
  const cfg = {
    PRESENT:    [C.green, C.greenBg, 'P'],
    ABSENT:     [C.red, C.redBg, 'A'],
    OFF:        [C.text3, 'rgba(255,255,255,0.04)', 'O'],
    INCOMPLETE: [C.accent, C.accentBg, 'I'],
    RDOT:       [C.purple, 'rgba(167,139,250,0.15)', 'R'],
    LEAVE:      ['#5b9cff', 'rgba(91,156,255,0.14)', 'L'],
  };
  const [c, bg, letter] = cfg[status] || cfg.OFF;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: bg, color: c,
      width: 22, height: 22, borderRadius: '50%', fontSize: 10,
      fontWeight: 800,
    }}>{letter}</span>
  );
}

const MONEY_EMOJIS = ['💰','💵','💸','🤑','🪙','💲','💳'];
  const randomMoneyEmoji = () => MONEY_EMOJIS[Math.floor(Math.random() * MONEY_EMOJIS.length)];

// ─── Main component ─────────────────────────────────────────────────
export default function Payroll() {
  const { activeEmployees, staffRecords, transactions, otApprovals, lateForgivenKeys, holidays, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd, setSCDistribution, scManualMinutes = {}, saveSCMinutes, publishPayslips } = useApp();

  // Switch at 900px to match the app's chrome breakpoint (sidebar ↔ bottom nav).
  // Previously 768px, which left a 768–899px gap where the mobile bottom-nav
  // showed alongside the desktop payroll table.
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 900);
  useEffect(() => {
    const h = () => setIsDesktop(window.innerWidth >= 900);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);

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
  const [ghostExpanded, setGhostExpanded] = useState(false);
  const [payslipModal, setPayslipModal] = useState(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [emailSending, setEmailSending] = useState(new Set());
  const [emailToast, setEmailToast] = useState(null);
  useEffect(() => {
    if (emailToast) { const t = setTimeout(() => setEmailToast(null), 5000); return () => clearTimeout(t); }
  }, [emailToast]);
  const [payrollSaving, setPayrollSaving] = useState(false);
  const importBusy = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function clearSCMinutes() {
    if (payrollSaving) return;
    setPayrollSaving(true);
    try { await saveSCMinutes({}, true, { start: customStart, end: customEnd }); setScCsvToast({ text: 'Manual SC minutes cleared for this period', type: 'success' }); }
    catch (error) { setScCsvToast({ text: error.message, type: 'error' }); }
    finally { setPayrollSaving(false); }
  }
  async function publishPeriod() {
    if (payrollSaving) return;
    setPayrollSaving(true);
    try { await publishPayslips(empPayroll, customStart, customEnd, periodLabel); setScCsvToast({ text: 'Payslips published to staff accounts. No email or accounting payment was sent.', type: 'success' }); }
    catch (error) { setScCsvToast({ text: error.message, type: 'error' }); }
    finally { setPayrollSaving(false); }
  }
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
    ? `${format(new Date(customStart + 'T00:00:00'), 'MMM d')} - ${format(new Date(customEnd + 'T00:00:00'), 'MMM d, yyyy')}`
    : 'Select a date range';

  const scByDay = useMemo(() => buildDailyServiceCharge(transactions, periodDays), [transactions, periodDays]);
  const { recordMap, getWeekSchedule: payrollSchedule } = useMemo(() => buildPayrollLookups(staffRecords, customStart, customEnd), [staffRecords, customStart, customEnd]);

  const scDistribution = useMemo(() => {
    return computeSCDistribution(scByDay, periodDays, activeEmployees, recordMap, payrollSchedule, startOfWeek, scManualMinutes);
  }, [scByDay, periodDays, activeEmployees, recordMap, payrollSchedule, scManualMinutes]);

  const scDistSentRef = useRef(null);
  useEffect(() => {
    const key = scDistribution;
    if (scDistSentRef.current !== key) {
      scDistSentRef.current = key;
      setSCDistribution(scDistribution);
    }
  }, [scDistribution, setSCDistribution]);

  /* The pure helper returns new result objects. Keep the explicit React runtime caches.
     No React Compiler transform is configured for this app. */
  /* eslint-disable react-hooks/preserve-manual-memoization */
  const empPayroll = useMemo(() => calculatePayroll({ activeEmployees, periodDays, recordMap, getWeekSchedule: payrollSchedule,
    otApprovals, lateForgivenKeys, scDistribution, customStart, customEnd, holidays, todayPHStr }),
    [activeEmployees, periodDays, recordMap, payrollSchedule, otApprovals, lateForgivenKeys, scDistribution, customStart, customEnd, holidays, todayPHStr]);

  const totals = useMemo(() => empPayroll.reduce((acc, ep) => ({
    regPay: acc.regPay + ep.regPay, otPay: acc.otPay + ep.otPay,
    lateDed: acc.lateDed + ep.lateDed, netSalary: acc.netSalary + ep.netSalary,
    scTotal: acc.scTotal + ep.scTotal, adjIncome: acc.adjIncome + ep.adjIncome,
    adjDed: acc.adjDed + ep.adjDed, pendingOT: acc.pendingOT + ep.pendingOTMins,
    totalDed: acc.totalDed + ep.totalDed,
  }), { regPay: 0, otPay: 0, lateDed: 0, netSalary: 0, scTotal: 0, adjIncome: 0, adjDed: 0, pendingOT: 0, totalDed: 0 }), [empPayroll]);

  /* eslint-enable react-hooks/preserve-manual-memoization */

  const ghostSC   = scDistribution.ghostTotals.total;
  const ghostSC1  = ghostSC * 0.45;
  const ghostSC2  = ghostSC * 0.45;
  const ghostSC3  = ghostSC * 0.10;

  const FUNC_URL = 'https://us-central1-dluca-v2.cloudfunctions.net/sendPayslip';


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
        body: JSON.stringify({ to: ep.emp.email, subject: `D'Luca Payroll ${randomMoneyEmoji()} - Payslip - ${getEmployeeDisplayName(ep.emp)} - ${periodLabel}`, html, employeeName: getEmployeeDisplayName(ep.emp), periodLabel }),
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
          body: JSON.stringify({ to: ep.emp.email, subject: `D'Luca Payroll ${randomMoneyEmoji()} - Payslip - ${getEmployeeDisplayName(ep.emp)} - ${periodLabel}`, html, employeeName: getEmployeeDisplayName(ep.emp), periodLabel }),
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

  const importSCFile = (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || payrollSaving || importBusy.current) return;
    importBusy.current = true;
    setPayrollSaving(true);
    const finish = () => { importBusy.current = false; if (mounted.current) setPayrollSaving(false); };
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: async (results) => {
        if (!mounted.current) { finish(); return; }
        try {
          const { manualMinutes, errors } = parseSCManualCSV(results.data);
          if (errors.length) throw new Error(`Import not saved: ${errors.slice(0, 3).join('; ')}`);
          await saveSCMinutes(manualMinutes);
          if (mounted.current) setScCsvToast({ text: `SC minutes imported for ${Object.keys(manualMinutes).length} days`, type: 'success' });
        } catch (error) { if (mounted.current) setScCsvToast({ text: error.message, type: 'error' }); }
        finally { finish(); }
      },
      error: error => { if (mounted.current) setScCsvToast({ text: error.message, type: 'error' }); finish(); },
    });
  };

  const hasData = empPayroll.some(ep => ep.regMinsTotal > 0 || ep.scTotal > 0);

  const moreItems = [
    { label: payrollSaving ? 'Saving…' : 'Publish reviewed payslips', onClick: publishPeriod },
    { label: 'Print All', icon: <Printer size={14} />, onClick: () => openAllPayslips(empPayroll, periodLabel) },
    { label: emailSending.size > 0 ? 'Sending...' : 'Email All', icon: <Mail size={14} />, onClick: sendAllEmails },
    { label: 'Export CSV', icon: <Download size={14} />, onClick: () => downloadPayrollCSV(empPayroll, periodLabel) },
    { label: 'Upload SC Minutes', icon: <Upload size={14} />, onClick: () => scCsvFileRef.current?.click() },
    ...(Object.keys(scManualMinutes).some(date => date >= customStart && date <= customEnd)
      ? [{ label: 'Clear period SC minutes', icon: <X size={14} />, onClick: clearSCMinutes, danger: true }]
      : []),
    { label: 'Activity Log', icon: <Eye size={14} />, onClick: () => setActivityOpen(true) },
  ];

  // ════════════════════════════════════════════════════════════════
  // DESKTOP LAYOUT
  // ════════════════════════════════════════════════════════════════
  if (isDesktop) {
    return (
      <div className="glass-v2">
        <Ambient />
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
              {Object.keys(scManualMinutes).some(date => date >= customStart && date <= customEnd) && (
                <button className="btn btn-ghost btn-sm" onClick={clearSCMinutes} style={{ color: 'var(--red)' }}>
                  <X size={13} /> Clear period SC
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
            onChange={importSCFile}
          />
        </div>

        <ActivityLogPanel page="payroll" open={activityOpen} onClose={() => setActivityOpen(false)} />

        <Stagger className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Rise style={{ display: 'flex', alignItems: 'center', gap: 12 }}><button className="btn btn-ghost btn-sm" disabled={payrollSaving || !hasData} onClick={publishPeriod}>{payrollSaving ? 'Saving…' : 'Publish reviewed payslips'}</button><span style={{ fontSize: 12, color: 'var(--text-2)' }}>Staff see this saved payroll, including approved OT and service charge.</span></Rise>
          <PayrollHero totals={totals} empPayroll={empPayroll} periodLabel={periodLabel} />
          {/* Summary cards */}
          <Stagger className="metric-grid">
            {[
              { label: 'Regular Pay', amt: totals.regPay, icon: DollarSign, c: 'var(--accent)', cl: 'var(--accent-light)' },
              { label: 'OT Pay', amt: totals.otPay, icon: TrendingUp, c: 'var(--green)', cl: 'rgba(52,211,153,0.1)', sub: totals.pendingOT > 0 ? `+${minsToHr(totals.pendingOT)} pending` : null },
              { label: 'Late Deduction', amt: totals.lateDed, icon: Clock, c: 'var(--red)', cl: 'rgba(248,113,113,0.1)' },
              { label: 'Employee SC', amt: totals.scTotal, icon: Users, c: 'var(--green)', cl: 'rgba(52,211,153,0.1)', sub: '40% employee share' },
              { label: 'Ghost Share', amt: ghostSC, icon: Shield, c: 'var(--text-2)', cl: 'rgba(255,255,255,0.06)', sub: '60% of pool', ghost1: ghostSC1, ghost2: ghostSC2, ghost3: ghostSC3 },
            ].map(({ label, amt, icon: Icon, c, cl, sub, ghost1, ghost2, ghost3 }) => (
              <Rise key={label} className="metric-card" style={{ position: 'relative' }}>
                <div className="metric-header"><span className="metric-label">{label}</span><div className="metric-icon" style={{ background: cl, color: c }}><Icon size={15} /></div></div>
                <div className="metric-value"><CountUp value={amt} format={peso} /></div>
                {sub && <div className="metric-sub" style={{ color: c === 'var(--red)' ? 'var(--red)' : 'var(--text-3)' }}>{sub}</div>}
                {ghost1 !== undefined && (
                  <div className="ghost-tooltip">
                    <div className="ghost-tooltip-row"><span>Ghost 1</span><span>{peso(ghost1)}</span></div>
                    <div className="ghost-tooltip-row"><span>Ghost 2</span><span>{peso(ghost2)}</span></div>
                    <div className="ghost-tooltip-row"><span>Ghost 3</span><span>{peso(ghost3)}</span></div>
                  </div>
                )}
              </Rise>
            ))}
          </Stagger>

          {/* Payroll table */}
          <Rise className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 0.9fr 0.9fr 0.8fr 1fr 1fr 1fr 1fr 1fr', gap: 0, padding: '10px 16px', background: 'var(--surface-2)', borderBottom: '1px solid var(--glass-border)', minWidth: 800 }}>
                {['Employee', 'Paid Hrs', 'OT Hrs', 'Late', 'Reg Pay', 'OT Pay', 'Late Ded', 'SC Share', 'Net Salary'].map(h => (
                  <div key={h} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</div>
                ))}
              </div>

              {empPayroll.map(ep => (
                <div key={ep.emp.id} style={{ borderBottom: '1px solid var(--glass-border)' }}>
                  <div
                    onClick={() => setExpandedEmp(expandedEmp === ep.emp.id ? null : ep.emp.id)}
                    style={{ cursor: 'pointer', padding: '12px 16px', display: 'grid', gridTemplateColumns: '2fr 0.9fr 0.9fr 0.8fr 1fr 1fr 1fr 1fr 1fr', alignItems: 'center', transition: 'background 0.15s', minWidth: 800 }}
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
                    <span style={{ fontSize: 12, color: 'var(--red)' }}>{ep.lateDed > 0 ? peso(ep.lateDed) : '—'}</span>
                    <span style={{ fontSize: 12, color: 'var(--green)' }}>{ep.scTotal > 0 ? peso(ep.scTotal) : '—'}</span>
                    <span style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 14 }}>{peso(ep.netSalary)}</span>
                  </div>

                  {expandedEmp === ep.emp.id && (
                    <PayrollDayDetails ep={ep} scope={`${ep.emp.id}:${customStart}:${customEnd}`}>
                    {visibleDays => <div style={{ background: 'var(--bg-2)', borderTop: '1px solid var(--glass-border)', padding: '12px 16px', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.7fr 0.8fr 0.9fr 0.8fr 0.8fr 0.8fr 1fr 1fr 1fr 1fr 1fr', padding: '6px 10px', fontSize: 9, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--glass-border)', minWidth: 1000 }}>
                        <span>Date</span><span>Day</span><span>Status</span><span>Paid</span><span>Pre-OT</span><span>Post-OT</span><span>Late</span><span>Reg Pay</span><span>OT Pay</span><span>Late Ded</span><span>SC Share</span><span style={{ textAlign: 'right' }}>Total</span>
                      </div>
                      {visibleDays.map(d => {
                        const dr = d.dayRate || (ep.emp.rate || 0);
                        const preOtPay  = d.preOtStatus === 'approved' ? (d.pre / 60) * dr * 1.25 : 0;
                        const postOtPay = d.postOtStatus === 'approved' ? (d.post / 60) * dr * 1.25 : 0;
                        const regPay = (d.reg / 60) * dr * (d.multiplier || 1);
                        const otPay = preOtPay + postOtPay;
                        const lateDed = !d.forgiven ? (d.appLate / 60) * dr : 0;
                        const total = regPay + otPay;
                        return (
                        <div key={d.ds} data-testid="payroll-day-row" style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.7fr 0.8fr 0.9fr 0.8fr 0.8fr 0.8fr 1fr 1fr 1fr 1fr 1fr', padding: '8px 10px', borderBottom: '1px solid rgba(255,255,255,0.03)', fontSize: 11, alignItems: 'center', minWidth: 1000 }}>
                          {d.dayHolidayType ? (
                            <span style={{ fontWeight: 700, color: d.dayHolidayType === 'regular' ? 'var(--red)' : 'var(--orange)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <span style={{ width: 6, height: 6, borderRadius: '50%', background: d.dayHolidayType === 'regular' ? 'var(--red)' : 'var(--orange)', flexShrink: 0 }} />
                              {d.date}
                            </span>
                          ) : (
                            <span style={{ fontWeight: 700, color: 'var(--text-1)' }}>{d.date}</span>
                          )}
                          <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 10 }}>{d.dn}</span>
                          <span><StatusBadge status={d.status} /></span>
                          <span style={{ color: 'var(--text-2)' }}>{d.reg > 0 ? minsToHr(d.reg) : '—'}</span>
                          {/* Pre-OT / RDOT (merged with Post-OT for rest days) */}
                          <span style={d.isOff && d.rdotMins > 0 ? { gridColumn: 'span 2' } : undefined}>
                            {d.isOff && d.rdotMins > 0 ? (
                              d.rdotStatus === 'approved' ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: 'rgba(167,139,250,0.1)', borderRadius: 4, color: '#a78bfa', fontWeight: 600, fontSize: 10 }}>
                                  RDOT {minsToHr(d.rdotMins)}
                                </span>
                              ) : (
                                <span style={{ color: '#a78bfa', fontWeight: 600, fontSize: 10 }}>RDOT {minsToHr(d.rdotMins)}*</span>
                              )
                            ) : d.pre > 0 && d.preOtStatus === 'approved' ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: 'rgba(52,211,153,0.08)', borderRadius: 4, color: 'var(--green)', fontWeight: 600, fontSize: 10 }}>
                                <Clock size={10} />{minsToHr(d.pre)}
                              </span>
                            ) : d.pre > 0 && d.preOtStatus === 'pending' ? (
                              <span style={{ color: 'var(--yellow)', fontWeight: 600, fontSize: 10 }}>{minsToHr(d.pre)}*</span>
                            ) : <span style={{ color: 'var(--text-3)', fontSize: 10 }}>—</span>}
                          </span>
                          {/* Post-OT (hidden for rest days — RDOT spans both) */}
                          {!(d.isOff && d.rdotMins > 0) && (
                          <span>
                            {d.post > 0 && d.postOtStatus === 'approved' ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: 'rgba(52,211,153,0.08)', borderRadius: 4, color: 'var(--green)', fontWeight: 600, fontSize: 10 }}>
                                <Clock size={10} />{minsToHr(d.post)}
                              </span>
                            ) : d.post > 0 && d.postOtStatus === 'pending' ? (
                              <span style={{ color: 'var(--yellow)', fontWeight: 600, fontSize: 10 }}>{minsToHr(d.post)}*</span>
                            ) : <span style={{ color: 'var(--text-3)', fontSize: 10 }}>—</span>}
                          </span>
                          )}
                          <span>
                            {d.late > 0 ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: 'rgba(248,113,113,0.06)', borderRadius: 4, color: 'var(--red)', fontWeight: 600, fontSize: 10 }}>{d.late}m</span>
                            ) : <span style={{ color: 'var(--text-3)' }}>—</span>}
                          </span>
                          <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>{d.paid > 0 ? peso(regPay) : '—'}</span>
                          <span style={{ fontWeight: 600, color: otPay > 0 ? 'var(--green)' : 'var(--text-3)' }}>{otPay > 0 ? peso(otPay) : '—'}</span>
                          <span style={{ fontWeight: 600, color: lateDed > 0 ? 'var(--red)' : 'var(--text-3)' }}>{lateDed > 0 ? peso(lateDed) : '—'}</span>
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

                      <div style={{ display: 'flex', justifyContent: 'space-evenly', flexWrap: 'wrap', gap: '8px 16px', padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 10, borderTop: '1px solid var(--glass-border)', marginTop: 4, alignItems: 'center' }}>
                        {[['Reg Pay', peso(ep.regPay), 'var(--text-1)'], ['OT Pay', peso(ep.otPay), 'var(--green)'], ['Late Ded', peso(ep.lateDed), 'var(--red)'],
                          ...(ep.adjIncome > 0 ? [['Income', peso(ep.adjIncome), 'var(--green)']] : []),
                          ...(ep.adjDed > 0 ? [['Deduct', peso(ep.adjDed), 'var(--red)']] : []),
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
                    </div>}
                    </PayrollDayDetails>
                  )}
                </div>
              ))}
            </div>
          </Rise>
        </Stagger>

        {/* Payslip modal */}
        {payslipModal && (
          <PayslipModal
            key={`${payslipModal.ep.id}-${payslipModal.periodLabel}`}
            ep={payslipModal.ep}
            periodLabel={payslipModal.periodLabel}
            onClose={() => setPayslipModal(null)}
          />
        )}

        {/* Toasts */}
        {emailToast && (
          <div style={{ position: 'fixed', bottom: 24, left: 16, right: 16, zIndex: 9999, padding: '12px 16px', borderRadius: 12, background: emailToast.type === 'success' ? 'var(--green)' : emailToast.type === 'error' ? 'var(--red)' : 'var(--accent)', color: '#fff', fontSize: 13, fontWeight: 600, boxShadow: '0 8px 32px rgba(0,0,0,0.6)', cursor: 'pointer', textAlign: 'center' }} onClick={() => setEmailToast(null)}>
            {emailToast.text}
          </div>
        )}
        {scCsvToast && (
          <div style={{ position: 'fixed', bottom: 24, left: 16, right: 16, zIndex: 9999, padding: '12px 16px', borderRadius: 12, background: scCsvToast.type === 'success' ? 'var(--green)' : scCsvToast.type === 'error' ? 'var(--red)' : 'var(--accent)', color: '#fff', fontSize: 13, fontWeight: 600, boxShadow: '0 8px 32px rgba(0,0,0,0.6)', cursor: 'pointer', textAlign: 'center' }} onClick={() => setScCsvToast(null)}>
            {scCsvToast.text}
          </div>
        )}
      </div>
    );
  }

  // ════════════════════════════════════════════════════════════════
  // MOBILE LAYOUT
  // ════════════════════════════════════════════════════════════════
  return (
    <div className="glass-v2" style={{ paddingBottom: 32 }}>
      <Ambient />
      {/* ── Header (shared design system) ──────────────────────── */}
      <div className="page-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="page-title">Payroll</div>
          <div className="desktop-only page-subtitle">{periodLabel}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <DateRangePicker value="custom" customOnly={true} customStart={customStart} customEnd={customEnd}
            onChange={(key, cs, ce) => { if (cs) setSharedDateStart(cs); if (ce) setSharedDateEnd(ce); }} />
          <MoreMenu items={moreItems} />
        </div>

        <input type="file" accept=".csv" style={{ display: 'none' }}
          ref={scCsvFileRef}
          onChange={importSCFile}
          />
      </div>

      <ActivityLogPanel page="payroll" open={activityOpen} onClose={() => setActivityOpen(false)} />

      <Stagger className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PayrollHero totals={totals} empPayroll={empPayroll} periodLabel={periodLabel} />
      {/* ── Summary cards (shared metric grid) ─────────────────── */}
      <Stagger className="metric-grid">
        {[
          { label: 'Regular Pay', amt: totals.regPay, icon: DollarSign, color: C.green, colorBg: C.greenBg },
          { label: 'OT Pay',     amt: totals.otPay,   icon: TrendingUp, color: C.blue, colorBg: 'rgba(125,180,255,0.10)' },
          { label: 'Late Ded',   amt: totals.lateDed, icon: Clock,      color: C.red, colorBg: C.redBg },
          { label: 'SC Share',   amt: totals.scTotal, icon: Users,      color: C.yellow, colorBg: 'rgba(255,217,122,0.10)' },
          { label: 'Ghost SC',   amt: ghostSC,        icon: Shield,     color: C.purple, colorBg: 'rgba(191,163,255,0.10)', clickable: true },
        ].map(({ label, amt, icon: Icon, color, colorBg, clickable }) => {
          const isGhost = label === 'Ghost SC';
          return (
          <Rise key={label} className="metric-card" style={{
            cursor: clickable ? 'pointer' : 'default',
            border: ghostExpanded && isGhost ? '1px solid var(--glass-hover)' : undefined,
          }} onClick={clickable ? () => setGhostExpanded(!ghostExpanded) : undefined}>
            <div className="metric-header">
              <span className="metric-label">{label}</span>
              <div className="metric-icon" style={{ background: colorBg, color }}>
                <Icon size={15} />
              </div>
            </div>
            <div className="metric-value"><CountUp value={amt} format={peso} /></div>
          </Rise>
          );
        })}
      </Stagger>

      {/* ── Ghost breakdown (animated) ──────────────────────── */}
        <div style={{
          maxHeight: ghostSC > 0 && ghostExpanded ? '120px' : '0px',
          opacity: ghostSC > 0 && ghostExpanded ? 1 : 0,
          overflow: 'hidden',
          transition: 'max-height 0.8s ease, opacity 0.5s ease, margin 0.8s ease, padding 0.8s ease',
          margin: ghostSC > 0 && ghostExpanded ? '-8px 0 0' : '0',
          padding: ghostSC > 0 && ghostExpanded ? '12px 16px' : '0 16px',
          ...glass(true),
          borderRadius: C.radiusSm,
          display: 'flex', gap: 16, justifyContent: 'space-around',
          position: 'relative', zIndex: 1,
        }}>
          {[
            ['Ghost 1', ghostSC1],
            ['Ghost 2', ghostSC2],
            ['Ghost 3', ghostSC3],
          ].map(([label, val]) => (
            <div key={label} style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 10, color: C.text3, fontWeight: 600, textTransform: 'uppercase' }}>{label}</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.text2 }}>{peso(val)}</div>
            </div>
          ))}
        </div>

      {/* ── Employee cards ─────────────────────────────────────── */}
      <Stagger style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {empPayroll.map(ep => {
          const isExpanded = expandedEmp === ep.emp.id;
          const active = ep.regMinsTotal > 0 || ep.scTotal > 0;

          return (
            // Rise wraps the card so its entrance opacity can't override the
            // card's own dimming of inactive staff.
            <Rise key={ep.emp.id}>
            <div style={{
              ...glass(),
              overflow: 'hidden',
              opacity: active ? 1 : 0.4,
              border: `1px solid ${isExpanded ? C.borderLit : C.border}`,
              boxShadow: isExpanded
                ? `0 0 0 1px rgba(255,255,255,0.06), ${C.shadowM}, ${C.shadowI}`
                : `${C.shadowM}, ${C.shadowI}`,
            }}>
              {/* Card header */}
              <div
                onClick={() => setExpandedEmp(isExpanded ? null : ep.emp.id)}
                style={{
                  width: '100%', padding: '14px',
                  display: 'flex', alignItems: 'center', gap: 10,
                  cursor: 'pointer', textAlign: 'left', color: C.text1,
                  userSelect: 'none',
                }}
              >
                {/* Avatar */}
                <div style={{
                  width: 42, height: 42, borderRadius: '50%',
                  background: active ? `linear-gradient(135deg, ${C.accentG}, ${C.accentBg})` : C.glass3,
                  border: `2px solid ${active ? C.accent : C.border}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 16, fontWeight: 800, color: active ? C.accent : C.text3,
                  flexShrink: 0,
                  boxShadow: active ? `0 0 12px ${C.accentG}` : 'none',
                }}>
                  {getEmployeeDisplayName(ep.emp)[0]}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: C.text1 }}>
                    {getEmployeeDisplayName(ep.emp)}
                  </div>
                  <div style={{ fontSize: 11, color: C.text2 }}>
                    {ep.emp.role} &middot; {peso(ep.emp.rate)}/hr
                  </div>
                </div>

                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 10, color: C.text3, fontWeight: 600, textTransform: 'uppercase' }}>Net</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: C.accent }}>
                    {peso(ep.netSalary)}
                  </div>
                </div>

                <div style={{ color: C.text3, flexShrink: 0 }}>
                  {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </div>
              </div>

              {/* Quick stats */}
              <div style={{
                display: 'flex', gap: 4, padding: '0 14px 12px',
              }}>
                {[
                  { label: 'Reg Pay', val: peso(ep.regPay), color: C.text1, show: ep.regPay > 0 },
                  { label: 'OT Pay', val: peso(ep.otPay), color: C.green, show: ep.otPay > 0 },
                  { label: 'Deduction', val: peso(ep.totalDed), color: C.red, show: ep.totalDed > 0 },
                  { label: 'SC', val: peso(ep.scTotal), color: C.green, show: ep.scTotal > 0 },
                ].filter(s => s.show).map(({ label, val, color }) => (
                  <div key={label} style={{
                    flex: '1 1 0',
                    textAlign: 'center',
                    padding: '8px 4px',
                    background: C.glass2,
                    borderRadius: 8,
                    border: `1px solid ${C.border}`,
                  }}>
                    <div style={{ fontSize: 10, color: C.text3, fontWeight: 600, textTransform: 'uppercase', marginBottom: 1 }}>{label}</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color }}>{val}</div>
                  </div>
                ))}
              </div>

              {/* Mount daily details only while expanded or during the collapse animation. */}
              <PayrollDayDetails ep={ep} scope={`${ep.emp.id}:${customStart}:${customEnd}`} open={isExpanded} animate>
                {visibleDays => <div style={{ borderTop: `1px solid ${C.border}`, background: C.glass2, padding: '10px 12px 12px' }}>
                  {/* Column labels */}
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 4,
                    padding: '0 2px 8px',
                    fontSize: 10, fontWeight: 700, color: C.text3,
                    textTransform: 'uppercase', letterSpacing: '0.05em',
                  }}>
                    <span style={{ flex: '1.2', textAlign: 'left' }}>Date</span>
                    <span style={{ flex: '0 0 32px', textAlign: 'center' }}>Status</span>
                    <span style={{ flex: '1', textAlign: 'right' }}>Reg Pay</span>
                    <span style={{ flex: '0.6', textAlign: 'right' }}>Pre</span>
                    <span style={{ flex: '0.6', textAlign: 'right' }}>Post</span>
                    <span style={{ flex: '0.6', textAlign: 'right' }}>Ded</span>
                    <span style={{ flex: '0.6', textAlign: 'right' }}>SC</span>
                  </div>

                  {visibleDays.map(d => {
                    const dr = d.dayRate || (ep.emp.rate || 0);
                    const dailyRegPay = d.reg > 0 ? (d.reg / 60) * dr * (d.multiplier || 1) : 0;
                    const dailyPreOTPay = !d.isOff && d.pre > 0 && d.preOtStatus === 'approved' ? (d.pre / 60) * dr * 1.25 : 0;
                    const dailyPostOTPay = d.post > 0 && d.postOtStatus === 'approved' ? (d.post / 60) * dr * 1.25 : 0;
                    const dailyDed = d.appLate > 0 ? (d.appLate / 60) * dr : 0;
                    const scSkipped = (ep.emp.scEnabled === false || (ep.emp.scStartDate && d.ds < ep.emp.scStartDate));
                    const poolToday = scByDay[d.ds] || 0;

                    return (
                      <div key={d.ds} data-testid="payroll-day-row" style={{
                        display: 'flex', alignItems: 'center', gap: 4,
                        padding: '6px 2px',
                        borderBottom: `1px solid rgba(255,255,255,0.025)`,
                        fontSize: 11,
                      }}>
                        <div style={{ flex: '1.2', textAlign: 'left' }}>
                          <span style={{ fontWeight: 700, color: d.dayHolidayType ? (d.dayHolidayType === 'regular' ? C.red : C.orange) : C.text1 }}>
                            {d.dayHolidayType && <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: d.dayHolidayType === 'regular' ? C.red : C.orange, marginRight: 4, verticalAlign: 'middle' }} />}
                            {d.date}
                          </span>
                          <span style={{ marginLeft: 3, fontSize: 10, color: C.text3 }}>{d.dn}</span>
                        </div>
                        <span style={{ flex: '0 0 32px', textAlign: 'center', display: 'flex', justifyContent: 'center' }}><StatusPill status={d.status} /></span>
                        <span style={{ flex: '1', textAlign: 'right', color: dailyRegPay > 0 ? C.text1 : C.text3, fontWeight: 600 }}>
                          {dailyRegPay > 0 ? peso(dailyRegPay) : '-'}
                        </span>
                        {d.isOff && d.rdotMins > 0 ? (
                          <span style={{ flex: '1.2', textAlign: 'right', color: d.rdotStatus === 'approved' ? C.purple : C.text3, fontWeight: 600, fontSize: 10 }}>
                            RDOT {minsToHr(d.rdotMins)}
                          </span>
                        ) : (
                          <>
                            <span style={{ flex: '0.6', textAlign: 'right', color: dailyPreOTPay > 0 ? C.green : C.text3, fontWeight: 600 }}>
                              {dailyPreOTPay > 0 ? peso(dailyPreOTPay) : '-'}
                            </span>
                            <span style={{ flex: '0.6', textAlign: 'right', color: dailyPostOTPay > 0 ? C.green : C.text3, fontWeight: 600 }}>
                              {dailyPostOTPay > 0 ? peso(dailyPostOTPay) : '-'}
                            </span>
                          </>
                        )}
                        <span style={{ flex: '0.6', textAlign: 'right', color: dailyDed > 0 ? C.red : C.text3, fontWeight: 600 }}>
                          {dailyDed > 0 ? peso(dailyDed) : '-'}
                        </span>
                        <span style={{ flex: '0.6', textAlign: 'right', color: d.sc > 0 ? C.green : C.text3, fontWeight: 600 }}>
                          {d.sc > 0 ? peso(d.sc) : scSkipped && poolToday > 0 ? '⊘' : '-'}
                        </span>
                      </div>
                    );
                  })}

                  {/* Employee totals */}
                  <div style={{
                    marginTop: 8,
                    padding: '12px',
                    ...glass(true),
                    borderRadius: C.radiusSm,
                  }}>
                    <div style={{
                      display: 'grid', gridTemplateColumns: '1fr 1fr',
                      gap: '6px 12px', marginBottom: 10,
                    }}>
                      <TotRow label="Reg Pay" val={peso(ep.regPay)} color={C.text1} />
                      <TotRow label="OT Pay" val={ep.otPay > 0 ? peso(ep.otPay) : '-'} color={ep.otPay > 0 ? C.green : C.text2} />
                      <TotRow label="Late Ded" val={ep.lateDed > 0 ? peso(ep.lateDed) : '-'} color={ep.lateDed > 0 ? C.red : C.text2} />
                      <TotRow label="SC Share" val={ep.scTotal > 0 ? peso(ep.scTotal) : '-'} color={ep.scTotal > 0 ? C.green : C.text2} />
                      {ep.adjIncome > 0 && <TotRow label="Income" val={peso(ep.adjIncome)} color={C.green} />}
                      {ep.adjDed > 0 && <TotRow label="Deduct" val={peso(ep.adjDed)} color={C.red} />}
                      <div style={{ gridColumn: '1 / -1', borderTop: `1px solid ${C.border}`, paddingTop: 6, marginTop: 2 }}>
                        <span style={{ fontSize: 11, color: C.text3, textTransform: 'uppercase', fontWeight: 700 }}>Net Salary</span>
                        <span style={{ float: 'right', fontSize: 15, fontWeight: 800, color: C.accent }}>{peso(ep.netSalary)}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={() => setPayslipModal({ ep, periodLabel })} style={{
                        flex: 1, padding: '10px 0',
                        background: `linear-gradient(135deg, ${C.accent}, #bfa3ff)`,
                        border: 'none', borderRadius: C.radiusSm,
                        color: '#1a1a1a', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                        boxShadow: `0 2px 8px ${C.accentG}`,
                      }}>
                        Payslip
                      </button>
                      <button onClick={() => sendEmail(ep)} disabled={emailSending.has(ep.emp.id)} style={{
                        flex: 1, padding: '10px 0',
                        background: emailSending.has(ep.emp.id) ? C.glass3 : C.green,
                        border: 'none', borderRadius: C.radiusSm,
                        color: '#fff', fontSize: 12, fontWeight: 700,
                        cursor: emailSending.has(ep.emp.id) ? 'default' : 'pointer',
                        boxShadow: emailSending.has(ep.emp.id) ? 'none' : '0 2px 12px rgba(61,214,140,0.2)',
                      }}>
                        {emailSending.has(ep.emp.id) ? 'Sending...' : 'Email'}
                      </button>
                    </div>
                  </div>
                </div>}
              </PayrollDayDetails>
            </div>
            </Rise>
          );
        })}

        {/* Empty state */}
        {!hasData && (
          <div style={{
            textAlign: 'center', padding: '48px 24px',
            ...glass(),
          }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>{'📋'}</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: C.text1, marginBottom: 6 }}>
              No attendance data for this period
            </div>
            <div style={{ fontSize: 13, color: C.text2 }}>
              Upload a Staff CSV on the Attendance page to populate payroll.
            </div>
          </div>
        )}
      </Stagger>
      </Stagger>{/* /page-body */}


      {/* ── Payslip modal ──────────────────────────────────────── */}
      {payslipModal && (
        <PayslipModal
          key={`${payslipModal.ep.id}-${payslipModal.periodLabel}`}
          ep={payslipModal.ep}
          periodLabel={payslipModal.periodLabel}
          onClose={() => setPayslipModal(null)}
        />
      )}

      {/* ── Toasts ─────────────────────────────────────────────── */}
      {emailToast && (
        <div style={{
          position: 'fixed', bottom: 140, left: 16, right: 16, zIndex: 9999,
          padding: '12px 16px', borderRadius: C.radiusSm,
          background: emailToast.type === 'success' ? C.green
            : emailToast.type === 'error' ? C.red : C.accent,
          color: '#fff', fontSize: 13, fontWeight: 600,
          boxShadow: C.shadowL,
          cursor: 'pointer', textAlign: 'center',
        }} onClick={() => setEmailToast(null)}>
          {emailToast.text}
        </div>
      )}

      {scCsvToast && (
        <div style={{
          position: 'fixed', bottom: 140, left: 16, right: 16, zIndex: 9999,
          padding: '12px 16px', borderRadius: C.radiusSm,
          background: scCsvToast.type === 'success' ? C.green
            : scCsvToast.type === 'error' ? C.red : C.accent,
          color: '#fff', fontSize: 13, fontWeight: 600,
          boxShadow: C.shadowL,
          cursor: 'pointer', textAlign: 'center',
        }} onClick={() => setScCsvToast(null)}>
          {scCsvToast.text}
        </div>
      )}
    </div>
  );
}

// ─── Tiny sub-components ───────────────────────────────────────────
function TotRow({ label, val, color }) {
  return (
    <div>
      <span style={{ fontSize: 11, color: C.text2, textTransform: 'uppercase', fontWeight: 600 }}>{label}</span>
      <span style={{ float: 'right', fontSize: 13, fontWeight: 700, color }}>{val}</span>
    </div>
  );
}
