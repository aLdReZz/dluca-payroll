import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Edit2, Trash2, Clock, ChevronDown, Check, User, Calendar, ChevronRight } from 'lucide-react';
import PayslipModal from './PayslipModal';
import { format, differenceInMinutes, parse, eachDayOfInterval, isValid, startOfWeek } from 'date-fns';
import { useApp } from '../context/AppContext';
import DateRangePicker, { MiniCalendar } from './DateRangePicker';
import { getEmployeeDisplayName, getEmployeeMatchKey } from '../lib/utils';
import { calcDailyPaid, LATE_THRESHOLD_MINUTES, getTodayPH, computeSCDistribution } from '../lib/attendanceUtils';

// ─── Design tokens ──────────────────────────────────────────────────
const C = {
  bg:        '#111116',
  glass:     'rgba(255,255,255,0.04)',
  glass2:    'rgba(255,255,255,0.06)',
  glass3:    'rgba(255,255,255,0.09)',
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
  amber:     '#f59e0b',
  amberBg:   'rgba(245,158,11,0.10)',
  radius:    16,
  radiusSm:  12,
  shadowS:   '0 1px 2px rgba(0,0,0,0.4)',
  shadowM:   '0 4px 20px rgba(0,0,0,0.5)',
  shadowL:   '0 8px 32px rgba(0,0,0,0.6)',
  shadowI:   'inset 0 1px 0 rgba(255,255,255,0.04)',
};

const glass = (extra) => ({
  background: extra ? C.glass2 : C.glass,
  backdropFilter: 'blur(16px) saturate(180%)',
  WebkitBackdropFilter: 'blur(16px) saturate(180%)',
  borderRadius: C.radius,
  border: `1px solid ${C.border}`,
  boxShadow: `${C.shadowM}, ${C.shadowI}`,
});

// ─── Helpers ────────────────────────────────────────────────────────
function parseTime(t) {
  if (!t) return null;
  try { const d = parse(t, 'h:mm a', new Date()); return isValid(d) ? d : null; }
  catch { return null; }
}
function minsToHours(m) {
  if (!m || m <= 0) return '0h';
  const h = Math.floor(m / 60), min = m % 60;
  return min === 0 ? `${h}h` : `${h}h ${min}m`;
}
function calcMins(inStr, outStr) {
  const i = parseTime(inStr), o = parseTime(outStr);
  if (!i || !o) return 0;
  let d = differenceInMinutes(o, i);
  return d < 0 ? d + 1440 : d;
}

const SCHED_SLOTS = (() => {
  const s = [];
  for (let h = 9; h <= 23; h++) {
    const p = h < 12 ? 'AM' : 'PM', d = h > 12 ? h - 12 : h;
    s.push(`${d}:00 ${p}`);
  }
  return s;
})();

// ─── Schedule Dropdown ──────────────────────────────────────────────
function SchedDropdown({ value, onChange, placeholder = '—' }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 120 });
  const btnRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const fn = e => { if (!btnRef.current?.contains(e.target) && !listRef.current?.contains(e.target)) setOpen(false); };
    const sf = () => setOpen(false);
    document.addEventListener('mousedown', fn);
    window.addEventListener('scroll', sf, true);
    return () => { document.removeEventListener('mousedown', fn); window.removeEventListener('scroll', sf, true); };
  }, [open]);

  function handleOpen(e) {
    e.stopPropagation();
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 110) });
    }
    setOpen(o => !o);
  }

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button ref={btnRef} onClick={handleOpen}
        style={{ display:'flex', alignItems:'center', gap:4, padding:'6px 10px',
          background: open ? C.accentBg : C.glass2,
          border: `1px solid ${open ? C.accent : C.border}`, borderRadius: 8,
          color: value ? C.accent : C.text3, fontSize: 11, fontWeight: 600,
          cursor:'pointer', whiteSpace:'nowrap' }}>
        {value || placeholder} <ChevronDown size={10} style={{ transform:open?'rotate(180deg)':'none', transition:'0.15s' }} />
      </button>
      {open && createPortal(
        <div ref={listRef} style={{ position:'fixed', top:pos.top, left:pos.left, width:pos.width, zIndex:4000, background:'#1a1a22', border:`1px solid ${C.borderLit}`, borderRadius:10, maxHeight:200, overflowY:'auto', boxShadow:C.shadowL }}>
          <button onClick={e => { e.stopPropagation(); onChange(''); setOpen(false); }}
            style={{ width:'100%', padding:'7px 12px', fontSize:11, color:C.text3, background:'none', border:'none', cursor:'pointer', textAlign:'left' }}>— Off —</button>
          {SCHED_SLOTS.map(slot => (
            <button key={slot} onClick={e => { e.stopPropagation(); onChange(slot); setOpen(false); }}
              style={{ width:'100%', padding:'6px 12px', fontSize:11, color:slot===value?C.accent:C.text1, background:slot===value?C.accentBg:'none', border:'none', cursor:'pointer', textAlign:'left', fontWeight:slot===value?700:400 }}>
              {slot}
            </button>
          ))}
        </div>, document.body
      )}
    </div>
  );
}

// ─── Status Badge ───────────────────────────────────────────────────
function StatusBadgeT({ status }) {
  const map = {
    PRESENT: [C.greenBg, C.green],
    LATE:    [C.amberBg, C.amber],
    ABSENT:  [C.redBg, C.red],
    OFF:     ['rgba(255,255,255,0.04)', C.text3],
  };
  const [bg, color] = map[status] || map.OFF;
  return <span style={{ background:bg, color, padding:'3px 8px', borderRadius:6, fontSize:10, fontWeight:700 }}>{status||'—'}</span>;
}

function MetricCardT({ label, value, color }) {
  return (
    <div style={{ background:C.glass, border:`1px solid ${C.border}`, borderRadius:10, padding:'10px', textAlign:'center' }}>
      <div style={{ fontSize:9, color:C.text3, fontWeight:600, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:5 }}>{label}</div>
      <div style={{ fontSize:16, fontWeight:800, color:color||C.text1 }}>{value}</div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────────
export default function EmployeeProfileModalTest({ employee: employeeProp, onClose }) {
  const { employees, staffRecords, transactions, updateStaffRecord, deleteEmployee, updateEmployeeRate, upsertEmployee, saveWeekSchedule, getWeekSchedule, otApprovals, approveOT, rejectOT, addAdjustment, removeAdjustment, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd, lateForgivenKeys, scDistribution: contextSCDist } = useApp();
  const employee = employees.find(e => e.id === employeeProp.id) || employeeProp;
  const [activeTab, setActiveTab] = useState('log');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingCell, setEditingCell] = useState(null);
  const todayPHStr = getTodayPH();

  const [editSchedIn, setEditSchedIn]   = useState('');
  const [editSchedOut, setEditSchedOut] = useState('');
  const [editInTime, setEditInTime]     = useState('');
  const [editOutTime, setEditOutTime]   = useState('');
  const [expandedOT, setExpandedOT]     = useState(null);
  const [showAdjForm, setShowAdjForm] = useState(false);
  const [adjType,    setAdjType]      = useState('income');
  const [adjLabel,   setAdjLabel]     = useState('');
  const [adjAmount,  setAdjAmount]    = useState('');
  const [adjDate,    setAdjDate]      = useState('');
  const [adjExpanded, setAdjExpanded] = useState(false);
  const [adjDateOpen, setAdjDateOpen] = useState(false);
  const [adjCalPos, setAdjCalPos] = useState(null);
  const adjSectionRef = useRef(null);
  const adjCalRef = useRef(null);
  const [profilePayslip, setProfilePayslip] = useState(false);
  const adjDateRef = useRef(null);

  // Profile editing
  const [profFirstName, setProfFirstName] = useState(employee.firstName || employee.name || '');
  const [profLastName, setProfLastName]   = useState(employee.lastName || '');
  const [profNickname, setProfNickname]   = useState(employee.nickname || '');
  const [profRole, setProfRole]         = useState(employee.role || '');
  const [profStatus, setProfStatus]     = useState(employee.empStatus || 'full-time');
  const [profDept, setProfDept]         = useState(employee.department || '');
  const [profHireDate, setProfHireDate] = useState(employee.hireDate || '');
  const [profMobile, setProfMobile]     = useState(employee.mobile || '');
  const [profEmail, setProfEmail]       = useState(employee.email || '');
  const [profBankName, setProfBankName] = useState(employee.bankName || '');
  const [profBankAcct, setProfBankAcct] = useState(employee.bankAccount || '');
  const [profSCEnabled, setProfSCEnabled] = useState(employee.scEnabled !== false);
  const [profSCStartDate, setProfSCStartDate] = useState(employee.scStartDate || '');
  const [hireDateOpen, setHireDateOpen] = useState(false);
  const [statusOpen, setStatusOpen]     = useState(false);
  const [scDateOpen, setScDateOpen]     = useState(false);
  const [hoveredStatus, setHoveredStatus] = useState(null);
  const [saveStatus, setSaveStatus]     = useState('idle');
  const autoSaveTimer = useRef(null);
  const isMounted     = useRef(false);
  const hireDateRef  = useRef(null);
  const statusRef    = useRef(null);
  const scDateRef    = useRef(null);

  const inputStyle = { width:'100%', padding:'8px 10px', background:C.glass2, border:`1px solid ${C.border}`, borderRadius:8, color:C.text1, fontSize:12, outline:'none', boxSizing:'border-box' };
  const selectStyle = { ...inputStyle, appearance:'none', WebkitAppearance:'none', backgroundImage:"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%2394a3b8'/%3E%3C/svg%3E\")", backgroundRepeat:'no-repeat', backgroundPosition:'right 9px center', paddingRight:'26px' };

  // Outside click for dropdowns
  useEffect(() => {
    function handler(e) {
      if (hireDateRef.current && !hireDateRef.current.contains(e.target)) setHireDateOpen(false);
      if (statusRef.current   && !statusRef.current.contains(e.target)) setStatusOpen(false);
      if (adjDateRef.current  && !adjDateRef.current.contains(e.target) && !adjCalRef.current?.contains(e.target)) setAdjDateOpen(false);
      if (scDateRef.current   && !scDateRef.current.contains(e.target)) setScDateOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  useEffect(() => {
    if (!adjDateOpen) return;
    const close = () => setAdjDateOpen(false);
    window.addEventListener('scroll', close, true);
    return () => window.removeEventListener('scroll', close, true);
  }, [adjDateOpen]);

  // Auto-save profile
  useEffect(() => {
    if (!isMounted.current) { isMounted.current = true; return; }
    setSaveStatus('saving');
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      upsertEmployee({
        ...employee, firstName: profFirstName.trim(), lastName: profLastName.trim(),
        nickname: profNickname.trim(), role: profRole.trim(), empStatus: profStatus,
        hireDate: profHireDate, mobile: profMobile.trim(), email: profEmail.trim(),
        bankName: profBankName.trim(), bankAccount: profBankAcct.trim(),
        scEnabled: profSCEnabled, scStartDate: profSCStartDate, notes: employee.notes || '',
      });
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2000);
    }, 800);
    return () => clearTimeout(autoSaveTimer.current);
  }, [profFirstName, profLastName, profNickname, profRole, profStatus, profHireDate, profMobile, profEmail, profBankName, profBankAcct, profSCEnabled, profSCStartDate]);

  // Date range
  const _now2 = new Date();
  const _d2 = _now2.getDate(), _y2 = _now2.getFullYear(), _m2 = _now2.getMonth();
  const _defaultFrom = _d2 <= 15 ? `${_y2}-${String(_m2+1).padStart(2,'0')}-01` : `${_y2}-${String(_m2+1).padStart(2,'0')}-16`;
  const _defaultTo   = _d2 <= 15 ? `${_y2}-${String(_m2+1).padStart(2,'0')}-15` : `${_y2}-${String(_m2+1).padStart(2,'0')}-${new Date(_y2,_m2+1,0).getDate()}`;
  const customStart = sharedDateStart || _defaultFrom;
  const customEnd   = sharedDateEnd   || _defaultTo;
  function handleRangeChange(k, cs, ce) { if (cs) setSharedDateStart(cs); if (ce) setSharedDateEnd(ce); setEditingCell(null); }

  // Rate form
  const [showRateForm, setShowRateForm] = useState(false);
  const [newRate, setNewRate]           = useState('');
  const [rateEffDate, setRateEffDate]   = useState('');
  const [rateNote, setRateNote]         = useState('');

  // ESC handler
  useEffect(() => {
    function handleEsc(e) {
      if (e.key !== 'Escape') return;
      if (statusOpen)     { setStatusOpen(false); return; }
      if (hireDateOpen)   { setHireDateOpen(false); return; }
      if (adjDateOpen)    { setAdjDateOpen(false); return; }
      if (scDateOpen)     { setScDateOpen(false); return; }
      if (expandedOT)     { setExpandedOT(null); return; }
      if (showAdjForm)    { setShowAdjForm(false); return; }
      if (editingCell)    { setEditingCell(null); return; }
      if (showRateForm)   { setShowRateForm(false); return; }
      if (confirmDelete)  { setConfirmDelete(false); return; }
      onClose();
    }
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [statusOpen, hireDateOpen, adjDateOpen, scDateOpen, expandedOT, showAdjForm, editingCell, showRateForm, confirmDelete, onClose]);

  const rangeStart = useMemo(() => { try { return new Date(customStart + 'T00:00:00'); } catch { return new Date(); } }, [customStart]);
  const rangeEnd   = useMemo(() => { try { return new Date(customEnd   + 'T00:00:00'); } catch { return new Date(); } }, [customEnd]);
  const days = useMemo(() => eachDayOfInterval({ start: rangeStart, end: rangeEnd }), [rangeStart, rangeEnd]);

  const logs = useMemo(() => days.map(day => {
    const dateStr    = format(day, 'yyyy-MM-dd');
    const dayName    = format(day, 'EEE');
    const weekStartDate = startOfWeek(day, { weekStartsOn: 1 });
    const weekStartStr  = format(weekStartDate, 'yyyy-MM-dd');
    const weekSched  = getWeekSchedule(employee, weekStartStr);
    const daySched   = weekSched?.[dayName];
    const record     = staffRecords.find(r => r.staff === getEmployeeMatchKey(employee) && r.inDate === dateStr);
    let sInStr='', sOutStr='', isOff=true, schedMins=0;
    if (daySched) { sInStr=daySched.in||''; sOutStr=daySched.out||''; isOff=daySched.isOff||(!sInStr&&!sOutStr); }
    if (!isOff && sInStr && sOutStr) schedMins = calcMins(sInStr, sOutStr);
    let loginMins=0, paidMins=0, otCalcMins=0;
    let status;
    if (isOff) {
      status = 'OFF';
    } else if (dateStr > todayPHStr) {
      status = '—';
    } else if (dateStr < todayPHStr) {
      status = 'ABSENT';
    } else {
      const si = parseTime(sInStr);
      const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
      status = (!si || now >= si) ? 'ABSENT' : '—';
    }
    if (record) {
      if (record.inTime && record.outTime) {
        loginMins = calcMins(record.inTime, record.outTime);
        const result = calcDailyPaid(record, daySched);
        paidMins   = result.paidMins;
        otCalcMins = result.otMins;
      }
      status = 'PRESENT';
    }
    const isLate = !isOff && !!(record) && !record.missingClockOut && (() => {
      const ai = parseTime(record?.inTime); const si = parseTime(sInStr);
      return ai && si && differenceInMinutes(ai, si) > LATE_THRESHOLD_MINUTES;
    })();
    if (isLate) status = 'LATE';
    const otKey    = `${getEmployeeMatchKey(employee)}_${dateStr}`;
    const otMins   = otCalcMins;
    const otStatus = otMins > 0 ? (otApprovals[otKey] || 'pending') : null;
    return { dateStr, dayName, weekStartStr, date:format(day,'MMM dd'), status, isOff, isLate, sInStr, sOutStr,
      scheduled:isOff?'Off':`${sInStr} – ${sOutStr}`, schedMins,
      timeInOut:(record?.inTime&&record?.outTime)?`${record.inTime} – ${record.outTime}`:'—',
      loginMins, paidMins, otMins, otKey, otStatus, record };
  }), [days, employee, staffRecords, getWeekSchedule, otApprovals]);

  const totals = useMemo(() => {
    let scheduled=0, login=0, paid=0, absences=0, present=0, late=0;
    logs.forEach(l => {
      scheduled += l.schedMins; login += l.loginMins; paid += l.paidMins;
      if (l.status === 'ABSENT') absences++;
      if (l.status === 'PRESENT') present++;
      if (l.isLate) late++;
    });
    return { scheduled, login, paid, absences, present, late, diff: paid-scheduled };
  }, [logs]);

  const approvedOtMins = useMemo(() => logs.reduce((s,l) => l.otStatus==='approved' ? s+l.otMins : s, 0), [logs]);
  const totalPaidWithOT = totals.paid + approvedOtMins;
  const totalEarnings = (totalPaidWithOT / 60 * (employee.rate || 0)).toLocaleString('en-PH', { minimumFractionDigits:2, maximumFractionDigits:2 });

  const recordMap = useMemo(() => {
    const m = new Map();
    for (const r of staffRecords) m.set(`${r.staff}_${r.inDate}`, r);
    return m;
  }, [staffRecords]);

  const scByDay = useMemo(() => {
    const map = {};
    for (const day of days) {
      let pool = 0; const ds = format(day, 'yyyy-MM-dd');
      for (const tx of transactions) {
        if (tx.refunded || !tx.date) continue;
        try { if (format(parse(tx.date, 'd MMM yyyy', new Date()), 'yyyy-MM-dd') === ds) pool += tx.serviceAmount || 0; }
        catch {}
      }
      map[ds] = pool;
    }
    return map;
  }, [days, transactions]);

  const scDistribution = useMemo(() => computeSCDistribution(scByDay, days, employees, recordMap, getWeekSchedule, startOfWeek, {}), [scByDay, days, employees, recordMap, getWeekSchedule]);

  const payslipEp = useMemo(() => {
    const r = employee.rate || 0;
    const regPay = (totals.paid / 60) * r;
    const scDist = contextSCDist || scDistribution;
    const scTotal = scDist.employeeShares.get(employee.id)?.total || 0;
    const otPay  = (approvedOtMins / 60) * r * 1.25;
    const daysForPS = logs.map(l => {
      const lateMins = l.isLate && l.record?.inTime && l.sInStr
        ? Math.max(differenceInMinutes(parseTime(l.record.inTime), parseTime(l.sInStr)), 0) : 0;
      const lateKey = `${getEmployeeMatchKey(employee)}_${l.dateStr}`;
      const forgiven = lateForgivenKeys.includes(lateKey);
      return { status: l.status, date: l.dateStr, paid: l.paidMins, reg: Math.max(l.paidMins - l.otMins, 0), ot: l.otMins, otStatus: l.otStatus, late: lateMins, appLate: forgiven ? 0 : lateMins, sc: 0, forgiven };
    });
    const lateMinsTotal = daysForPS.reduce((s, d) => s + d.late, 0);
    const appliedLateMins = daysForPS.reduce((s, d) => s + d.appLate, 0);
    const lateDed = (appliedLateMins / 60) * r;
    const periodAdj = (employee.adjustments || []).filter(a => a.date >= customStart && a.date <= customEnd);
    const adjIncome = periodAdj.filter(a => a.type === 'income').reduce((s, a) => s + a.amount, 0);
    const adjDed = periodAdj.filter(a => a.type === 'deduction').reduce((s, a) => s + a.amount, 0);
    const adjNet = adjIncome - adjDed;
    const payDate = (() => {
      try {
        const end = new Date(customEnd + 'T00:00:00');
        if (end.getDate() <= 15) end.setDate(20);
        else end.setMonth(end.getMonth() + 1, 5);
        return end.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
      } catch { return ''; }
    })();
    return { emp: employee, days: daysForPS, regMinsTotal: totals.paid, approvedOTMins: approvedOtMins, lateMinsTotal, appliedLateMins, scTotal, regPay, otPay, lateDed, periodAdj, netSalary: regPay + otPay + adjNet, payDate };
  }, [employee, totals.paid, approvedOtMins, logs, customStart, customEnd, lateForgivenKeys, scDistribution, contextSCDist]);

  function openEdit(log, field) {
    setEditingCell({ dateStr:log.dateStr, dayName:log.dayName, weekStartStr:log.weekStartStr, field });
    if (field === 'schedule') { setEditSchedIn(log.sInStr); setEditSchedOut(log.sOutStr); }
    else { setEditInTime(log.record?.inTime||''); setEditOutTime(log.record?.outTime||''); }
  }

  function saveSchedule(inVal, outVal) {
    const inTime = inVal !== undefined ? inVal : editSchedIn;
    const outTime = outVal !== undefined ? outVal : editSchedOut;
    const currentWeekSched = getWeekSchedule(employee, editingCell.weekStartStr);
    const newSched = { ...currentWeekSched };
    newSched[editingCell.dayName] = { in: inTime, out: outTime, isOff: !inTime };
    saveWeekSchedule(employee.id, editingCell.weekStartStr, newSched);
    setEditingCell(null);
  }

  function handleSchedInChange(val) {
    setEditSchedIn(val);
    if (!val) { setEditSchedOut(''); }
    else { const inIdx = SCHED_SLOTS.indexOf(val); const outIdx = inIdx + 9; const autoOut = outIdx < SCHED_SLOTS.length ? SCHED_SLOTS[outIdx] : SCHED_SLOTS[SCHED_SLOTS.length - 1]; setEditSchedOut(autoOut); }
  }

  function saveAttendance() {
    const inStr = editInTime.trim(), outStr = editOutTime.trim();
    let paidMinutes = inStr && outStr ? calcMins(inStr, outStr) : 0;
    if (paidMinutes >= 300) paidMinutes -= 60;
    updateStaffRecord(getEmployeeMatchKey(employee), editingCell.dateStr, { inTime:inStr, outTime:outStr, paidMinutes, missingClockOut:!!inStr && !outStr });
    setEditingCell(null);
  }

  function handleSaveRate(e) {
    e.preventDefault();
    const parsed = parseFloat(newRate);
    if (isNaN(parsed) || parsed <= 0 || !rateEffDate) return;
    updateEmployeeRate(employee.id, parsed, rateEffDate, rateNote.trim());
    setNewRate(''); setRateEffDate(''); setRateNote(''); setShowRateForm(false);
  }

  const fieldLabel = (text) => (
    <div style={{ fontSize:10, fontWeight:700, color:C.text3, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:5 }}>{text}</div>
  );

  // ─── Render: Activity Log ─────────────────────────────────────────
  const renderLog = () => (
    <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
      {/* Summary metrics */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:6 }}>
        <MetricCardT label="Scheduled" value={minsToHours(totals.scheduled)} />
        <MetricCardT label="Login Hrs" value={minsToHours(totals.login)} />
        <MetricCardT label="Paid Hrs"  value={minsToHours(totalPaidWithOT)} />
        <MetricCardT label="Present"   value={totals.present} color={C.green} />
        <MetricCardT label="Absences"  value={totals.absences} color={totals.absences>0?C.red:C.text1} />
        <MetricCardT label="Late"      value={totals.late} color={totals.late>0?C.amber:C.text1} />
      </div>

      {/* Daily Activity cards */}
      <div style={{ ...glass(), overflow:'hidden' }}>
        <div style={{ padding:'10px 14px', borderBottom:`1px solid ${C.border}`, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <span style={{ fontSize:12, fontWeight:700, color:C.text1 }}>Daily Activity</span>
          <span style={{ fontSize:9, color:C.text3 }}>Tap Scheduled or Time to edit</span>
        </div>
        <div style={{ display:'flex', flexDirection:'column', gap:8, padding:'10px 12px' }}>
          {logs.map((log, i) => {
            const isEditSched = editingCell?.dateStr===log.dateStr && editingCell?.field==='schedule';
            const isEditAttn  = editingCell?.dateStr===log.dateStr && editingCell?.field==='attendance';
            return (
              <div key={i} style={{
                padding:'10px 12px', borderRadius:10, background:C.glass2,
                border: `1px solid ${isEditSched||isEditAttn ? C.borderLit : C.border}`,
                display:'flex', flexDirection:'column', gap:8,
              }}>
                {/* Day header */}
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <div style={{ fontSize:13, fontWeight:700, color:C.text1 }}>{log.date}</div>
                  <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                    <div style={{ fontSize:9, fontWeight:600, color:C.text3 }}>
                      <span>{log.schedMins>0 ? minsToHours(log.schedMins) : '—'}</span>
                      <span style={{ margin:'0 3px', opacity:0.3 }}>|</span>
                      <span style={{ color:log.paidMins>0?C.green:'inherit' }}>{log.paidMins>0 ? minsToHours(log.paidMins) : '—'}</span>
                    </div>
                    <StatusBadgeT status={log.status} />
                  </div>
                </div>

                {/* Schedule + Time row */}
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                  {/* Schedule */}
                  <div onClick={() => !isEditSched && openEdit(log,'schedule')} style={{
                    padding:'10px', borderRadius:8, background:C.glass, border:`1px solid ${isEditSched ? C.accent : C.border}`,
                    cursor:'pointer', minHeight: isEditSched ? 'auto' : 52,
                    display:'flex', flexDirection:'column', gap: isEditSched ? 6 : 4, justifyContent:'center',
                  }}>
                    {!isEditSched ? (
                      <>
                        <div style={{ fontSize:8, fontWeight:700, color:C.text3, textTransform:'uppercase', letterSpacing:'0.05em' }}>Scheduled</div>
                        <div style={{ fontSize:11, color:C.accent, fontWeight:600 }}>{log.scheduled}</div>
                      </>
                    ) : (
                      <>
                        <div style={{ fontSize:9, fontWeight:600, color:C.text3 }}>Scheduled</div>
                        <div style={{ display:'flex', alignItems:'center', gap:4 }}>
                          <SchedDropdown value={editSchedIn} onChange={handleSchedInChange} placeholder="Off" />
                          {editSchedIn && <><span style={{ color:C.text3, fontSize:10 }}>–</span><SchedDropdown value={editSchedOut} onChange={setEditSchedOut} placeholder="Out" /></>}
                        </div>
                        <div style={{ display:'flex', gap:4 }}>
                          <button onClick={() => saveSchedule()} style={{ flex:1, padding:'5px 8px', background:C.accent, border:'none', borderRadius:6, color:'#fff', fontSize:10, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:3 }}><Check size={10}/>Save</button>
                          <button onClick={() => setEditingCell(null)} style={{ padding:'5px 8px', background:C.glass2, border:`1px solid ${C.border}`, borderRadius:6, color:C.text2, fontSize:10, cursor:'pointer' }}>Cancel</button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Time In/Out */}
                  <div onClick={() => !isEditAttn && openEdit(log,'attendance')} style={{
                    padding:'10px', borderRadius:8, background:C.glass, border:`1px solid ${isEditAttn ? C.accent : C.border}`,
                    cursor:'pointer', minHeight: isEditAttn ? 'auto' : 52,
                    display:'flex', flexDirection:'column', gap: isEditAttn ? 6 : 4, justifyContent:'center',
                  }}>
                    {!isEditAttn ? (
                      <>
                        <div style={{ fontSize:8, fontWeight:700, color:C.text3, textTransform:'uppercase', letterSpacing:'0.05em' }}>Time In/Out</div>
                        <div style={{ fontSize:11, color:log.timeInOut==='—'?C.text3:C.accent, fontWeight:log.timeInOut==='—'?400:600 }}>{log.timeInOut}</div>
                        {log.paidMins > 0 && (
                          <div style={{ fontSize:9, fontWeight:600, color:C.green, display:'flex', alignItems:'center', gap:3 }}>
                            Paid: {minsToHours(log.otStatus==='approved' ? log.paidMins+log.otMins : log.paidMins)}
                            {log.otMins > 0 && (
                              <button onClick={e => { e.stopPropagation(); setExpandedOT(expandedOT===log.otKey ? null : log.otKey); }}
                                style={{ background:'none', border:'none', cursor:'pointer', padding:0, color: log.otStatus==='approved' ? C.green : '#60a5fa', fontSize:8, fontWeight:700 }}>
                                +{minsToHours(log.otMins)}
                              </button>
                            )}
                          </div>
                        )}
                        {expandedOT === log.otKey && (
                          <div style={{ display:'flex', gap:3 }} onClick={e => e.stopPropagation()}>
                            {log.otStatus !== 'approved' && (
                              <button onClick={() => { approveOT(log.otKey); setExpandedOT(null); }}
                                style={{ padding:'2px 6px', background:C.greenBg, border:`1px solid ${C.green}`, borderRadius:5, color:C.green, fontSize:9, fontWeight:700, cursor:'pointer' }}>Approve OT</button>
                            )}
                            {log.otStatus === 'approved' && (
                              <button onClick={() => { rejectOT(log.otKey); setExpandedOT(null); }}
                                style={{ padding:'2px 6px', background:'rgba(96,165,250,0.1)', border:'1px solid rgba(96,165,250,0.3)', borderRadius:5, color:'#60a5fa', fontSize:9, fontWeight:700, cursor:'pointer' }}>Reject OT</button>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div style={{ fontSize:9, fontWeight:600, color:C.text3 }}>Time In/Out</div>
                        <div style={{ display:'flex', alignItems:'center', gap:4 }}>
                          <input value={editInTime} onChange={e=>setEditInTime(e.target.value)} placeholder="10:45 AM" style={{ flex:1, padding:'5px 8px', background:C.glass2, border:`1px solid ${C.accent}`, borderRadius:6, color:C.text1, fontSize:10, outline:'none', minWidth:0 }} />
                          <span style={{ color:C.text3, fontSize:10 }}>–</span>
                          <input value={editOutTime} onChange={e=>setEditOutTime(e.target.value)} placeholder="8:05 PM" style={{ flex:1, padding:'5px 8px', background:C.glass2, border:`1px solid ${C.accent}`, borderRadius:6, color:C.text1, fontSize:10, outline:'none', minWidth:0 }} />
                        </div>
                        <div style={{ display:'flex', gap:4 }}>
                          <button onClick={saveAttendance} style={{ flex:1, padding:'5px 8px', background:C.accent, border:'none', borderRadius:6, color:'#fff', fontSize:10, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:3 }}><Check size={10}/>Save</button>
                          <button onClick={() => setEditingCell(null)} style={{ padding:'5px 8px', background:C.glass2, border:`1px solid ${C.border}`, borderRadius:6, color:C.text2, fontSize:10, cursor:'pointer' }}>Cancel</button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Adjustments */}
      {(() => {
        const periodAdj = (employee.adjustments || []).filter(a => a.date >= customStart && a.date <= customEnd);
        const periodAdjIncome = periodAdj.filter(a => a.type === 'income').reduce((s, a) => s + a.amount, 0);
        const periodAdjDed = periodAdj.filter(a => a.type === 'deduction').reduce((s, a) => s + a.amount, 0);
        const defaultDate = (() => {
          const today = format(new Date(), 'yyyy-MM-dd');
          if (today >= customStart && today <= customEnd) return today;
          return customStart;
        })();

        return (
          <div ref={adjSectionRef} style={{ ...glass(), overflow:'hidden' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 14px' }}>
              <div onClick={() => { setAdjExpanded(e => { if (!e) setTimeout(() => adjSectionRef.current?.scrollIntoView({ behavior:'smooth', block:'start' }), 50); return !e; }); }}
                style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', userSelect:'none', flex:1, minWidth:0 }}>
                <span style={{ fontSize:10, fontWeight:700, color:C.accent, textTransform:'uppercase', letterSpacing:'0.08em' }}>Adjustments</span>
                <span style={{ display:'flex', gap:6, fontSize:10 }}>
                  {periodAdjIncome > 0 && <span style={{ color:C.green, fontWeight:700 }}>+₱{periodAdjIncome.toFixed(2)}</span>}
                  {periodAdjDed > 0 && <span style={{ color:C.red, fontWeight:700 }}>−₱{periodAdjDed.toFixed(2)}</span>}
                </span>
                <ChevronDown size={14} color={C.text3} style={{ transform:adjExpanded?'rotate(180deg)':'none', transition:'0.2s', flexShrink:0 }} />
              </div>
              <button onClick={e => { e.stopPropagation(); setAdjExpanded(true); setShowAdjForm(f=>!f); setAdjType('income'); setAdjLabel(''); setAdjAmount(''); setAdjDate(defaultDate); }}
                style={{ padding:'4px 10px', background:showAdjForm?C.glass3:C.accent, border:'none', borderRadius:7, color:'#fff', fontSize:11, fontWeight:700, cursor:'pointer', flexShrink:0 }}>
                {showAdjForm ? 'Cancel' : '+ Add'}
              </button>
            </div>

            {adjExpanded && (
              <div style={{ padding:'0 14px 12px', display:'flex', flexDirection:'column', gap:10 }}>
                {showAdjForm && (
                  <div style={{ padding:'10px', background:C.glass2, borderRadius:8, border:`1px solid ${C.border}`, display:'flex', flexDirection:'column', gap:8 }}>
                    <div style={{ display:'flex', gap:0, background:C.glass, borderRadius:7, padding:2, width:'fit-content' }}>
                      <button onClick={() => setAdjType('income')} style={{ padding:'5px 14px', border:'none', borderRadius:6, fontSize:11, fontWeight:600, cursor:'pointer', background:adjType==='income'?C.green:'transparent', color:adjType==='income'?'#000':C.text3 }}>+ Income</button>
                      <button onClick={() => setAdjType('deduction')} style={{ padding:'5px 14px', border:'none', borderRadius:6, fontSize:11, fontWeight:600, cursor:'pointer', background:adjType==='deduction'?C.red:'transparent', color:adjType==='deduction'?'#fff':C.text3 }}>− Deduction</button>
                    </div>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr', gap:8 }}>
                      <div><div>{fieldLabel('Label')}</div><input style={inputStyle} value={adjLabel} onChange={e=>setAdjLabel(e.target.value)} placeholder="e.g. Performance Bonus" /></div>
                      <div><div>{fieldLabel('Amount (₱)')}</div><input style={inputStyle} type="number" step="0.01" min="0" value={adjAmount} onChange={e=>setAdjAmount(e.target.value)} placeholder="0.00" /></div>
                      <div ref={adjDateRef} style={{ position:'relative' }}>
                        <div>{fieldLabel('Date')}</div>
                        <button type="button" onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          const spaceBelow = window.innerHeight - r.bottom;
                          setAdjCalPos({ top: r.top, left: r.left, btnHeight: r.height, above: spaceBelow < 340 });
                          setAdjDateOpen(o => !o);
                        }} style={{ ...inputStyle, display:'flex', alignItems:'center', gap:6, cursor:'pointer', width:'100%' }}>
                          <Calendar size={11} color={C.accent} />
                          <span style={{ color:adjDate?C.text1:C.text3 }}>{adjDate ? format(new Date(adjDate+'T00:00:00'), 'MMM d, yyyy') : 'Select date'}</span>
                        </button>
                        {adjDateOpen && adjCalPos && createPortal(
                          <div ref={adjCalRef} style={{ position:'fixed', zIndex:4000, background:'#111116', border:`1px solid ${C.border}`, borderRadius:12, padding:'14px 16px', boxShadow:'0 8px 24px rgba(0,0,0,0.7)', minWidth:260, ...(adjCalPos.above ? { bottom:window.innerHeight-adjCalPos.top+3 } : { top:adjCalPos.top+adjCalPos.btnHeight+3 }), left:adjCalPos.left }}>
                            <MiniCalendar rangeStart={adjDate?new Date(adjDate+'T00:00:00'):null} rangeEnd={adjDate?new Date(adjDate+'T00:00:00'):null} onDateClick={(d) => { setAdjDate(format(d,'yyyy-MM-dd')); setAdjDateOpen(false); }} />
                          </div>, document.body
                        )}
                      </div>
                    </div>
                    <div style={{ display:'flex', gap:6, justifyContent:'flex-end' }}>
                      <button onClick={() => setShowAdjForm(false)} style={{ padding:'6px 12px', background:C.glass2, border:`1px solid ${C.border}`, borderRadius:7, color:C.text2, fontSize:11, cursor:'pointer' }}>Cancel</button>
                      <button onClick={() => { if (!adjLabel.trim() || !adjAmount || !adjDate) return; addAdjustment(employee.id, { type:adjType, label:adjLabel.trim(), amount:parseFloat(adjAmount), date:adjDate }); setShowAdjForm(false); }}
                        style={{ padding:'6px 14px', background:adjType==='income'?C.green:C.red, border:'none', borderRadius:7, color:adjType==='income'?'#000':'#fff', fontSize:11, fontWeight:700, cursor:'pointer' }}>Add {adjType==='income'?'Income':'Deduction'}</button>
                    </div>
                  </div>
                )}
                {periodAdj.length === 0 ? (
                  <div style={{ padding:'6px 0', fontSize:11, color:C.text3, textAlign:'center' }}>No adjustments in this period.</div>
                ) : (
                  <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
                    {[...periodAdj].sort((a,b) => new Date(b.date)-new Date(a.date)).map(adj => (
                      <div key={adj.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 10px', background:C.glass2, borderRadius:8, border:`1px solid ${C.border}` }}>
                        <span style={{ padding:'2px 7px', borderRadius:99, fontSize:10, fontWeight:700, background:adj.type==='income'?C.greenBg:C.redBg, color:adj.type==='income'?C.green:C.red }}>{adj.type==='income'?'+':'−'}₱{adj.amount.toFixed(2)}</span>
                        <span style={{ flex:1, fontSize:12, fontWeight:600, color:C.text1, minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{adj.label}</span>
                        <span style={{ fontSize:10, color:C.text3, flexShrink:0 }}>{format(new Date(adj.date+'T00:00:00'), 'MMM d, yyyy')}</span>
                        <button onClick={() => removeAdjustment(employee.id, adj.id)} style={{ padding:'2px 4px', background:'none', border:'none', cursor:'pointer', color:C.text3, flexShrink:0, borderRadius:4 }}
                          onMouseEnter={e => { e.currentTarget.style.background = C.redBg; e.currentTarget.style.color = C.red; }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = C.text3; }}>
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );

  // ─── Render: Profile ──────────────────────────────────────────────
  const renderProfile = () => (
    <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
      {/* Employee Info */}
      <div style={{ ...glass(), padding:'14px', display:'flex', flexDirection:'column', gap:10 }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div style={{ fontSize:10, fontWeight:700, color:C.accent, textTransform:'uppercase', letterSpacing:'0.08em' }}>Employee Info</div>
          {saveStatus === 'saving' && <span style={{ fontSize:10, color:C.amber, fontWeight:600 }}>Saving…</span>}
          {saveStatus === 'saved' && <span style={{ fontSize:10, color:C.green, fontWeight:600 }}>Saved ✓</span>}
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
          <div><div>{fieldLabel('First Name')}</div><input style={inputStyle} value={profFirstName} onChange={e=>setProfFirstName(e.target.value)} placeholder="First Name" /></div>
          <div><div>{fieldLabel('Last Name')}</div><input style={inputStyle} value={profLastName} onChange={e=>setProfLastName(e.target.value)} placeholder="Last Name" /></div>
          <div><div>{fieldLabel('Nickname')}</div><input style={inputStyle} value={profNickname} onChange={e=>setProfNickname(e.target.value)} placeholder="e.g. Yuri" /></div>
          <div><div>{fieldLabel('Role')}</div><input style={inputStyle} value={profRole} onChange={e=>setProfRole(e.target.value)} placeholder="e.g. Barista" /></div>
          <div ref={statusRef} style={{ position:'relative' }}>
            <div>{fieldLabel('Status')}</div>
            <button type="button" onClick={() => setStatusOpen(o=>!o)}
              style={{ ...selectStyle, display:'flex', alignItems:'center', justifyContent:'space-between', cursor:'pointer', width:'100%' }}>
              <span>{{'full-time':'Full-Time','part-time':'Part-Time','probationary':'Probationary','contractual':'Contractual'}[profStatus]}</span>
              <ChevronDown size={10} color={C.text3} />
            </button>
            {statusOpen && (
              <div style={{ position:'absolute', top:'calc(100% + 3px)', left:0, right:0, zIndex:300, background:'#111116', border:`1px solid ${C.accent}`, borderRadius:8, overflow:'hidden', boxShadow:'0 8px 24px rgba(0,0,0,0.7)' }}>
                {['full-time','part-time','probationary','contractual'].map(opt => (
                  <div key={opt} onClick={() => { setProfStatus(opt); setStatusOpen(false); }}
                    onMouseEnter={() => setHoveredStatus(opt)} onMouseLeave={() => setHoveredStatus(null)}
                    style={{ padding:'8px 12px', fontSize:12, fontWeight:profStatus===opt?700:400, color:profStatus===opt?C.accent:hoveredStatus===opt?C.text1:C.text2, background:profStatus===opt?C.accentBg:hoveredStatus===opt?C.glass2:'transparent', cursor:'pointer', transition:'0.12s' }}>
                    <span style={{ width:6, height:6, borderRadius:'50%', display:'inline-block', marginRight:8, background:profStatus===opt?C.accent:'transparent', border:profStatus===opt?'none':`1px solid ${C.border}` }} />
                    {{'full-time':'Full-Time','part-time':'Part-Time','probationary':'Probationary','contractual':'Contractual'}[opt]}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div ref={hireDateRef} style={{ position:'relative' }}>
            <div>{fieldLabel('Hire Date')}</div>
            <button type="button" onClick={() => setHireDateOpen(o=>!o)}
              style={{ ...inputStyle, display:'flex', alignItems:'center', gap:6, cursor:'pointer', width:'100%' }}>
              <Calendar size={11} color={C.accent} />
              <span style={{ color:profHireDate?C.text1:C.text3 }}>{profHireDate ? format(new Date(profHireDate+'T00:00:00'),'MMM d, yyyy') : 'Select date'}</span>
            </button>
            {hireDateOpen && (
              <div style={{ position:'absolute', top:'calc(100% + 3px)', left:0, zIndex:300, background:'#111116', border:`1px solid ${C.border}`, borderRadius:12, padding:'14px 16px', boxShadow:'0 8px 24px rgba(0,0,0,0.7)', minWidth:260 }}>
                <MiniCalendar rangeStart={profHireDate?new Date(profHireDate+'T00:00:00'):null} rangeEnd={profHireDate?new Date(profHireDate+'T00:00:00'):null} onDateClick={(d) => { setProfHireDate(format(d,'yyyy-MM-dd')); setHireDateOpen(false); }} />
              </div>
            )}
          </div>
          <div><div>{fieldLabel('Mobile')}</div><input style={inputStyle} value={profMobile} onChange={e=>setProfMobile(e.target.value)} placeholder="+63 9xx xxx xxxx" /></div>
          <div><div>{fieldLabel('Email')}</div><input type="email" style={inputStyle} value={profEmail} onChange={e=>setProfEmail(e.target.value)} placeholder="name@email.com" /></div>
          <div><div>{fieldLabel('Bank')}</div><input style={inputStyle} value={profBankName} onChange={e=>setProfBankName(e.target.value)} placeholder="e.g. BDO, GCash" /></div>
          <div><div>{fieldLabel('Account No.')}</div><input style={inputStyle} value={profBankAcct} onChange={e=>setProfBankAcct(e.target.value)} placeholder="Account number" /></div>
        </div>
      </div>

      {/* SC Settings */}
      <div style={{ ...glass(), padding:'14px', display:'flex', flexDirection:'column', gap:8 }}>
        <div style={{ fontSize:10, fontWeight:700, color:C.accent, textTransform:'uppercase', letterSpacing:'0.08em' }}>Service Charge</div>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div>
            <div style={{ fontSize:12, fontWeight:600, color:C.text1, marginBottom:2 }}>Participation</div>
            <div style={{ fontSize:10, color:C.text3 }}>Include in SC distribution</div>
          </div>
          <div onClick={() => setProfSCEnabled(e=>!e)} style={{ cursor:'pointer', display:'flex', alignItems:'center', gap:8 }}>
            <div style={{ width:40, height:22, borderRadius:11, position:'relative', transition:'0.2s', background:profSCEnabled?C.green:C.glass3 }}>
              <div style={{ width:18, height:18, borderRadius:'50%', background:'#fff', position:'absolute', top:2, left:profSCEnabled?20:2, transition:'left 0.2s' }} />
            </div>
            <span style={{ fontSize:11, fontWeight:600, color:profSCEnabled?C.green:C.text3 }}>{profSCEnabled?'Enabled':'Disabled'}</span>
          </div>
        </div>
        <div ref={scDateRef} style={{ position:'relative' }}>
          <div style={{ fontSize:10, fontWeight:600, color:C.text3, marginBottom:4 }}>Start Date (optional)</div>
          <button type="button" onClick={() => setScDateOpen(o=>!o)}
            style={{ ...inputStyle, display:'flex', alignItems:'center', gap:6, cursor:'pointer', width:'100%' }}>
            <Calendar size={11} color={C.accent} />
            <span style={{ color:profSCStartDate?C.text1:C.text3 }}>{profSCStartDate ? format(new Date(profSCStartDate+'T00:00:00'),'MMM d, yyyy') : 'No minimum date'}</span>
            {profSCStartDate && <X size={12} color={C.text3} style={{ marginLeft:'auto' }} onClick={e => { e.stopPropagation(); setProfSCStartDate(''); }} />}
          </button>
          {scDateOpen && (
            <div style={{ position:'absolute', top:'calc(100%+3px)', left:0, zIndex:300, background:'#111116', border:`1px solid ${C.border}`, borderRadius:12, padding:'14px 16px', boxShadow:'0 8px 24px rgba(0,0,0,0.7)', minWidth:260 }}>
              <MiniCalendar rangeStart={profSCStartDate?new Date(profSCStartDate+'T00:00:00'):null} rangeEnd={profSCStartDate?new Date(profSCStartDate+'T00:00:00'):null} onDateClick={(d) => { setProfSCStartDate(format(d,'yyyy-MM-dd')); setScDateOpen(false); }} />
            </div>
          )}
        </div>
      </div>

      {/* Rate */}
      <div style={{ ...glass(), overflow:'hidden' }}>
        <div style={{ padding:'12px 14px', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div>
            <div style={{ fontSize:10, fontWeight:700, color:C.text3, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:4 }}>Current Rate</div>
            <div style={{ fontSize:22, fontWeight:800, color:C.accent }}>₱{(employee.rate||0).toFixed(2)}<span style={{ fontSize:12, color:C.text3, fontWeight:400 }}>/hr</span></div>
          </div>
          <button onClick={() => { setShowRateForm(f=>!f); setNewRate(''); setRateEffDate(''); setRateNote(''); }}
            style={{ padding:'7px 14px', background:showRateForm?C.glass3:C.accent, border:'none', borderRadius:8, color:'#fff', fontSize:12, fontWeight:700, cursor:'pointer' }}>
            {showRateForm ? 'Cancel' : '+ Set New'}
          </button>
        </div>
        {showRateForm && (
          <form onSubmit={handleSaveRate} style={{ padding:'12px 14px', borderTop:`1px solid ${C.border}`, display:'flex', flexDirection:'column', gap:10, background:C.glass }}>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
              <div><div>{fieldLabel('New Rate (₱/hr)')}</div><input type="number" step="0.01" min="0" required value={newRate} onChange={e=>setNewRate(e.target.value)} placeholder="55.00" style={inputStyle} /></div>
              <div><div>{fieldLabel('Effective Date')}</div><input type="date" required value={rateEffDate} onChange={e=>setRateEffDate(e.target.value)} style={inputStyle} /></div>
            </div>
            <div><div>{fieldLabel('Note (optional)')}</div><input value={rateNote} onChange={e=>setRateNote(e.target.value)} placeholder="e.g. Annual increase" style={inputStyle} /></div>
            <button type="submit" style={{ padding:'9px', background:C.accent, border:'none', borderRadius:8, color:'#fff', fontSize:13, fontWeight:700, cursor:'pointer' }}>Save Rate Change</button>
          </form>
        )}
        <div style={{ borderTop:`1px solid ${C.border}` }}>
          <div style={{ padding:'8px 14px', fontSize:10, fontWeight:700, color:C.text3, textTransform:'uppercase', letterSpacing:'0.05em' }}>Rate History</div>
          {(employee.rateHistory||[]).length===0
            ? <div style={{ padding:'10px 14px', fontSize:12, color:C.text3 }}>No history yet.</div>
            : [...(employee.rateHistory||[])].sort((a,b)=>new Date(b.effectiveDate)-new Date(a.effectiveDate)).map((h,i)=>(
              <div key={i} style={{ padding:'10px 14px', borderTop:`1px solid ${C.border}`, display:'flex', alignItems:'center', gap:12 }}>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:14, fontWeight:700, color:i===0?C.accent:C.text1 }}>₱{Number(h.rate).toFixed(2)}/hr {i===0&&<span style={{ marginLeft:8, fontSize:10, background:C.accentBg, color:C.accent, padding:'2px 7px', borderRadius:99, fontWeight:700 }}>Current</span>}</div>
                  {h.note&&<div style={{ fontSize:11, color:C.text3, marginTop:2 }}>{h.note}</div>}
                </div>
                <div style={{ textAlign:'right', flexShrink:0 }}>
                  <div style={{ fontSize:11, fontWeight:600, color:C.text2 }}>Effective</div>
                  <div style={{ fontSize:12, fontWeight:700, color:C.text1 }}>{new Date(h.effectiveDate+'T00:00:00').toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'})}</div>
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Delete */}
      {!confirmDelete
        ? <button onClick={()=>setConfirmDelete(true)} style={{ padding:'11px', background:C.redBg, border:`1px solid rgba(240,128,128,0.2)`, borderRadius:12, color:C.red, fontSize:13, fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:8 }}><Trash2 size={14}/>Remove Employee</button>
        : <div style={{ ...glass(), border:`1px solid rgba(240,128,128,0.25)`, padding:14 }}>
            <div style={{ fontSize:13, fontWeight:600, color:C.red, marginBottom:4 }}>Are you sure?</div>
            <div style={{ fontSize:11, color:C.text3, marginBottom:10 }}>This will permanently remove {getEmployeeDisplayName(employee)}.</div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setConfirmDelete(false)} style={{ flex:1, padding:'8px', background:C.glass2, border:`1px solid ${C.border}`, borderRadius:8, color:C.text1, fontSize:12, fontWeight:600, cursor:'pointer' }}>Cancel</button>
              <button onClick={()=>{ deleteEmployee(employee.id); onClose(); }} style={{ flex:1, padding:'8px', background:C.red, border:'none', borderRadius:8, color:'#fff', fontSize:12, fontWeight:700, cursor:'pointer' }}>Delete</button>
            </div>
          </div>
      }
    </div>
  );

  const inner = (
    <div style={{ display:'flex', flexDirection:'column', overflow:'hidden', height:'100%', background:C.bg }}>
      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', gap:10, padding:'12px 14px', borderBottom:`1px solid ${C.border}`, flexShrink:0 }}>
        <div style={{
          width:36, height:36, borderRadius:'50%', flexShrink:0,
          background:`linear-gradient(135deg, ${C.accentG}, ${C.accentBg})`,
          border:`2px solid ${C.accent}`,
          display:'flex', alignItems:'center', justifyContent:'center',
          fontSize:14, fontWeight:800, color:C.accent,
        }}>{getEmployeeDisplayName(employee)[0]}</div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontSize:14, fontWeight:700, color:C.text1 }}>{getEmployeeDisplayName(employee)}</div>
          <div style={{ fontSize:11, color:C.text3 }}>{employee.role||'Staff'} · ₱{(employee.rate||0).toFixed(2)}/hr</div>
        </div>
        <button onClick={onClose} style={{
          width:30, height:30, borderRadius:8, background:C.glass2,
          border:`1px solid ${C.border}`, color:C.text2,
          display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer',
        }}><X size={15}/></button>
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', alignItems:'center', borderBottom:`1px solid ${C.border}`, flexShrink:0 }}>
        {[{id:'log',label:'Activity Log',icon:<Clock size={12}/>},{id:'profile',label:'Profile',icon:<User size={12}/>}].map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{
            display:'flex', alignItems:'center', gap:5, padding:'10px 14px',
            fontSize:12, fontWeight:600, background:'none', border:'none', cursor:'pointer',
            color:activeTab===tab.id?C.accent:C.text3,
            borderBottom:`2px solid ${activeTab===tab.id?C.accent:'transparent'}`,
            transition:'all 0.15s', whiteSpace:'nowrap',
          }}>{tab.icon}{tab.label}</button>
        ))}
        {activeTab === 'log' && (
          <div style={{ marginLeft:'auto', paddingRight:12, display:'flex', alignItems:'center', gap:8 }}>
            <button onClick={() => setProfilePayslip(true)} style={{
              padding:'5px 10px', borderRadius:8, background:C.glass2,
              border:`1px solid ${C.border}`, color:C.text2, fontSize:11, fontWeight:600, cursor:'pointer',
              display:'flex', alignItems:'center', gap:4,
            }}>🧾 Payslip</button>
            <DateRangePicker value="custom" customOnly={true} customStart={customStart} customEnd={customEnd} onChange={handleRangeChange} />
          </div>
        )}
      </div>

      {/* Summary strip */}
      {activeTab === 'log' && (
        <div style={{ padding:'8px 14px', background:C.glass, borderBottom:`1px solid ${C.border}`, display:'flex', alignItems:'center', gap:12, flexShrink:0, flexWrap:'wrap' }}>
          {(() => {
            const paidDisplay = totalPaidWithOT;
            const diff = paidDisplay - totals.scheduled;
            return [
              ['Scheduled', minsToHours(totals.scheduled), C.text1],
              ['Paid Hrs',  minsToHours(paidDisplay), C.green],
              ['Diff.', diff===0?'0h':(diff<0?`-${minsToHours(Math.abs(diff))}`:'+'+minsToHours(diff)), diff<0?C.red:diff>0?C.green:C.text1],
            ].map(([l,v,c]) => (
              <div key={l}><div style={{ fontSize:9, color:C.text3, textTransform:'uppercase', letterSpacing:'0.05em' }}>{l}</div><div style={{ fontSize:12, fontWeight:800, color:c }}>{v}</div></div>
            ));
          })()}
          <div style={{ marginLeft:'auto', textAlign:'right' }}>
            <div style={{ fontSize:9, color:C.text3, textTransform:'uppercase', letterSpacing:'0.05em' }}>Est. Pay</div>
            <div style={{ fontSize:12, fontWeight:800, color:C.accent }}>₱{totalEarnings}</div>
          </div>
        </div>
      )}

      {/* Content */}
      <div style={{ flex:1, overflowY:'auto', padding:'12px 14px', display:'flex', flexDirection:'column', gap:10, minHeight:0 }}>
        {activeTab==='log'     && renderLog()}
        {activeTab==='profile' && renderProfile()}
      </div>
    </div>
  );

  return (
    <>
      {profilePayslip && (
        <PayslipModal
          ep={payslipEp}
          periodLabel={`${format(new Date(customStart+'T00:00:00'), 'MMM d')} – ${format(new Date(customEnd+'T00:00:00'), 'MMM d, yyyy')}`}
          onClose={() => setProfilePayslip(false)}
        />
      )}
      <div style={{ position:'fixed', inset:0, zIndex:2000, background:C.bg, display:'flex', flexDirection:'column', overflow:'hidden' }}>{inner}</div>
    </>
  );
}
