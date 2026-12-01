import { useFormDraft } from '../lib/useFormDraft';
import { requestLeave } from '../lib/navigationSafety';
import { changedFields } from '../lib/safeMerge';
import { beginSave, finishSave } from '../lib/saveStatus';
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Edit2, Trash2, Clock, ChevronDown, Check, User, Calendar, Archive, ArchiveRestore } from 'lucide-react';
import PayslipModal from './PayslipModal';
import { format, differenceInMinutes, parse, eachDayOfInterval, startOfWeek } from 'date-fns';
import { useApp } from '../context/AppContext';
import DateRangePicker, { MiniCalendar } from './DateRangePicker';
import { getDateRange, getEmployeeDisplayName, getEmployeeMatchKey, getRateForDate } from '../lib/utils';
import { calcDailyPaid, LATE_THRESHOLD_MINUTES, getTodayPH, computeSCDistribution, getHolidayMultiplier, parseTime, isPaidLeaveDay, PAID_LEAVE_MINUTES } from '../lib/attendanceUtils';

// ─── Helpers ───────────────────────────────────────────────────────────────────
function minsToHours(m) {
  if (!m || m <= 0) return '0h';
  const h = Math.floor(m / 60), min = m % 60;
  return min === 0 ? `${h}h` : `${h}h ${min}m`;
}

// Split a time range "4:00 PM – 12:00 AM" → ["4:00 PM", "12:00 AM"] so it can
// stack across two rows; passthrough for "Off" / "—".
function splitRange(s) {
  if (!s || s === 'Off' || s === '—' || s === '--') return [s];
  const parts = s.split(/\s*[–-]\s*/);
  return parts.length === 2 ? parts : [s];
}

// Compact OT label: "0h 3m" → "+3m", "3h 23m" → "+3h 23m"
function otLabel(m) { return '+' + minsToHours(m).replace(/^0h /, ''); }
function calcMins(inStr, outStr) {
  const i = parseTime(inStr), o = parseTime(outStr);
  if (!i || !o) return 0;
  let d = differenceInMinutes(o, i);
  return d < 0 ? d + 1440 : d;
}

// 11 AM – 11 PM, plus midnight (next day) for schedule
const SCHED_SLOTS = (() => {
  const s = [];
  for (let h = 11; h <= 23; h++) {
    const p = h < 12 ? 'AM' : 'PM', d = h > 12 ? h - 12 : h;
    s.push(`${d}:00 ${p}`);
  }
  s.push('12:00 AM');
  return s;
})();

// ─── Schedule Dropdown (fixed-position to escape modal overflow) ──────────────
function SchedDropdown({ value, onChange, placeholder = '—' }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos]   = useState({ top: 0, left: 0, width: 120 });
  const btnRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const fn = e => { if (!btnRef.current?.contains(e.target) && !listRef.current?.contains(e.target)) setOpen(false); };
    const scrollFn = (e) => {
      if (listRef.current && listRef.current.contains(e.target)) return;
      setOpen(false);
    };
    
    document.addEventListener('mousedown', fn);
    // Use capture phase to catch scrolls on any scrollable parent
    window.addEventListener('scroll', scrollFn, true);
    
    return () => {
      document.removeEventListener('mousedown', fn);
      window.removeEventListener('scroll', scrollFn, true);
    };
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
        style={{ display:'flex', alignItems:'center', gap:4, padding:'5px 9px', background:open?'var(--accent-light)':'var(--surface-2)', border:`1px solid ${open?'var(--accent)':'var(--glass-border)'}`, borderRadius:8, color:value?'var(--accent)':'var(--text-3)', fontSize:11, fontWeight:600, cursor:'pointer', whiteSpace:'nowrap' }}>
        {value || placeholder} <ChevronDown size={10} style={{ transform:open?'rotate(180deg)':'none', transition:'0.15s' }} />
      </button>
      {open && createPortal(
        <div ref={listRef} style={{ position:'fixed', top:pos.top, left:pos.left, width:pos.width, zIndex:4000, background:'var(--bg-2)', border:'1px solid var(--glass-border)', borderRadius:10, maxHeight:200, overflowY:'auto', boxShadow:'var(--shadow-lg)' }}>
          <button onClick={e => { e.stopPropagation(); onChange(''); setOpen(false); }}
            style={{ width:'100%', padding:'7px 12px', fontSize:11, color:'var(--text-3)', background:'none', border:'none', cursor:'pointer', textAlign:'left' }}>— Off —</button>
          {SCHED_SLOTS.map(slot => (
            <button key={slot} onClick={e => { e.stopPropagation(); onChange(slot); setOpen(false); }}
              style={{ width:'100%', padding:'6px 12px', fontSize:11, color:slot===value?'var(--accent)':'var(--text-1)', background:slot===value?'var(--accent-light)':'none', border:'none', cursor:'pointer', textAlign:'left', fontWeight:slot===value?700:400 }}>
              {slot}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

// ─── Status Badge ──────────────────────────────────────────────────────────────
// Split a stored "h:mm a" value into editable parts.
function parseHmmA(v) {
  if (!v) return { digits: '', ampm: 'AM' };
  const m = String(v).trim().match(/^(\d{1,2}:\d{2})\s*(AM|PM)$/i);
  if (m) return { digits: m[1], ampm: m[2].toUpperCase() };
  const ap = String(v).match(/(AM|PM)/i);
  return { digits: String(v).replace(/\s*(AM|PM)/i, '').trim(), ampm: ap ? ap[1].toUpperCase() : 'AM' };
}
// ─── Scroll-wheel column (iOS-style time scrubber) ──────────────────────────
const WHEEL_ITEM = 34, WHEEL_VISIBLE = 3;
function Wheel({ items, value, onChange, width = 46 }) {
  const ref = useRef(null);
  const settle = useRef(null);
  const programmatic = useRef(false);
  const idx = Math.max(0, items.indexOf(value));

  // Center the selected item on mount / external value change (not while the
  // user is scrolling — that path reads the value instead).
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const target = idx * WHEEL_ITEM;
    if (Math.abs(el.scrollTop - target) > 1) {
      programmatic.current = true;
      el.scrollTop = target;
      setTimeout(() => { programmatic.current = false; }, 80);
    }
  }, [idx]);

  const onScroll = () => {
    if (programmatic.current) return;
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const el = ref.current; if (!el) return;
      const i = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollTop / WHEEL_ITEM)));
      if (items[i] !== value) onChange(items[i]);
    }, 90);
  };

  const tapTo = (i) => {
    const el = ref.current; if (!el) return;
    programmatic.current = true;
    el.scrollTo({ top: i * WHEEL_ITEM, behavior: 'smooth' });
    setTimeout(() => { programmatic.current = false; }, 300);
    if (items[i] !== value) onChange(items[i]);
  };

  return (
    <div style={{ position: 'relative', height: WHEEL_ITEM * WHEEL_VISIBLE, width }}>
      <div style={{ position: 'absolute', top: WHEEL_ITEM, height: WHEEL_ITEM, left: 0, right: 0, background: 'var(--accent-light)', borderRadius: 8, pointerEvents: 'none' }} />
      <div ref={ref} className="hide-scrollbar" onScroll={onScroll}
        style={{ height: '100%', overflowY: 'scroll', scrollSnapType: 'y mandatory', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain', position: 'relative' }}>
        <div style={{ height: WHEEL_ITEM }} />
        {items.map((it, i) => (
          <div key={it} onClick={() => tapTo(i)}
            style={{ height: WHEEL_ITEM, display: 'flex', alignItems: 'center', justifyContent: 'center', scrollSnapAlign: 'center', cursor: 'pointer',
              fontSize: it === value ? 16 : 13, fontWeight: it === value ? 700 : 400,
              color: it === value ? 'var(--accent)' : 'var(--text-3)', transition: 'font-size 0.1s, color 0.1s' }}>
            {it}
          </div>
        ))}
        <div style={{ height: WHEEL_ITEM }} />
      </div>
    </div>
  );
}

const HOUR_ITEMS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MIN_ITEMS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const AMPM_ITEMS = ['AM', 'PM'];

// Time scrubber: hour : minute : AM/PM as three scroll wheels. Emits "h:mm a"
// so the existing save logic (calcMins / parse 'h:mm a') is unchanged.
function TimeFieldWheel({ value, onChange }) {
  const { digits, ampm } = parseHmmA(value);
  const [h, m] = digits ? digits.split(':') : ['', ''];
  const hour = h || '12';
  const minute = (m || '00').padStart(2, '0');
  const emit = (hh, mm, ap) => onChange(`${hh}:${mm} ${ap}`);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
      <Wheel items={HOUR_ITEMS} value={hour} onChange={hh => emit(hh, minute, ampm)} width={46} />
      <span style={{ color: 'var(--text-3)', fontWeight: 700, fontSize: 16 }}>:</span>
      <Wheel items={MIN_ITEMS} value={minute} onChange={mm => emit(hour, mm, ampm)} width={46} />
      <Wheel items={AMPM_ITEMS} value={ampm} onChange={ap => emit(hour, minute, ap)} width={50} />
    </div>
  );
}

function StatusBadge({ status, initial }) {
  const map = { PRESENT:['rgba(110,231,168,0.12)','var(--green)'], LATE:['rgba(245,158,11,0.15)','#f59e0b'], ABSENT:['rgba(240,128,128,0.12)','var(--red)'], RDOT:['rgba(167,139,250,0.15)','var(--purple, #a78bfa)'], OFF:['rgba(255,255,255,0.05)','var(--text-3)'] };
  const [bg, color] = map[status] || map.OFF;
  if (initial) {
    return <span title={status||'—'} style={{ background:bg, color, width:22, height:22, borderRadius:6, fontSize:11, fontWeight:700, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>{(status||'—')[0]}</span>;
  }
  return <span style={{ background:bg, color, padding:'3px 8px', borderRadius:6, fontSize:10, fontWeight:700 }}>{status||'—'}</span>;
}

// ─── Metric Card ───────────────────────────────────────────────────────────────
function MetricCard({ label, value, color }) {
  return (
    <div style={{ background:'var(--surface)', border:'1px solid var(--glass-border)', borderRadius:10, padding:'10px', textAlign:'center' }}>
      <div style={{ fontSize:9, color:'var(--text-3)', fontWeight:600, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:5 }}>{label}</div>
      <div style={{ fontSize:16, fontWeight:800, color:color||'var(--text-1)' }}>{value}</div>
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────
export default function EmployeeProfileModal({ employee: employeeProp, onClose: closeModal }) {
  const { employees, staffRecords, transactions, holidays, updateStaffRecord, updateEmployeeSchedule, deleteEmployee, setEmployeeActive, updateEmployeeRate, upsertEmployee, saveWeekSchedule, getWeekSchedule, otApprovals, approveOT, rejectOT, unsetOT, addAdjustment, removeAdjustment, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd, lateForgivenKeys, scDistribution: contextSCDist } = useApp();
  // Always read the LIVE employee from context so schedule changes reflect instantly
  const employee = employees.find(e => e.id === employeeProp.id) || employeeProp;
  const [activeTab, setActiveTab]         = useState('log');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isArchived = employee.active === false;
  // editingCell: { dateStr, dayName, field: 'schedule'|'attendance' }
  const [editingCell, setEditingCell]     = useState(null);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  const todayPHStr = getTodayPH();

  // Editing state
  const [editSchedIn, setEditSchedIn]   = useState('');
  const [editSchedOut, setEditSchedOut] = useState('');
  const [editInTime, setEditInTime]     = useState('');
  const [editOutTime, setEditOutTime]   = useState('');
  const [expandedOT, setExpandedOT]     = useState(null);
  const [showAdjForm, setShowAdjForm] = useState(false);
  const [adjType,    setAdjType]      = useState('income');
  const [adjLabel,   setAdjLabel]     = useState('');
  const [adjAmount,  setAdjAmount]    = useState('');
  const [editingRateIdx, setEditingRateIdx] = useState(-1);
  const [editRateVal, setEditRateVal]       = useState('');
  const [editRateDate, setEditRateDate]     = useState('');
  const [editRateNote, setEditRateNote]     = useState('');
  const [adjDate,    setAdjDate]      = useState('');
  const [adjExpanded, setAdjExpanded] = useState(false);
  const [adjDateOpen, setAdjDateOpen] = useState(false);
  const [adjCalPos, setAdjCalPos] = useState(null); // { top, left, btnHeight, above }
  const adjSectionRef = useRef(null);
  const adjCalRef = useRef(null);
  const [profilePayslip, setProfilePayslip] = useState(false);
  const [payslipEpData, setPayslipEpData] = useState(null);
  const adjDateRef = useRef(null);

  // Profile editing state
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
  // Auto-save state
  const [saveStatus, setSaveStatus]     = useState('idle'); // 'idle' | 'saving' | 'saved'
  const autoSaveTimer = useRef(null);
  const employeeRef   = useRef(employee);
  employeeRef.current = employee; // always keep latest for auto-save closure
  const hireDateRef  = useRef(null);
  const statusRef    = useRef(null);
  const scDateRef    = useRef(null);
  const inputStyle  = { width:'100%', padding:'6px 9px', background:'var(--surface-2)', border:'1px solid var(--glass-border)', borderRadius:7, color:'var(--text-1)', fontSize:12, outline:'none', boxSizing:'border-box', colorScheme:'dark' };
  const selectStyle = { ...inputStyle, appearance:'none', WebkitAppearance:'none', backgroundImage:"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%2394a3b8'/%3E%3C/svg%3E\")", backgroundRepeat:'no-repeat', backgroundPosition:'right 9px center', paddingRight:'26px' };

  // Close custom dropdowns on outside click
  useEffect(() => {
    function handler(e) {
      if (hireDateRef.current && !hireDateRef.current.contains(e.target)) setHireDateOpen(false);
      if (statusRef.current   && !statusRef.current.contains(e.target))   setStatusOpen(false);
      if (adjDateRef.current  && !adjDateRef.current.contains(e.target)
        && !adjCalRef.current?.contains(e.target)) setAdjDateOpen(false);
      if (scDateRef.current   && !scDateRef.current.contains(e.target))   setScDateOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  // Close portal calendar on scroll
  useEffect(() => {
    if (!adjDateOpen) return;
    const close = () => setAdjDateOpen(false);
    window.addEventListener('scroll', close, true);
    return () => window.removeEventListener('scroll', close, true);
  }, [adjDateOpen]);

  const profileOriginal = useRef(employee);
  const profileDraft = { firstName: profFirstName.trim(), lastName: profLastName.trim(), nickname: profNickname.trim(),
    role: profRole.trim(), empStatus: profStatus, department: profDept, hireDate: profHireDate, mobile: profMobile.trim(),
    email: profEmail.trim(), bankName: profBankName.trim(), bankAccount: profBankAcct.trim(),
    scEnabled: profSCEnabled, scStartDate: profSCStartDate };
  const savedDraft = useRef(profileDraft);
  const draftRef = useRef(profileDraft); draftRef.current = profileDraft;
  const saveChain = useRef(Promise.resolve());
  const draftId = `profile-draft:${employee.id}`;
  useEffect(() => () => finishSave(draftId), [draftId]);
  function saveProfile() {
    clearTimeout(autoSaveTimer.current);
    const snapshot = { ...draftRef.current };
    const task = saveChain.current.catch(() => {}).then(async () => {
      const patch = changedFields(savedDraft.current, snapshot);
      if (!Object.keys(patch).length) return true;
      setSaveStatus('saving');
      try {
        await upsertEmployee({ id: employee.id, ...patch }, profileOriginal.current);
        profileOriginal.current = { ...profileOriginal.current, ...patch };
        savedDraft.current = snapshot;
        if (!Object.keys(changedFields(snapshot, draftRef.current)).length) finishSave(draftId);
        setSaveStatus('saved'); return true;
      } catch (error) { setSaveStatus('error'); finishSave(draftId, error); return false; }
    });
    saveChain.current = task;
    return task;
  }
  async function onClose() {
    if (!await requestLeave({ draftIds: [`profile-cell:${employee.id}:${editingCell?.dateStr}:${editingCell?.field}`, `profile-adjustment:${employee.id}`, `profile-rate:${employee.id}`, `profile-rate-edit:${employee.id}:${editingRateIdx}`] })) return;
    if (await saveProfile()) closeModal();
  }
  useEffect(() => {
    if (!Object.keys(changedFields(savedDraft.current, draftRef.current)).length) return;
    beginSave(draftId); setSaveStatus('saving');
    autoSaveTimer.current = setTimeout(saveProfile, 800);
    return () => clearTimeout(autoSaveTimer.current);
  // Field-only drafts preserve server changes to rates, histories and other profile fields.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profFirstName, profLastName, profNickname, profRole, profStatus, profDept, profHireDate, profMobile, profEmail, profBankName, profBankAcct, profSCEnabled, profSCStartDate]);


  // Date range — default to current semi-monthly period, calendar only
  const _now2 = new Date();
  const _d2 = _now2.getDate(), _y2 = _now2.getFullYear(), _m2 = _now2.getMonth();
  const _defaultFrom = _d2 <= 15 ? `${_y2}-${String(_m2+1).padStart(2,'0')}-01` : `${_y2}-${String(_m2+1).padStart(2,'0')}-16`;
  const _defaultTo   = _d2 <= 15 ? `${_y2}-${String(_m2+1).padStart(2,'0')}-15` : `${_y2}-${String(_m2+1).padStart(2,'0')}-${new Date(_y2,_m2+1,0).getDate()}`;
  const customStart = sharedDateStart || _defaultFrom;
  const customEnd   = sharedDateEnd   || _defaultTo;
  async function handleRangeChange(k, cs, ce) {
    if (!await canDiscardCell()) return;
    if (cs) setSharedDateStart(cs); if (ce) setSharedDateEnd(ce); setEditingCell(null);
  }

  // Rate form state
  const [showRateForm, setShowRateForm] = useState(false);
  const [newRate, setNewRate]           = useState('');
  const [rateEffDate, setRateEffDate]   = useState('');
  const [rateNote, setRateNote]         = useState('');
  const canDiscardCell = useFormDraft(editingCell?.field === 'schedule' ? [editSchedIn, editSchedOut] : [editInTime, editOutTime], !!editingCell, `profile-cell:${employee.id}:${editingCell?.dateStr}:${editingCell?.field}`);
  const canDiscardAdjustment = useFormDraft([adjType, adjLabel, adjAmount, adjDate], showAdjForm, `profile-adjustment:${employee.id}`);
  const canDiscardRate = useFormDraft([newRate, rateEffDate, rateNote], showRateForm, `profile-rate:${employee.id}`);
  const canDiscardRateEdit = useFormDraft([editRateVal, editRateDate, editRateNote], editingRateIdx >= 0, `profile-rate-edit:${employee.id}:${editingRateIdx}`);
  async function closeCell() { if (await canDiscardCell()) setEditingCell(null); }
  async function closeAdjustment() { if (await canDiscardAdjustment()) setShowAdjForm(false); }
  async function closeRate() { if (await canDiscardRate()) setShowRateForm(false); }
  async function closeRateEdit() { if (await canDiscardRateEdit()) setEditingRateIdx(-1); }


  // Global ESC key — closes innermost open state first, then the modal
  useEffect(() => {
    function handleEsc(e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (statusOpen)     { setStatusOpen(false);    return; }
      if (hireDateOpen)   { setHireDateOpen(false);  return; }
      if (adjDateOpen)    { setAdjDateOpen(false);   return; }
      if (scDateOpen)     { setScDateOpen(false);    return; }
      if (expandedOT)     { setExpandedOT(null);     return; }
      if (showAdjForm)    { closeAdjustment(); return; }
      if (editingCell)    { closeCell(); return; }
      if (showRateForm)   { closeRate(); return; }
      if (editingRateIdx >= 0) { closeRateEdit(); return; }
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
    let loginMins=0, paidMins=0, preOTmins=0, postOTmins=0;
    let status;
    if (isOff) {
      status = 'OFF';
    } else if (dateStr > todayPHStr) {
      status = '—';
    } else if (dateStr < todayPHStr) {
      status = 'ABSENT'; // past date with no record
    } else {
      // today: only absent if shift has started
      const si = parseTime(sInStr);
      const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
      status = (!si || now >= si) ? 'ABSENT' : '—';
    }
    // RDOT: employee worked on their day off
    let rdotMins = 0, rdotKey = '', rdotStatus = null;
    if (record) {
      if (record.inTime && record.outTime) {
        const result = calcDailyPaid(record, daySched);
        if (isOff) {
          // RDOT: full login duration (calcDailyPaid already handles the
          // punched-break lunch deduction); only counts as paid once approved
          rdotMins = result.paidMins;
          rdotKey = `${getEmployeeMatchKey(employee)}_${dateStr}_rdot`;
          rdotStatus = rdotMins > 0 ? (otApprovals[rdotKey] || 'pending') : null;
          paidMins = rdotStatus === 'approved' ? rdotMins : 0;
        } else {
          loginMins = calcMins(record.inTime, record.outTime);
          paidMins   = result.paidMins;
          preOTmins  = result.preShiftOT;
          postOTmins = result.postShiftOT;
        }
      }
      status = isOff ? 'RDOT' : 'PRESENT';
    }
    // Late flag: clocked in more than 5 min after scheduled start
    const isLate = !isOff && !!(record) && !record.missingClockOut && (() => {
      const ai = parseTime(record?.inTime); const si = parseTime(sInStr);
      return ai && si && differenceInMinutes(ai, si) > LATE_THRESHOLD_MINUTES;
    })();
    if (isLate) status = 'LATE';
    // OT keys synced with Payroll approvals
    const preOtKey  = `${getEmployeeMatchKey(employee)}_${dateStr}_pre`;
    const postOtKey = `${getEmployeeMatchKey(employee)}_${dateStr}`;
    const preOtStatus  = preOTmins > 0 ? (otApprovals[preOtKey] || 'pending') : null;
    const postOtStatus = postOTmins > 0 ? (otApprovals[postOtKey] || 'pending') : null;
    return { dateStr, dayName, weekStartStr, date:format(day,'MMM dd'), status, isOff, isLate, sInStr, sOutStr,
      scheduled:isOff?'Off':`${sInStr} – ${sOutStr}`, schedMins,
      timeInOut:(record?.inTime&&record?.outTime)?`${record.inTime} – ${record.outTime}`:'—',
      loginMins, paidMins, preOTmins, preOtKey, preOtStatus, postOTmins, postOtKey, postOtStatus, record,
      rdotMins, rdotKey, rdotStatus };
  }), [days, employee, staffRecords, getWeekSchedule, otApprovals]);


  const totals = useMemo(() => {
    let scheduled=0, login=0, paid=0, absences=0, present=0, late=0;
    logs.forEach(l => {
      scheduled += l.schedMins; login += l.loginMins; paid += l.paidMins;
      if (l.status === 'ABSENT')  absences++;
      if (l.status === 'PRESENT') present++;
      if (l.isLate)               late++;
    });
    return { scheduled, login, paid, absences, present, late, diff: paid-scheduled };
  }, [logs]);

  // Approved OT adds to earnings (pre + post + RDOT)
  const approvedOtMins = useMemo(() => logs.reduce((s,l) => {
    let a = 0;
    if (l.preOtStatus === 'approved') a += l.preOTmins;
    if (l.postOtStatus === 'approved') a += l.postOTmins;
    return s + a;
  }, 0), [logs]);
  const approvedRdotMins = useMemo(() => logs.reduce((s,l) => s + (l.rdotStatus === 'approved' ? l.rdotMins : 0), 0), [logs]);
  const totalPaidWithOT = totals.paid + approvedOtMins + approvedRdotMins;
  const weightedPaidForDisplay = useMemo(() => logs.reduce((s, l) => {
    const dayHolidayType = holidays[l.dateStr];
    const multiplier = getHolidayMultiplier(dayHolidayType, l.isOff);
    return s + (l.paidMins * multiplier);
  }, 0), [logs, holidays]);
  const rdotMinsTotal = useMemo(() => logs.reduce((s,l) => s + l.rdotMins, 0), [logs]);
  const totalEarnings = (((weightedPaidForDisplay - rdotMinsTotal * 1.3 + approvedRdotMins * 1.3) / 60 + approvedOtMins / 60 * 1.25) * (employee.rate || 0))
    .toLocaleString('en-PH', { minimumFractionDigits:2, maximumFractionDigits:2 });
  const isEditing = !!editingCell;

  // Staff record lookup map (needed for SC computation)
  const recordMap = useMemo(() => {
    const m = new Map();
    for (const r of staffRecords) m.set(`${r.staff}_${r.inDate}`, r);
    return m;
  }, [staffRecords]);

  // SC distribution for the period (same as Payroll page)
  const scByDay = useMemo(() => {
    const map = {};
    for (const day of days) {
      let pool = 0;
      const ds = format(day, 'yyyy-MM-dd');
      for (const tx of transactions) {
        if (tx.refunded || !tx.date) continue;
        try {
          if (format(parse(tx.date, 'd MMM yyyy', new Date()), 'yyyy-MM-dd') === ds)
            pool += tx.serviceAmount || 0;
        } catch {}
      }
      map[ds] = pool;
    }
    return map;
  }, [days, transactions]);

  const scDistribution = useMemo(() => {
    return computeSCDistribution(scByDay, days, employees, recordMap, getWeekSchedule, startOfWeek, {});
  }, [scByDay, days, employees, recordMap, getWeekSchedule]);

  // Build payslip data on click — matches Payroll page computation exactly
  const computePayslipData = useCallback(() => {
    const scDist = contextSCDist || scDistribution;
    const recordMap = new Map();
    for (const r of staffRecords) recordMap.set(`${r.staff}_${r.inDate}`, r);
    const nameKey = getEmployeeMatchKey(employee);
    let regMinsTotal = 0, approvedOTMins = 0;
    const payslipDays = [];
    const todayStr = getTodayPH();

    for (const day of days) {
      const ds = format(day, 'yyyy-MM-dd');
      if (isPaidLeaveDay(employee, ds)) {
        // Paid leave: fixed 8 regular hours, same as the Payroll page.
        regMinsTotal += PAID_LEAVE_MINUTES;
        payslipDays.push({ status: 'LEAVE', date: ds, paid: PAID_LEAVE_MINUTES, reg: PAID_LEAVE_MINUTES, pre: 0, preOtStatus: null, post: 0, postOtStatus: null, late: 0, appLate: 0, sc: 0, forgiven: false, multiplier: 1, dayHolidayType: undefined, dayRate: getRateForDate(employee, ds), rdotMins: 0, rdotKey: '', rdotStatus: null });
        continue;
      }
      const dn = format(day, 'EEE');
      const weekStartStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const daySched = getWeekSchedule(employee, weekStartStr)?.[dn];
      const isOff = !daySched || daySched.isOff || !daySched.in;
      const rec = recordMap.get(`${nameKey}_${ds}`);
      const { paidMins, preShiftOT, postShiftOT } = calcDailyPaid(rec, daySched);
      // RDOT: employee worked on their day off
      let rdotMins = 0, rdotKey = '', rdotStatus = null;
      if (isOff && rec && rec.inTime && rec.outTime) {
        rdotMins = paidMins; // calcDailyPaid: login duration, minus 1hr lunch only if a break was punched
        rdotKey = `${nameKey}_${ds}_rdot`;
        rdotStatus = rdotMins > 0 ? (otApprovals[rdotKey] || 'pending') : null;
      }
      const effectivePaid = isOff && rdotMins > 0 ? (rdotStatus === 'approved' ? rdotMins : 0) : paidMins;
      const effectivePre = isOff ? 0 : preShiftOT;
      const effectivePost = isOff ? 0 : postShiftOT;
      const dayRate = getRateForDate(employee, ds);
      const lateMins = (rec && rec.inTime && daySched?.in && !isOff)
        ? Math.max(differenceInMinutes(parseTime(rec.inTime), parseTime(daySched.in)), 0) : 0;
      const lateKey = `${nameKey}_${ds}`;
      const forgiven = lateForgivenKeys.includes(lateKey);
      const dayHolidayType = holidays[ds];
      const multiplier = getHolidayMultiplier(dayHolidayType, isOff);
      const preOtKey = `${nameKey}_${ds}_pre`;
      const postOtKey = `${nameKey}_${ds}`;
      const preOtStatus = effectivePre > 0 ? (otApprovals[preOtKey] || 'pending') : null;
      const postOtStatus = effectivePost > 0 ? (otApprovals[postOtKey] || 'pending') : null;
      const preOtApproved = preOtStatus === 'approved';
      const postOtApproved = postOtStatus === 'approved';

      regMinsTotal += effectivePaid;
      if (preOtApproved) approvedOTMins += effectivePre;
      if (postOtApproved) approvedOTMins += effectivePost;

      const status = !rec ? (isOff ? 'OFF' : ds > todayStr ? '--' : 'ABSENT') : rec.missingClockOut ? 'INCOMPLETE' : isOff ? 'RDOT' : 'PRESENT';
      payslipDays.push({ status, date: ds, paid: effectivePaid, reg: effectivePaid, pre: effectivePre, preOtStatus, post: effectivePost, postOtStatus, late: lateMins, appLate: forgiven ? 0 : lateMins, sc: 0, forgiven, multiplier, dayHolidayType, dayRate, rdotMins, rdotKey, rdotStatus });
    }

    const r = employee.rate || 0;
    const isRdotDay = d => d.status === 'RDOT';
    const basicMinsTotal = payslipDays.reduce((s, d) => !isRdotDay(d) ? s + d.reg : s, 0);
    const basicPay = payslipDays.reduce((s, d) => !isRdotDay(d) ? s + (d.reg / 60) * d.dayRate : s, 0);
    const rdotBasicPay = payslipDays.reduce((s, d) => isRdotDay(d) ? s + (d.reg / 60) * d.dayRate : s, 0);
    // Real declared holidays go to Holiday Premium; a plain worked rest day
    // (no holiday) is a separate Rest Day / RDOT Premium
    const holidayPremium = payslipDays.reduce((s, d) => d.dayHolidayType
      ? s + (d.reg / 60) * d.dayRate * ((d.multiplier || 1) - 1) : s, 0);
    const restDayPremium = payslipDays.reduce((s, d) => (!d.dayHolidayType && isRdotDay(d))
      ? s + (d.reg / 60) * d.dayRate * ((d.multiplier || 1) - 1) : s, 0);
    const regPay = basicPay + rdotBasicPay + holidayPremium + restDayPremium;
    const lateDed = payslipDays.reduce((s, d) => !d.forgiven && d.appLate > 0 ? s + (d.appLate / 60) * d.dayRate : s, 0);
    const otPay = payslipDays.reduce((s, d) => {
      let o = 0;
      if (d.preOtStatus === 'approved') o += (d.pre / 60) * d.dayRate * 1.25;
      if (d.postOtStatus === 'approved') o += (d.post / 60) * d.dayRate * 1.25;
      return s + o;
    }, 0);
    const lateMinsTotal = payslipDays.reduce((s, d) => s + d.late, 0);
    const appliedLateMins = payslipDays.reduce((s, d) => s + d.appLate, 0);
    const scTotal = scDist.employeeShares.get(employee.id)?.total || 0;
    const periodAdj = (employee.adjustments || []).filter(a => a.date >= customStart && a.date <= customEnd);
    const adjIncome = periodAdj.filter(a => a.type === 'income').reduce((s, a) => s + a.amount, 0);
    const adjDed = periodAdj.filter(a => a.type === 'deduction').reduce((s, a) => s + a.amount, 0);
    const totalDed = lateDed + adjDed;
    const pending = payslipDays.reduce((s, d) => {
      let p = 0;
      if (d.preOtStatus === 'pending' && d.pre > 0) p += d.pre;
      if (d.postOtStatus === 'pending' && d.post > 0) p += d.post;
      return s + p;
    }, 0);
    const payDate = (() => {
      try {
        const end = new Date(customEnd + 'T00:00:00');
        if (end.getDate() <= 15) end.setDate(20);
        else end.setMonth(end.getMonth() + 1, 5);
        return end.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
      } catch { return ''; }
    })();
    return {
      emp: employee, days: payslipDays, regMinsTotal, approvedOTMins,
      approvedPreOTMins: payslipDays.reduce((s, d) => d.preOtStatus === 'approved' ? s + d.pre : s, 0),
      approvedPostOTMins: payslipDays.reduce((s, d) => d.postOtStatus === 'approved' ? s + d.post : s, 0),
      pendingOTMins: pending, lateMinsTotal, appliedLateMins, scTotal,
      regPay, otPay, lateDed, adjIncome, adjDed, totalDed, periodAdj,
      holidayPremium, restDayPremium, basicMinsTotal, basicPay, rdotBasicPay,
      leaveDayCount: payslipDays.filter(d => d.status === 'LEAVE').length,
      leavePay: payslipDays.reduce((s, d) => d.status === 'LEAVE' ? s + (d.reg / 60) * d.dayRate : s, 0),
      netSalary: regPay + otPay + scTotal - totalDed,
      payDate,
    };
  }, [employee, days, staffRecords, otApprovals, lateForgivenKeys, holidays, customStart, customEnd, getWeekSchedule, scDistribution, contextSCDist]);

  async function openEdit(log, field, which) {
    if (!await canDiscardCell()) return;
    setEditingCell({ dateStr:log.dateStr, dayName:log.dayName, weekStartStr:log.weekStartStr, field, which });
    if (field === 'schedule') { setEditSchedIn(log.sInStr); setEditSchedOut(log.sOutStr); }
    else { setEditInTime(log.record?.inTime||''); setEditOutTime(log.record?.outTime||''); }
  }

  function saveSchedule(inVal, outVal) {
    const inTime  = inVal  !== undefined ? inVal  : editSchedIn;
    const outTime = outVal !== undefined ? outVal : editSchedOut;
    // Get the week-specific schedule for this day's week, then patch the one day
    const currentWeekSched = getWeekSchedule(employee, editingCell.weekStartStr);
    const newSched = { ...currentWeekSched };
    newSched[editingCell.dayName] = { in: inTime, out: outTime, isOff: !inTime };
    // Save as week-specific — same storage as the Attendance page
    saveWeekSchedule(employee.id, editingCell.weekStartStr, newSched);
    setEditingCell(null);
  }

  // When Off is chosen, immediately save as Off and close edit
  function handleSchedInChange(val) {
    setEditSchedIn(val);
    if (!val) {
      setEditSchedOut('');
    } else {
      // auto-fill Out as In + 9 hours
      const inIdx = SCHED_SLOTS.indexOf(val);
      const outIdx = inIdx + 9;
      const autoOut = outIdx < SCHED_SLOTS.length ? SCHED_SLOTS[outIdx] : SCHED_SLOTS[SCHED_SLOTS.length - 1];
      setEditSchedOut(autoOut);
    }
  }

  function saveAttendance() {
    const inStr  = editInTime.trim();
    const outStr = editOutTime.trim();
    let paidMinutes = inStr && outStr ? calcMins(inStr, outStr) : 0;
    // Auto-deduct 60 min lunch break for shifts >= 5 hours
    if (paidMinutes >= 300) paidMinutes -= 60;
    updateStaffRecord(getEmployeeMatchKey(employee), editingCell.dateStr, { inTime:inStr, outTime:outStr, paidMinutes, missingClockOut:!!inStr && !outStr });
    setEditingCell(null);
  }

  // ── Modal width expands when editing ─────────────────────────
  const modalMaxW = isEditing ? 870 : 820;

  const renderEditSched = (log) => {
    // Desktop keeps the original dropdown editor (both In and Out at once).
    if (!isMobile) return (
      <div style={{ display:'flex', flexDirection:'column', gap:8, width:'max-content' }} onClick={e => e.stopPropagation()}>
        <div style={{ display:'flex', alignItems:'center', gap:6 }}>
          <SchedDropdown value={editSchedIn} onChange={handleSchedInChange} placeholder="Off" />
          {editSchedIn && (
            <>
              <span style={{ color:'var(--text-3)', fontSize:11 }}>–</span>
              <SchedDropdown value={editSchedOut} onChange={setEditSchedOut} placeholder="Out" />
            </>
          )}
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:6 }}>
          <button onClick={() => saveSchedule()} style={{ flex:1, padding:'6px 10px', background:'var(--accent)', border:'none', borderRadius:8, color:'#fff', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:4 }}><Check size={11}/>Save</button>
          <button onClick={closeCell} style={{ padding:'6px 10px', background:'var(--surface-2)', border:'1px solid var(--glass-border)', borderRadius:8, color:'var(--text-2)', fontSize:11, cursor:'pointer' }}>Cancel</button>
        </div>
      </div>
    );
    const which = editingCell?.which === 'out' ? 'out' : 'in';
    const isOff = !editSchedIn;
    return (
    <div style={{ display:'flex', flexDirection:'column', gap:8, width:isMobile?'100%':'max-content', alignItems:'center' }} onClick={e => e.stopPropagation()}>
      {which === 'in' && isOff ? (
        <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:8, padding:'6px 0' }}>
          <span style={{ fontSize:11, color:'var(--text-3)' }}>Rest day — no shift</span>
          <button onClick={() => handleSchedInChange('11:00 AM')} style={{ padding:'6px 14px', background:'var(--surface-2)', border:'1px solid var(--glass-border)', borderRadius:8, color:'var(--text-1)', fontSize:11, fontWeight:600, cursor:'pointer' }}>+ Set a shift</button>
        </div>
      ) : (
        <>
          {/* Same scroll-wheel scrubber as the In/Out editor — one wheel for the
              tapped field only (Sched In or Sched Out edited separately) */}
          <div style={{ fontSize:9.5, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.06em', alignSelf:'flex-start' }}>
            {which === 'out' ? 'Sched Out' : 'Sched In'}
          </div>
          {which === 'out'
            ? <TimeFieldWheel value={editSchedOut} onChange={setEditSchedOut} />
            : <TimeFieldWheel value={editSchedIn} onChange={setEditSchedIn} />}
        </>
      )}
      <div style={{ display:'flex', alignItems:'center', gap:6, width:'100%' }}>
        <button onClick={() => saveSchedule()} style={{ flex:1, padding:'6px 10px', background:'var(--green)', border:'none', borderRadius:8, color:'#05231a', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:4 }}><Check size={11}/>Save</button>
        {which === 'in' && !isOff && (
          <button onClick={() => { setEditSchedIn(''); setEditSchedOut(''); }} style={{ flex:'0 0 72px', padding:'6px 6px', background:'var(--surface-2)', border:'1px solid var(--glass-border)', borderRadius:8, color:'var(--text-2)', fontSize:11, fontWeight:700, cursor:'pointer' }}>Rest Day</button>
        )}
        <button onClick={closeCell} style={{ flex:'0 0 72px', padding:'6px 6px', background:'var(--red)', border:'none', borderRadius:8, color:'#3a0d0d', fontSize:11, fontWeight:700, cursor:'pointer' }}>Cancel</button>
      </div>
    </div>
    );
  };

  const renderEditAttn = (log) => {
    // Desktop keeps the original text-input editor (both In and Out at once).
    if (!isMobile) return (
      <div style={{ display:'flex', flexDirection:'column', gap:8, width:'max-content' }} onClick={e => e.stopPropagation()}>
        <div style={{ display:'flex', alignItems:'center', gap:6 }}>
          <input value={editInTime} onChange={e=>setEditInTime(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')saveAttendance()}} placeholder="10:45 AM"
            style={{ width:80, padding:'6px 8px', background:'var(--surface-2)', border:'1px solid var(--accent)', borderRadius:8, color:'var(--text-1)', fontSize:11, outline:'none', flexShrink:0, minWidth:0 }} />
          <span style={{ color:'var(--text-3)', fontSize:11 }}>–</span>
          <input value={editOutTime} onChange={e=>setEditOutTime(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')saveAttendance()}} placeholder="8:05 PM"
            style={{ width:80, padding:'6px 8px', background:'var(--surface-2)', border:'1px solid var(--accent)', borderRadius:8, color:'var(--text-1)', fontSize:11, outline:'none', flexShrink:0, minWidth:0 }} />
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:6 }}>
          <button onClick={saveAttendance} style={{ flex:1, padding:'6px 10px', background:'var(--accent)', border:'none', borderRadius:8, color:'#fff', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:4 }}><Check size={11}/>Save</button>
          <button onClick={closeCell} style={{ padding:'6px 10px', background:'var(--surface-2)', border:'1px solid var(--glass-border)', borderRadius:8, color:'var(--text-2)', fontSize:11, cursor:'pointer' }}>Cancel</button>
        </div>
      </div>
    );
    const which = editingCell?.which === 'out' ? 'out' : 'in';
    return (
    <div style={{ display:'flex', flexDirection:'column', gap:8, alignItems:'center', width:isMobile?'100%':'max-content' }} onClick={e => e.stopPropagation()}>
      <div style={{ fontSize:9.5, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.06em', alignSelf:'flex-start' }}>
        {which === 'out' ? 'Time Out' : 'Time In'}
      </div>
      {which === 'out'
        ? <TimeFieldWheel value={editOutTime} onChange={setEditOutTime} />
        : <TimeFieldWheel value={editInTime} onChange={setEditInTime} />}
      <div style={{ display:'flex', alignItems:'center', gap:6, width:'100%' }}>
        <button onClick={saveAttendance} style={{ flex:1, padding:'6px 10px', background:'var(--green)', border:'none', borderRadius:8, color:'#05231a', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:4 }}><Check size={11}/>Save</button>
        <button onClick={closeCell} style={{ padding:'6px 10px', background:'var(--red)', border:'none', borderRadius:8, color:'#3a0d0d', fontSize:11, fontWeight:700, cursor:'pointer' }}>Cancel</button>
      </div>
    </div>
    );
  };

  const renderLog = () => (
    <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:6 }}>
        <MetricCard label="Scheduled" value={minsToHours(totals.scheduled)} />
        <MetricCard label="Login Hrs" value={minsToHours(totals.login)} />
        <MetricCard label="Paid Hrs"  value={minsToHours(totalPaidWithOT)} />
        <MetricCard label="Present"   value={totals.present} color="var(--green)" />
        <MetricCard label="Absences"  value={totals.absences} color={totals.absences>0?'var(--red)':'var(--text-1)'} />
        <MetricCard label="Late"      value={totals.late} color={totals.late>0?'#f59e0b':'var(--text-1)'} />
      </div>

      <div style={{ background:'var(--surface)', border:'1px solid var(--glass-border)', borderRadius:12, overflow:'hidden' }}>
        <div style={{ padding:'10px 14px', borderBottom:'1px solid var(--glass-border)', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <span style={{ fontSize:12, fontWeight:700, color:'var(--text-1)' }}>Daily Activity</span>
          <span style={{ fontSize:10, color:'var(--text-3)' }}>Click Scheduled or Time In/Out to edit</span>
        </div>
        
        {isMobile ? (
          <div style={{ background:'var(--bg-2)' }}>
            {/* Universal column header */}
            <div style={{ display:'grid', gridTemplateColumns:'38px 26px minmax(0,1fr) minmax(0,1fr) 62px', gap:8, alignItems:'center', justifyItems:'center', padding:'6px 12px', background:'var(--surface-2)', borderBottom:'1px solid var(--glass-border)', position:'sticky', top:0, zIndex:1 }}>
              {['Date','Status','Sched','In/Out','Paid'].map((h) => (
                <span key={h} style={{ fontSize:8.5, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.04em', textAlign:'center' }}>{h}</span>
              ))}
            </div>
            {logs.map((log, i) => {
              const isEditSched = editingCell?.dateStr===log.dateStr && editingCell?.field==='schedule';
              const isEditAttn  = editingCell?.dateStr===log.dateStr && editingCell?.field==='attendance';
              const editing = isEditSched || isEditAttn;
              const otOpen = expandedOT && (expandedOT===log.preOtKey || expandedOT===log.postOtKey || expandedOT===log.rdotKey);
              return (
                <div key={i} style={{ borderTop:'1px solid var(--glass-border)' }}>
                  <div style={{ display:'grid', gridTemplateColumns:'38px 26px minmax(0,1fr) minmax(0,1fr) 62px', gap:8, alignItems:'center', justifyItems:'center', minHeight:40, padding:'4px 8px' }}>
                    <span style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:1 }}>
                      <span style={{ fontSize:10.5, fontWeight:700, color:'var(--text-1)', textAlign:'center' }}>{log.date}</span>
                      <span style={{ fontSize:8, fontWeight:600, color:'var(--text-3)' }}>{log.dayName}</span>
                    </span>
                    <span style={{ display:'flex', justifyContent:'center' }}><StatusBadge status={log.status} initial /></span>
                    <span style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:4, fontSize:9, color: log.scheduled==='Off'?'var(--text-3)':'var(--accent)', minWidth:0, overflow:'hidden' }}>
                      {splitRange(log.scheduled).map((t,idx,arr) => (
                        <React.Fragment key={idx}>
                          {idx>0 && <span style={{ color:'var(--text-3)' }}>-</span>}
                          <span onClick={() => openEdit(log,'schedule', idx===0?'in':'out')} style={{ cursor:'pointer', whiteSpace:'nowrap' }}>{t}</span>
                        </React.Fragment>
                      ))}
                    </span>
                    <span style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:4, fontSize:9, color: log.timeInOut==='—'?'var(--text-3)':'var(--accent)', minWidth:0, overflow:'hidden' }}>
                      {splitRange(log.timeInOut).map((t,idx,arr) => (
                        <React.Fragment key={idx}>
                          {idx>0 && <span style={{ color:'var(--text-3)' }}>-</span>}
                          <span onClick={() => openEdit(log,'attendance', idx===0?'in':'out')} style={{ cursor:'pointer', whiteSpace:'nowrap' }}>{t}</span>
                        </React.Fragment>
                      ))}
                    </span>
                    <span style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:1 }}>
                      <span style={{ fontSize:10.5, fontWeight:700, color: log.paidMins>0?'var(--green)':'var(--text-3)' }}>{log.paidMins>0 ? minsToHours(log.paidMins) : '—'}</span>
                      {!log.isOff && (log.preOTmins>0 || log.postOTmins>0) && (
                        <span style={{ display:'flex', alignItems:'center', gap:5 }}>
                          {log.preOTmins>0 && <span onClick={() => setExpandedOT(expandedOT===log.preOtKey?null:log.preOtKey)} style={{ fontSize:8.5, fontWeight:700, color: log.preOtStatus==='approved'?'var(--green)':'#60a5fa', cursor:'pointer', whiteSpace:'nowrap' }}>{otLabel(log.preOTmins)}</span>}
                          {log.postOTmins>0 && <span onClick={() => setExpandedOT(expandedOT===log.postOtKey?null:log.postOtKey)} style={{ fontSize:8.5, fontWeight:700, color: log.postOtStatus==='approved'?'var(--green)':'#60a5fa', cursor:'pointer', whiteSpace:'nowrap' }}>{otLabel(log.postOTmins)}</span>}
                        </span>
                      )}
                    </span>
                  </div>

                  {/* RDOT row for mobile — shows below the main grid */}
                  {log.isOff && log.rdotMins > 0 && (
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'4px 12px 6px', background:'rgba(167,139,250,0.05)' }}>
                      <span style={{ fontSize:9, fontWeight:700, color:'#a78bfa', letterSpacing:'0.04em' }}>RDOT DURATION</span>
                      <span style={{ display:'flex', alignItems:'center', gap:6 }}>
                        <span onClick={() => setExpandedOT(expandedOT===log.rdotKey?null:log.rdotKey)} style={{ fontSize:10, fontWeight:700, color: log.rdotStatus==='approved'?'var(--green)':'#a78bfa', cursor:'pointer' }}>
                          {minsToHours(log.rdotMins)}
                        </span>
                        {expandedOT === log.rdotKey && (
                          <span style={{ display:'flex', gap:4 }}>
                            {log.rdotStatus !== 'approved' && <button onClick={() => { approveOT(log.rdotKey); setExpandedOT(null); }} style={{ padding:'2px 8px', background:'rgba(52,211,153,0.12)', border:'1px solid rgba(52,211,153,0.3)', borderRadius:5, color:'var(--green)', fontSize:9, fontWeight:700, cursor:'pointer' }}>✓ Approve</button>}
                            {log.rdotStatus === 'approved' && <button onClick={() => { rejectOT(log.rdotKey); setExpandedOT(null); }} style={{ padding:'2px 8px', background:'rgba(167,139,250,0.1)', border:'1px solid rgba(167,139,250,0.3)', borderRadius:5, color:'#a78bfa', fontSize:9, fontWeight:700, cursor:'pointer' }}>✗ Reject</button>}
                          </span>
                        )}
                      </span>
                    </div>
                  )}

                  {otOpen && (() => {
                    const key = expandedOT;
                    const approved = (key===log.preOtKey?log.preOtStatus:log.postOtStatus)==='approved';
                    return (
                      <div style={{ display:'flex', gap:6, padding:'0 12px 8px' }}>
                        {approved
                          ? <button onClick={() => { rejectOT(key); setExpandedOT(null); }} style={{ padding:'3px 10px', background:'rgba(96,165,250,0.1)', border:'1px solid rgba(96,165,250,0.3)', borderRadius:6, color:'#60a5fa', fontSize:10, fontWeight:700, cursor:'pointer' }}>Reject OT</button>
                          : <button onClick={() => { approveOT(key); setExpandedOT(null); }} style={{ padding:'3px 10px', background:'rgba(52,211,153,0.12)', border:'1px solid rgba(52,211,153,0.3)', borderRadius:6, color:'var(--green)', fontSize:10, fontWeight:700, cursor:'pointer' }}>Approve OT</button>}
                      </div>
                    );
                  })()}

                  {editing && (
                    <div style={{ padding:'0 12px 10px' }}>
                      {isEditSched ? renderEditSched(log) : renderEditAttn(log)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', minWidth: 640 }}>
              <thead>
                <tr style={{ background:'var(--surface-2)' }}>
                  {['Date','Status','Scheduled','Dur.','Time In/Out','Paid Hrs','Pre-OT','Post-OT','Rate'].map((h,i) => (
                    <th key={h} style={{ padding:'5px 6px', fontSize:8, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.06em', textAlign:i<=2?'left':'center', whiteSpace:'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map((log, i) => {
                  const isEditSched = editingCell?.dateStr===log.dateStr && editingCell?.field==='schedule';
                  const isEditAttn  = editingCell?.dateStr===log.dateStr && editingCell?.field==='attendance';
                  return (
                    <tr key={i} style={{ borderTop:'1px solid var(--glass-border)' }}>
                      <td style={{ padding:'7px 8px', fontSize:11, fontWeight:600, whiteSpace:'nowrap' }}>
                        {(() => {
                          const hType = holidays[log.dateStr];
                          return (
                            <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                              {hType ? (
                                <span style={{ color: hType === 'regular' ? 'var(--red)' : 'var(--orange)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: hType === 'regular' ? 'var(--red)' : 'var(--orange)', flexShrink: 0 }} />
                                  {log.date}
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-1)' }}>{log.date}</span>
                              )}
                              <span style={{ fontSize: 8.5, fontWeight: 600, color: 'var(--text-3)' }}>{log.dayName}</span>
                            </span>
                          );
                        })()}
                      </td>
                      <td style={{ padding:'4px 6px' }}>
                        <StatusBadge status={log.status} />
                      </td>

                      {/* Scheduled cell */}
                      <td style={{ padding:'6px 8px', cursor:'pointer', whiteSpace:'nowrap' }} onClick={() => !isEditSched && openEdit(log,'schedule')}>
                        {isEditSched ? renderEditSched(log) : <span style={{ fontSize:10, color:'var(--accent)' }}>{log.scheduled}</span>}
                      </td>

                      <td style={{ padding:'7px 6px', fontSize:10, fontWeight:600, color:'var(--text-1)', textAlign:'center', whiteSpace:'nowrap' }}>
                        {isEditSched
                          ? (editSchedIn&&editSchedOut ? minsToHours(calcMins(editSchedIn,editSchedOut)) : '—')
                          : (log.schedMins>0 ? minsToHours(log.schedMins) : '—')}
                      </td>

                      {/* Time In/Out cell */}
                      <td style={{ padding:'6px 6px', cursor:'pointer', whiteSpace:'nowrap' }} onClick={() => !isEditAttn && openEdit(log,'attendance')}>
                        {isEditAttn ? renderEditAttn(log) : <span style={{ fontSize:10, color:log.timeInOut==='—'?'var(--text-3)':'var(--accent)' }}>{log.timeInOut}</span>}
                      </td>

                      <td style={{ padding:'4px 5px', fontSize:10, fontWeight:600, color:log.paidMins>0?'var(--green)':'var(--text-3)', textAlign:'center', whiteSpace:'nowrap' }}>
                        {isEditAttn
                          ? (editInTime&&editOutTime ? minsToHours(calcMins(editInTime,editOutTime)) : '—')
                          : log.paidMins>0
                            ? minsToHours(log.paidMins)
                            : '—'}
                      </td>

                      {/* Pre-OT / RDOT column (merged with Post-OT for rest days) */}
                      <td colSpan={log.isOff && log.rdotMins > 0 ? 2 : 1} style={{ padding:'2px 3px', textAlign:'center', minWidth:55 }}>
                        {log.isOff && log.rdotMins > 0 ? (
                          /* RDOT: merged Pre+Post column for rest day */
                          <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:1 }}>
                            <span style={{ fontSize:9, fontWeight:700, cursor:'pointer',
                              color: log.rdotStatus==='approved' ? 'var(--green)' : '#a78bfa'
                            }} onClick={() => setExpandedOT(expandedOT===log.rdotKey ? null : log.rdotKey)}>
                              RDOT {minsToHours(log.rdotMins)}
                            </span>
                            {expandedOT === log.rdotKey && (
                              <div style={{ display:'flex', gap:2 }}>
                                {log.rdotStatus !== 'approved' && (
                                  <button onClick={() => { approveOT(log.rdotKey); setExpandedOT(null); }}
                                    style={{ padding:'1px 4px', background:'rgba(52,211,153,0.12)', border:'1px solid rgba(52,211,153,0.3)', borderRadius:4, color:'var(--green)', fontSize:7, fontWeight:700, cursor:'pointer' }}>
                                    ✓
                                  </button>
                                )}
                                {log.rdotStatus === 'approved' && (
                                  <button onClick={() => { rejectOT(log.rdotKey); setExpandedOT(null); }}
                                    style={{ padding:'1px 4px', background:'rgba(167,139,250,0.1)', border:'1px solid rgba(167,139,250,0.3)', borderRadius:4, color:'#a78bfa', fontSize:7, fontWeight:700, cursor:'pointer' }}>
                                    ✗
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : log.preOTmins > 0 ? (
                          /* Regular Pre-OT */
                          <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:1 }}>
                            <span style={{ fontSize:9, fontWeight:700, cursor:'pointer',
                              color: log.preOtStatus==='approved' ? 'var(--green)' : '#60a5fa'
                            }} onClick={() => setExpandedOT(expandedOT===log.preOtKey ? null : log.preOtKey)}>
                              +{minsToHours(log.preOTmins)}
                            </span>
                            {expandedOT === log.preOtKey && (
                              <div style={{ display:'flex', gap:2 }}>
                                {log.preOtStatus !== 'approved' && (
                                  <button onClick={() => { approveOT(log.preOtKey); setExpandedOT(null); }}
                                    style={{ padding:'1px 4px', background:'rgba(52,211,153,0.12)', border:'1px solid rgba(52,211,153,0.3)', borderRadius:4, color:'var(--green)', fontSize:7, fontWeight:700, cursor:'pointer' }}>
                                    ✓
                                  </button>
                                )}
                                {log.preOtStatus === 'approved' && (
                                  <button onClick={() => { rejectOT(log.preOtKey); setExpandedOT(null); }}
                                    style={{ padding:'1px 4px', background:'rgba(96,165,250,0.1)', border:'1px solid rgba(96,165,250,0.3)', borderRadius:4, color:'#60a5fa', fontSize:7, fontWeight:700, cursor:'pointer' }}>
                                    ✗
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : <span style={{ color:'var(--text-3)', fontSize:10 }}>—</span>}
                      </td>

                      {/* Post-OT column (hidden when RDOT merges) */}
                      {!(log.isOff && log.rdotMins > 0) && (
                      <td style={{ padding:'2px 3px', textAlign:'center', minWidth:55 }}>
                        {log.postOTmins > 0 ? (
                          <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:1 }}>
                            <span style={{ fontSize:9, fontWeight:700, cursor:'pointer',
                              color: log.postOtStatus==='approved' ? 'var(--green)' : '#60a5fa'
                            }} onClick={() => setExpandedOT(expandedOT===log.postOtKey ? null : log.postOtKey)}>
                              +{minsToHours(log.postOTmins)}
                            </span>
                            {expandedOT === log.postOtKey && (
                              <div style={{ display:'flex', gap:2 }}>
                                {log.postOtStatus !== 'approved' && (
                                  <button onClick={() => { approveOT(log.postOtKey); setExpandedOT(null); }}
                                    style={{ padding:'1px 4px', background:'rgba(52,211,153,0.12)', border:'1px solid rgba(52,211,153,0.3)', borderRadius:4, color:'var(--green)', fontSize:7, fontWeight:700, cursor:'pointer' }}>
                                    ✓
                                  </button>
                                )}
                                {log.postOtStatus === 'approved' && (
                                  <button onClick={() => { rejectOT(log.postOtKey); setExpandedOT(null); }}
                                    style={{ padding:'1px 4px', background:'rgba(96,165,250,0.1)', border:'1px solid rgba(96,165,250,0.3)', borderRadius:4, color:'#60a5fa', fontSize:7, fontWeight:700, cursor:'pointer' }}>
                                    ✗
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : <span style={{ color:'var(--text-3)', fontSize:10 }}>—</span>}
                      </td>
                      )}

                      <td style={{ padding:'7px 6px', fontSize:10, color:'var(--text-2)', textAlign:'center', whiteSpace:'nowrap' }}>₱{(getRateForDate(employee, log.dateStr)).toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Collapsible Adjustments */}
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
          <div ref={adjSectionRef} style={{ background:'var(--surface)', border:'1px solid var(--glass-border)', borderRadius:12, overflow:'hidden' }}>
            {/* Header — click to toggle */}
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 14px' }}>
              <div onClick={() => { setAdjExpanded(e => { if (!e) setTimeout(() => adjSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); return !e; }); }}
                style={{ display:'flex', alignItems:'center', gap:10, cursor:'pointer', userSelect:'none', flex:1, minWidth:0 }}>
                <span style={{ fontSize:10, fontWeight:700, color:'var(--accent)', textTransform:'uppercase', letterSpacing:'0.08em', flexShrink:0 }}>Adjustments</span>
                <span style={{ display:'flex', gap:8, fontSize:10 }}>
                  {periodAdjIncome > 0 && <span style={{ color:'var(--green)', fontWeight:700 }}>+₱{periodAdjIncome.toFixed(2)}</span>}
                  {periodAdjDed > 0 && <span style={{ color:'var(--red)', fontWeight:700 }}>−₱{periodAdjDed.toFixed(2)}</span>}
                </span>
                <ChevronDown size={14} color="var(--text-3)" style={{ transform: adjExpanded ? 'rotate(180deg)' : 'none', transition:'0.2s', flexShrink:0 }} />
              </div>
              <button onClick={async e => { e.stopPropagation(); if (!await canDiscardAdjustment()) return; setAdjExpanded(true); setShowAdjForm(f => !f); setAdjType('income'); setAdjLabel(''); setAdjAmount(''); setAdjDate(defaultDate); setTimeout(() => adjSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}
                style={{ padding:'4px 10px', background: showAdjForm ? 'var(--surface-3)' : 'var(--accent)', border:'none', borderRadius:7, color:'#fff', fontSize:11, fontWeight:700, cursor:'pointer', flexShrink:0 }}>
                {showAdjForm ? 'Cancel' : '+ Add'}
              </button>
            </div>

            {adjExpanded && (
              <div style={{ padding:'0 14px 12px 14px', display:'flex', flexDirection:'column', gap:10 }}>
                {showAdjForm && (
                  <div style={{ padding:'10px', background:'var(--bg-2)', borderRadius:8, border:'1px solid var(--glass-border)', display:'flex', flexDirection:'column', gap:8 }}>
                    <div style={{ display:'flex', gap:0, background:'var(--surface-2)', borderRadius:7, padding:2, width:'fit-content' }}>
                      <button onClick={() => setAdjType('income')}
                        style={{ padding:'5px 14px', border:'none', borderRadius:6, fontSize:11, fontWeight:600, cursor:'pointer',
                          background: adjType==='income' ? 'var(--green)' : 'transparent',
                          color: adjType==='income' ? '#000' : 'var(--text-3)' }}>+ Income</button>
                      <button onClick={() => setAdjType('deduction')}
                        style={{ padding:'5px 14px', border:'none', borderRadius:6, fontSize:11, fontWeight:600, cursor:'pointer',
                          background: adjType==='deduction' ? 'var(--red)' : 'transparent',
                          color: adjType==='deduction' ? '#fff' : 'var(--text-3)' }}>− Deduction</button>
                    </div>
                    <div style={{ display:'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap:8 }}>
                      <div>
                        <div style={{ fontSize:10, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:5 }}>Label</div>
                        <input style={inputStyle} value={adjLabel} onChange={e => setAdjLabel(e.target.value)} placeholder="e.g. Performance Bonus" />
                      </div>
                      <div>
                        <div style={{ fontSize:10, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:5 }}>Amount (₱)</div>
                        <input className="no-spinner" style={{ ...inputStyle, MozAppearance:'textfield' }} type="number" step="0.01" min="0" value={adjAmount} onChange={e => setAdjAmount(e.target.value)} placeholder="0.00" />
                      </div>
                      <div ref={adjDateRef} style={{ gridColumn: isMobile ? 'span 1' : 'span 2', position:'relative' }}>
                        <div style={{ fontSize:10, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:5 }}>Date</div>
                        <button ref={adjDateRef} type="button" onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          const spaceBelow = window.innerHeight - r.bottom;
                          setAdjCalPos({ top: r.top, left: r.left, btnHeight: r.height, above: spaceBelow < 340 });
                          setAdjDateOpen(o => !o);
                        }}
                          style={{ ...inputStyle, display:'flex', alignItems:'center', gap:6, cursor:'pointer', width:'100%', background:'var(--surface-2)' }}>
                          <Calendar size={11} color="var(--accent)" />
                          <span style={{ color: adjDate ? 'var(--text-1)' : 'var(--text-3)' }}>
                            {adjDate ? format(new Date(adjDate+'T00:00:00'), 'MMM d, yyyy') : 'Select date'}
                          </span>
                        </button>
                        {adjDateOpen && adjCalPos && createPortal(
                          <div ref={adjCalRef} style={{
                            position:'fixed', zIndex:4000, background:'#111116',
                            border:'1px solid var(--glass-border)', borderRadius:12,
                            padding:'14px 16px', boxShadow:'0 8px 24px rgba(0,0,0,0.7)', minWidth:260,
                            ...(adjCalPos.above
                              ? { bottom: window.innerHeight - adjCalPos.top + 3 }
                              : { top: adjCalPos.top + adjCalPos.btnHeight + 3 }),
                            left: adjCalPos.left,
                          }}>
                            <MiniCalendar
                              rangeStart={adjDate ? new Date(adjDate+'T00:00:00') : null}
                              rangeEnd={adjDate ? new Date(adjDate+'T00:00:00') : null}
                              onDateClick={(d) => { setAdjDate(format(d,'yyyy-MM-dd')); setAdjDateOpen(false); }}
                            />
                          </div>,
                          document.body
                        )}
                      </div>
                    </div>
                    <div style={{ display:'flex', gap:6, justifyContent:'flex-end' }}>
                      <button onClick={closeAdjustment}
                        style={{ padding:'6px 12px', background:'var(--surface-2)', border:'1px solid var(--glass-border)', borderRadius:7, color:'var(--text-2)', fontSize:11, cursor:'pointer' }}>Cancel</button>
                      <button onClick={() => {
                        if (!adjLabel.trim() || !adjAmount || !adjDate) return;
                        addAdjustment(employee.id, { type: adjType, label: adjLabel.trim(), amount: parseFloat(adjAmount), date: adjDate });
                        setShowAdjForm(false);
                      }}
                        style={{ padding:'6px 14px', background: adjType==='income' ? 'var(--green)' : 'var(--red)', border:'none', borderRadius:7, color: adjType==='income' ? '#000' : '#fff', fontSize:11, fontWeight:700, cursor:'pointer' }}>
                        Add {adjType==='income' ? 'Income' : 'Deduction'}
                      </button>
                    </div>
                  </div>
                )}

                {periodAdj.length === 0 ? (
                  <div style={{ padding:'6px 0', fontSize:11, color:'var(--text-3)', textAlign:'center' }}>No adjustments in this period.</div>
                ) : (
                  <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
                    {[...periodAdj].sort((a, b) => new Date(b.date) - new Date(a.date)).map(adj => (
                      <div key={adj.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 10px', background:'var(--bg-2)', borderRadius:8, border:'1px solid var(--glass-border)' }}>
                        <span style={{ padding:'2px 7px', borderRadius:99, fontSize:10, fontWeight:700,
                          background: adj.type==='income' ? 'rgba(52,211,153,0.12)' : 'rgba(248,113,113,0.1)',
                          color: adj.type==='income' ? 'var(--green)' : 'var(--red)' }}>
                          {adj.type==='income' ? '+' : '−'}₱{adj.amount.toFixed(2)}
                        </span>
                        <span style={{ flex:1, fontSize:12, fontWeight:600, color:'var(--text-1)', minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{adj.label}</span>
                        <span style={{ fontSize:10, color:'var(--text-3)', flexShrink:0 }}>{format(new Date(adj.date+'T00:00:00'), 'MMM d, yyyy')}</span>
                        <button onClick={() => removeAdjustment(employee.id, adj.id)}
                          style={{ padding:'2px 4px', background:'none', border:'none', cursor:'pointer', color:'var(--text-3)', flexShrink:0, borderRadius:4 }}
                          onMouseEnter={e => { e.currentTarget.style.background = 'rgba(248,113,113,0.1)'; e.currentTarget.style.color = 'var(--red)'; }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = 'var(--text-3)'; }}>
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

  // handleSaveProfile removed — profile now auto-saves on field change

  function handleSaveRate(e) {
    e.preventDefault();
    const parsed = parseFloat(newRate);
    if (isNaN(parsed) || parsed <= 0) return;
    if (!rateEffDate) return;
    updateEmployeeRate(employee.id, parsed, rateEffDate, rateNote.trim());
    setNewRate(''); setRateEffDate(''); setRateNote(''); setShowRateForm(false);
  }

  const fieldLabel = (text) => (
    <div style={{ fontSize:10, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:5 }}>{text}</div>
  );

  const renderProfile = () => (
    <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
      <div style={{ background:'var(--surface)', border:'1px solid var(--glass-border)', borderRadius:12, padding:'12px', display:'flex', flexDirection:'column', gap:8 }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:2 }}>
          <div style={{ fontSize:10, fontWeight:700, color:'var(--accent)', textTransform:'uppercase', letterSpacing:'0.08em' }}>Employee Info</div>
          {saveStatus === 'error' && <button className="btn btn-ghost btn-sm" onClick={saveProfile}>Save failed — retry</button>}
          {saveStatus === 'saving' && (
            <span style={{ fontSize:10, color:'#f59e0b', fontWeight:600, display:'flex', alignItems:'center', gap:4 }}>
              <span style={{ width:5, height:5, borderRadius:'50%', background:'#f59e0b', display:'inline-block' }} />Saving…
            </span>
          )}
          {saveStatus === 'saved' && (
            <span style={{ fontSize:10, color:'var(--green)', fontWeight:600, display:'flex', alignItems:'center', gap:4 }}>
              <span style={{ width:5, height:5, borderRadius:'50%', background:'var(--green)', display:'inline-block' }} />Saved ✓
            </span>
          )}
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
          <div><div>{fieldLabel('First Name')}</div><input style={inputStyle} value={profFirstName} onChange={e=>setProfFirstName(e.target.value)} placeholder="First Name" required /></div>
          <div><div>{fieldLabel('Last Name')}</div><input style={inputStyle} value={profLastName} onChange={e=>setProfLastName(e.target.value)} placeholder="Last Name" /></div>
          <div><div>{fieldLabel('Nickname')}</div><input style={inputStyle} value={profNickname} onChange={e=>setProfNickname(e.target.value)} placeholder="e.g. Yuri" /></div>
          <div><div>{fieldLabel('Role / Position')}</div><input style={inputStyle} value={profRole} onChange={e=>setProfRole(e.target.value)} placeholder="e.g. Barista" /></div>
          <div ref={statusRef} style={{ position:'relative' }}>
            <div>{fieldLabel('Employment Status')}</div>
            <button type="button" onClick={() => setStatusOpen(o=>!o)}
              style={{ ...inputStyle, display:'flex', alignItems:'center', justifyContent:'space-between', cursor:'pointer', width:'100%', background:'var(--surface-2)' }}>
              <span>{{'full-time':'Full-Time','part-time':'Part-Time','probationary':'Probationary','contractual':'Contractual'}[profStatus]}</span>
              <ChevronDown size={10} color="var(--text-3)" style={{ flexShrink:0 }} />
            </button>
            {statusOpen && (
              <div style={{ position:'absolute', top:'calc(100% + 3px)', left:0, right:0, zIndex:300, background:'#111116', border:'1px solid var(--accent)', borderRadius:7, overflow:'hidden', boxShadow:'0 8px 24px rgba(0,0,0,0.7)' }}>
                {['full-time','part-time','probationary','contractual'].map(opt => {
                  const isSelected = profStatus === opt;
                  const isHovered  = hoveredStatus === opt;
                  return (
                    <div key={opt}
                      onClick={() => { setProfStatus(opt); setStatusOpen(false); }}
                      onMouseEnter={() => setHoveredStatus(opt)}
                      onMouseLeave={() => setHoveredStatus(null)}
                      style={{
                        padding:'8px 12px', fontSize:12,
                        fontWeight: isSelected ? 700 : 400,
                        color: isSelected ? 'var(--accent)' : isHovered ? 'var(--text-1)' : 'var(--text-2)',
                        background: isSelected ? 'rgba(91,156,255,0.12)' : isHovered ? 'rgba(255,255,255,0.06)' : 'transparent',
                        cursor:'pointer', transition:'background 0.12s, color 0.12s',
                        display:'flex', alignItems:'center', gap:8
                      }}>
                      <span style={{ width:6, height:6, borderRadius:'50%', flexShrink:0,
                        background: isSelected ? 'var(--accent)' : 'transparent',
                        border: isSelected ? 'none' : '1px solid var(--glass-border)',
                        transition:'background 0.12s, border 0.12s' }} />
                      {{'full-time':'Full-Time','part-time':'Part-Time','probationary':'Probationary','contractual':'Contractual'}[opt]}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div ref={hireDateRef} style={{ position:'relative' }}>
            <div>{fieldLabel('Hire Date')}</div>
            <button type="button" onClick={() => setHireDateOpen(o=>!o)}
              style={{ ...inputStyle, display:'flex', alignItems:'center', gap:6, cursor:'pointer', width:'100%', background:'var(--surface-2)' }}>
              <Calendar size={11} color="var(--accent)" />
              <span style={{ color: profHireDate ? 'var(--text-1)' : 'var(--text-3)' }}>
                {profHireDate ? format(new Date(profHireDate+'T00:00:00'),'MMM d, yyyy') : 'Select hire date'}
              </span>
            </button>
            {hireDateOpen && (
              <div style={{ position:'absolute', top:'calc(100% + 3px)', left:0, zIndex:300, background:'#111116', border:'1px solid var(--glass-border)', borderRadius:12, padding:'14px 16px', boxShadow:'0 8px 24px rgba(0,0,0,0.7)', minWidth:260 }}>
                <MiniCalendar
                  rangeStart={profHireDate ? new Date(profHireDate+'T00:00:00') : null}
                  rangeEnd={profHireDate ? new Date(profHireDate+'T00:00:00') : null}
                  onDateClick={(d) => { setProfHireDate(format(d,'yyyy-MM-dd')); setHireDateOpen(false); }}
                />
              </div>
            )}
          </div>
          <div><div>{fieldLabel('Mobile Number')}</div><input style={inputStyle} value={profMobile} onChange={e=>setProfMobile(e.target.value)} placeholder="+63 9xx xxx xxxx" /></div>
          <div><div>{fieldLabel('Email Address')}</div><input type="email" style={inputStyle} value={profEmail} onChange={e=>setProfEmail(e.target.value)} placeholder="name@email.com" /></div>
          <div><div>{fieldLabel('Bank Name')}</div><input style={inputStyle} value={profBankName} onChange={e=>setProfBankName(e.target.value)} placeholder="e.g. BDO, BPI, GCash" /></div>
          <div><div>{fieldLabel('Bank Account No.')}</div><input style={inputStyle} value={profBankAcct} onChange={e=>setProfBankAcct(e.target.value)} placeholder="Account number" /></div>
        </div>
      </div>

      {/* Service Charge */}
      <div style={{ background:'var(--surface)', border:'1px solid var(--glass-border)', borderRadius:12, padding:'12px', display:'flex', flexDirection:'column', gap:8 }}>
        <div style={{ fontSize:10, fontWeight:700, color:'var(--accent)', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:2 }}>Service Charge</div>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div>
            <div style={{ fontSize:12, fontWeight:600, color:'var(--text-1)', marginBottom:2 }}>Participation</div>
            <div style={{ fontSize:10, color:'var(--text-3)' }}>Include in service charge distribution</div>
          </div>
          <div
            onClick={() => setProfSCEnabled(e => !e)}
            role="switch" aria-checked={profSCEnabled} tabIndex={0}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setProfSCEnabled(v => !v); } }}
            style={{ cursor:'pointer', userSelect:'none', display:'flex', alignItems:'center', gap:8 }}
          >
            <div style={{
              width:40, height:22, borderRadius:11, position:'relative', transition:'background 0.2s',
              background: profSCEnabled ? 'var(--green)' : 'var(--surface-3)',
            }}>
              <div style={{
                width:18, height:18, borderRadius:'50%', background:'#fff', position:'absolute', top:2,
                left: profSCEnabled ? 20 : 2, transition:'left 0.2s',
              }} />
            </div>
            <span style={{ fontSize:11, fontWeight:600, color: profSCEnabled ? 'var(--green)' : 'var(--text-3)' }}>
              {profSCEnabled ? 'Enabled' : 'Disabled'}
            </span>
          </div>
        </div>
        <div ref={scDateRef} style={{ position:'relative' }}>
          <div style={{ fontSize:10, fontWeight:600, color:'var(--text-3)', marginBottom:4 }}>Start Date (optional) — only participate on or after this date</div>
          <button type="button" onClick={() => setScDateOpen(o=>!o)}
            style={{ ...inputStyle, display:'flex', alignItems:'center', gap:6, cursor:'pointer', width:'100%', background:'var(--surface-2)' }}>
            <Calendar size={11} color="var(--accent)" />
            <span style={{ color: profSCStartDate ? 'var(--text-1)' : 'var(--text-3)' }}>
              {profSCStartDate ? format(new Date(profSCStartDate+'T00:00:00'),'MMM d, yyyy') : 'No minimum date'}
            </span>
            {profSCStartDate && (
              <X size={12} color="var(--text-3)" style={{ marginLeft:'auto' }}
                onClick={(e) => { e.stopPropagation(); setProfSCStartDate(''); }} />
            )}
          </button>
          {scDateOpen && (
            <div style={{ position:'absolute', top:'calc(100% + 3px)', left:0, zIndex:300, background:'#111116', border:'1px solid var(--glass-border)', borderRadius:12, padding:'14px 16px', boxShadow:'0 8px 24px rgba(0,0,0,0.7)', minWidth:260 }}>
              <MiniCalendar
                rangeStart={profSCStartDate ? new Date(profSCStartDate+'T00:00:00') : null}
                rangeEnd={profSCStartDate ? new Date(profSCStartDate+'T00:00:00') : null}
                onDateClick={(d) => { setProfSCStartDate(format(d,'yyyy-MM-dd')); setScDateOpen(false); }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Rate Management */}
      <div style={{ background:'var(--surface)', border:'1px solid var(--glass-border)', borderRadius:12, overflow:'hidden' }}>
        <div style={{ padding:'12px 14px', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div>
            <div style={{ fontSize:10, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:4 }}>Current Rate</div>
            <div style={{ fontSize:22, fontWeight:800, color:'var(--accent)' }}>₱{(employee.rate||0).toFixed(2)}<span style={{ fontSize:12, color:'var(--text-3)', fontWeight:400 }}>/hr</span></div>
          </div>
          <button onClick={async () => { if (!await canDiscardRate()) return; setShowRateForm(f=>!f); setNewRate(''); setRateEffDate(''); setRateNote(''); }}
            style={{ padding:'7px 14px', background: showRateForm ? 'var(--surface-3)' : 'var(--accent)', border:'none', borderRadius:8, color:'#fff', fontSize:12, fontWeight:700, cursor:'pointer' }}>
            {showRateForm ? 'Cancel' : '+ Set New Rate'}
          </button>
        </div>
        {showRateForm && (
          <form onSubmit={handleSaveRate} style={{ padding:'12px 14px', borderTop:'1px solid var(--glass-border)', display:'flex', flexDirection:'column', gap:10, background:'var(--bg-2)' }}>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
              <div><div>{fieldLabel('New Rate (₱/hr)')}</div><input type="number" step="0.01" min="0" required value={newRate} onChange={e=>setNewRate(e.target.value)} placeholder="e.g. 55.00" style={inputStyle} /></div>
              <div><div>{fieldLabel('Effective Date')}</div><input type="date" required value={rateEffDate} onChange={e=>setRateEffDate(e.target.value)} style={inputStyle} /></div>
            </div>
            <div><div>{fieldLabel('Note (optional)')}</div><input value={rateNote} onChange={e=>setRateNote(e.target.value)} placeholder="e.g. Annual increase" style={inputStyle} /></div>
            <button type="submit" style={{ padding:'9px', background:'var(--accent)', border:'none', borderRadius:8, color:'#fff', fontSize:13, fontWeight:700, cursor:'pointer' }}>Save Rate Change</button>
          </form>
        )}
        <div style={{ borderTop:'1px solid var(--glass-border)' }}>
          <div style={{ padding:'8px 14px', fontSize:10, fontWeight:700, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em' }}>Rate History</div>
          {(employee.rateHistory||[]).length===0
            ? <div style={{ padding:'10px 14px', fontSize:12, color:'var(--text-3)' }}>No history yet.</div>
            : [...(employee.rateHistory||[])].sort((a,b)=>new Date(b.effectiveDate)-new Date(a.effectiveDate)).map((h,i)=>(
              editingRateIdx === i ? (
                <div key={i} style={{ padding:'10px 14px', borderTop:'1px solid rgba(255,255,255,0.04)', background:'var(--bg-2)' }}>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:8 }}>
                    <input type="number" step="0.01" min="0" value={editRateVal} onChange={e=>setEditRateVal(e.target.value)} placeholder="Rate" style={inputStyle} />
                    <input type="date" value={editRateDate} onChange={e=>setEditRateDate(e.target.value)} style={inputStyle} />
                  </div>
                  <input value={editRateNote} onChange={e=>setEditRateNote(e.target.value)} placeholder="Note (optional)" style={{...inputStyle, marginBottom:8}} />
                  <div style={{ display:'flex', gap:6, justifyContent:'flex-end' }}>
                    <button onClick={closeRateEdit} style={{ padding:'5px 12px', background:'var(--surface)', border:'1px solid var(--border)', borderRadius:6, color:'var(--text-2)', fontSize:11, fontWeight:600, cursor:'pointer' }}>Cancel</button>
                    <button onClick={() => {
                      const history = [...(employee.rateHistory||[])];
                      const entry = history.find(e => e.createdAt === h.createdAt) || history[i];
                      entry.rate = parseFloat(editRateVal) || entry.rate;
                      entry.effectiveDate = editRateDate || entry.effectiveDate;
                      entry.note = editRateNote;
                      upsertEmployee({ id: employee.id, rateHistory: history });
                      setEditingRateIdx(-1);
                    }} style={{ padding:'5px 12px', background:'var(--accent)', border:'none', borderRadius:6, color:'#fff', fontSize:11, fontWeight:700, cursor:'pointer' }}>Save</button>
                  </div>
                </div>
              ) : (
                <div key={i} style={{ padding:'10px 14px', borderTop:'1px solid rgba(255,255,255,0.04)', display:'flex', alignItems:'center', gap:12 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:14, fontWeight:700, color:i===0?'var(--accent)':'var(--text-1)' }}>₱{Number(h.rate).toFixed(2)}/hr {i===0&&<span style={{ marginLeft:8, fontSize:10, background:'var(--accent-light)', color:'var(--accent)', padding:'2px 7px', borderRadius:99, fontWeight:700 }}>Current</span>}</div>
                    {h.note&&<div style={{ fontSize:11, color:'var(--text-3)', marginTop:2 }}>{h.note}</div>}
                  </div>
                  <div style={{ textAlign:'right', flexShrink:0, display:'flex', alignItems:'center', gap:8 }}>
                    <div>
                      <div style={{ fontSize:11, fontWeight:600, color:'var(--text-2)' }}>Effective</div>
                      <div style={{ fontSize:12, fontWeight:700, color:'var(--text-1)' }}>{new Date(h.effectiveDate+'T00:00:00').toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'})}</div>
                    </div>
                    <button onClick={async () => { if (!await canDiscardRateEdit()) return; setEditingRateIdx(i); setEditRateVal(String(h.rate)); setEditRateDate(h.effectiveDate); setEditRateNote(h.note||''); }}
                      style={{ padding:'4px 7px', background:'var(--surface-2)', border:'1px solid var(--border)', borderRadius:5, color:'var(--text-2)', cursor:'pointer', fontSize:10, fontWeight:600 }}>
                      Edit
                    </button>
                    <button onClick={() => {
                      const sorted = [...(employeeRef.current.rateHistory||[])].sort((a,b)=>new Date(b.effectiveDate)-new Date(a.effectiveDate));
                      if (sorted.length <= 1) { alert('Cannot delete the only rate history entry.'); return; }
                      const target = sorted[i];
                      if (!window.confirm(`Delete the ₱${Number(target.rate).toFixed(2)}/hr entry effective ${new Date(target.effectiveDate+'T00:00:00').toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'})}?`)) return;
                      sorted.splice(i, 1);
                      const nextRate = sorted.length ? sorted[0].rate : employeeRef.current.rate;
                      upsertEmployee({ id: employee.id, rate: nextRate, rateHistory: sorted });
                    }}
                      style={{ padding:'4px 7px', background:'var(--surface-2)', border:'1px solid var(--border)', borderRadius:5, color:'var(--text-2)', cursor:'pointer', fontSize:10, fontWeight:600, display:'flex', alignItems:'center' }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(248,113,113,0.1)'; e.currentTarget.style.color = 'var(--red)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface-2)'; e.currentTarget.style.color = 'var(--text-2)'; }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              )
            ))}
        </div>
      </div>

      {/* Archive / Reactivate (primary remove path — keeps all history) */}
      {isArchived
        ? <button onClick={()=>{ setEmployeeActive(employee.id, true); onClose(); }} style={{ padding:'11px', background:'rgba(110,180,120,0.10)', border:'1px solid rgba(110,180,120,0.28)', borderRadius:12, color:'var(--green)', fontSize:13, fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:8 }}><ArchiveRestore size={14}/>Reactivate Employee</button>
        : <button onClick={()=>{ setEmployeeActive(employee.id, false); onClose(); }} style={{ padding:'11px', background:'rgba(217,164,65,0.10)', border:'1px solid rgba(217,164,65,0.28)', borderRadius:12, color:'var(--amber, #d9a441)', fontSize:13, fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:8 }}><Archive size={14}/>Archive Employee</button>
      }
      <div style={{ fontSize:10.5, color:'var(--text-3)', textAlign:'center', lineHeight:1.4, padding:'0 8px' }}>
        Archiving hides {getEmployeeDisplayName(employee)} from payroll, attendance and exports but keeps all past records. You can reactivate anytime.
      </div>

      {/* Permanent delete — for mistakes/duplicates only */}
      {!confirmDelete
        ? <button onClick={()=>setConfirmDelete(true)} style={{ alignSelf:'center', background:'none', border:'none', color:'var(--text-3)', fontSize:11, fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:5, opacity:0.8 }}><Trash2 size={12}/>Delete permanently</button>
        : <div style={{ background:'rgba(240,128,128,0.08)', border:'1px solid rgba(240,128,128,0.25)', borderRadius:12, padding:14 }}>
            <div style={{ fontSize:13, fontWeight:600, color:'var(--red)', marginBottom:4 }}>Delete permanently?</div>
            <div style={{ fontSize:11, color:'var(--text-3)', marginBottom:10 }}>This erases {getEmployeeDisplayName(employee)} entirely. Past payroll and attendance will lose their name/role. Prefer Archive unless this is a duplicate or mistake.</div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setConfirmDelete(false)} style={{ flex:1, padding:'8px', background:'var(--surface)', border:'1px solid var(--glass-border)', borderRadius:8, color:'var(--text-1)', fontSize:12, fontWeight:600, cursor:'pointer' }}>Cancel</button>
              <button onClick={()=>{ deleteEmployee(employee.id); onClose(); }} style={{ flex:1, padding:'8px', background:'var(--red)', border:'none', borderRadius:8, color:'#fff', fontSize:12, fontWeight:700, cursor:'pointer' }}>Delete</button>
            </div>
          </div>
      }
    </div>
  );

  const inner = (
    <div style={{ display:'flex', flexDirection:'column', overflow:'hidden', height:'100%' }}>
      {/* Header — on mobile this panel is full-screen (fixed inset:0) and draws
          behind the iOS status bar, so add the safe-area top inset here. */}
      <div style={{ display:'flex', alignItems:'center', gap:10, padding: isMobile ? 'calc(12px + env(safe-area-inset-top, 0px)) 14px 12px' : '12px 14px', borderBottom:'1px solid var(--glass-border)', flexShrink:0 }}>
        <div style={{ width:36, height:36, borderRadius:'50%', flexShrink:0, background:'var(--surface-3)', border:'2px solid var(--accent)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:800, color:'var(--accent)' }}>{getEmployeeDisplayName(employee)[0]}</div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ display:'flex', alignItems:'center', gap:7 }}>
            <span style={{ fontSize:14, fontWeight:700, color:'var(--text-1)' }}>{getEmployeeDisplayName(employee)}</span>
            {isArchived && <span style={{ fontSize:9.5, fontWeight:800, letterSpacing:0.3, textTransform:'uppercase', color:'var(--amber, #d9a441)', background:'rgba(217,164,65,0.14)', border:'1px solid rgba(217,164,65,0.3)', borderRadius:5, padding:'2px 6px' }}>Archived</span>}
          </div>
          <div style={{ fontSize:11, color:'var(--text-3)' }}>{employee.role||'Staff'} · ₱{(employee.rate||0).toFixed(2)}/hr</div>
        </div>
        <button onClick={onClose} style={{ background:'var(--surface-2)', border:'1px solid var(--glass-border)', borderRadius:8, width:30, height:30, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer', color:'var(--text-2)', flexShrink:0 }}><X size={15}/></button>
      </div>
      {/* Tabs + DatePicker (date picker only on Activity Log) */}
      <div style={{ display:'flex', alignItems:'center', borderBottom:'1px solid var(--glass-border)', flexShrink:0 }}>
        {[{id:'log',label:'Activity Log',icon:<Clock size={12}/>},{id:'profile',label:'Profile',icon:<User size={12}/>}].map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{ display:'flex', alignItems:'center', gap:5, padding:'10px 14px', fontSize:12, fontWeight:600, background:'none', border:'none', cursor:'pointer', color:activeTab===tab.id?'var(--accent)':'var(--text-3)', borderBottom:`2px solid ${activeTab===tab.id?'var(--accent)':'transparent'}`, transition:'all 0.15s', whiteSpace:'nowrap' }}>{tab.icon}{tab.label}</button>
        ))}
        {activeTab === 'log' && (
          <div style={{ marginLeft:'auto', paddingRight:12, display:'flex', alignItems:'center', gap:8 }}>
            <button onClick={() => { setPayslipEpData(computePayslipData()); setProfilePayslip(true); }}
              className="btn btn-ghost btn-sm" style={{ gap:4, fontSize:11 }}>
              🧾 Payslip
            </button>
            <DateRangePicker value="custom" customOnly={true} customStart={customStart} customEnd={customEnd} onChange={handleRangeChange} />
          </div>
        )}
      </div>
      {/* Summary strip – only on Activity Log */}
      {activeTab === 'log' && (
      <div style={{ padding:'6px 14px', background:'var(--surface)', borderBottom:'1px solid var(--glass-border)', display:'flex', alignItems:'center', gap:16, flexShrink:0, flexWrap:'wrap' }}>
        {(() => {
          const paidDisplay = totalPaidWithOT;
          const diff = paidDisplay - totals.scheduled;
          return [
            ['Scheduled', minsToHours(totals.scheduled), 'var(--text-1)'],
            ['Paid Hrs',  minsToHours(paidDisplay), 'var(--green)'],
            ['Diff.', diff===0?'0h':(diff<0?`-${minsToHours(Math.abs(diff))}`:'+'+minsToHours(diff)), diff<0?'var(--red)':diff>0?'var(--green)':'var(--text-1)'],
          ].map(([l,v,c]) => (
            <div key={l}><div style={{ fontSize:9, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em' }}>{l}</div><div style={{ fontSize:12, fontWeight:800, color:c }}>{v}</div></div>
          ));
        })()}
        <div style={{ marginLeft:'auto', textAlign:'right' }}>
          <div style={{ fontSize:9, color:'var(--text-3)', textTransform:'uppercase', letterSpacing:'0.05em' }}>Est. Pay</div>
          <div style={{ fontSize:12, fontWeight:800, color:'var(--accent)' }}>₱{totalEarnings}</div>
        </div>
      </div>
      )}
      {/* Content */}
      <div style={{ flex:1, overflowY:'auto', padding: isMobile ? '12px 14px calc(90px + env(safe-area-inset-bottom, 0px))' : '12px 14px', display:'flex', flexDirection:'column', gap:10, minHeight:0 }}>
        {activeTab==='log'     && renderLog()}
        {activeTab==='profile' && renderProfile()}
      </div>
    </div>
  );

  return createPortal(
    <>
      {profilePayslip && (
        <PayslipModal
          ep={payslipEpData}
          periodLabel={`${format(new Date(customStart+'T00:00:00'), 'MMM d')} – ${format(new Date(customEnd+'T00:00:00'), 'MMM d, yyyy')}`}
          onClose={() => setProfilePayslip(false)}
        />
      )}
      {isMobile
        ? <div style={{ position:'fixed', inset:0, zIndex:90, background:'var(--bg-2)', display:'flex', flexDirection:'column', overflow:'hidden' }}>{inner}</div>
        : (
          <div style={{ position:'fixed', inset:0, zIndex:2000, background:'rgba(0,0,0,0.6)', backdropFilter:'blur(4px)', display:'flex', alignItems:'center', justifyContent:'center', padding:'20px 16px' }} onClick={onClose}>
            <div onClick={e => e.stopPropagation()}
              style={{ width:'100%', maxWidth:modalMaxW, maxHeight:'88vh', background:'var(--bg-2)', border:'1px solid var(--glass-border)', borderRadius:20, display:'flex', flexDirection:'column', overflow:'hidden', boxShadow:'var(--shadow-lg)' }}>
              {inner}
            </div>
          </div>
        )}
    </>,
    document.body
  );
}
