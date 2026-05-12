import React, { useState, useRef, useEffect, useMemo } from 'react';
import Papa from 'papaparse';
import html2canvas from 'html2canvas';
import { startOfWeek, endOfWeek, eachDayOfInterval, format, parse, differenceInMinutes, addDays } from 'date-fns';
import { FileSpreadsheet, Trash2, ChevronLeft, ChevronRight, CheckCircle, XCircle, AlertCircle, Edit2, ChevronDown, Clock, Download, Calendar, UserCheck, Users } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import EmployeeProfileModalTest from '../components/EmployeeProfileModalTest';
import DateRangePicker from '../components/DateRangePicker';
import ActivityLogPanel from '../components/ActivityLogPanel';
import { LATE_THRESHOLD_MINUTES, getTodayPH } from '../lib/attendanceUtils';
import { getEmployeeDisplayName, getEmployeeMatchKey } from '../lib/utils';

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

const glass = (extra) => ({
  background: extra ? C.glass2 : C.glass,
  backdropFilter: 'blur(16px) saturate(180%)',
  WebkitBackdropFilter: 'blur(16px) saturate(180%)',
  borderRadius: C.radius,
  border: `1px solid ${C.border}`,
  boxShadow: `${C.shadowM}, ${C.shadowI}`,
});

// ─── Time slots generator ───────────────────────────────────────────
const TIME_SLOTS = (() => {
  const slots = [];
  for (let h = 9; h <= 23; h++) {
    const period = h < 12 ? 'AM' : 'PM';
    const display = h <= 12 ? h : h - 12;
    slots.push(`${display}:00 ${period}`);
  }
  slots.push('12:00 AM');
  return slots;
})();

// ─── Helpers ────────────────────────────────────────────────────────
const parseTime = (t) => {
  if (!t) return null;
  try { const d = parse(t, 'h:mm a', new Date()); return isNaN(d.getTime()) ? null : d; }
  catch { return null; }
};
const to24Hour = (t) => {
  if (!t) return '';
  try { const d = parse(t, 'h:mm a', new Date()); return isNaN(d) ? '' : format(d, 'HH:mm'); }
  catch { return ''; }
};
const to12Hour = (t) => {
  if (!t) return '';
  try { const d = parse(t, 'HH:mm', new Date()); return isNaN(d) ? '' : format(d, 'h:mm a'); }
  catch { return ''; }
};
const addHours = (timeStr, hours) => {
  if (!timeStr) return '';
  const idx = TIME_SLOTS.indexOf(timeStr);
  if (idx === -1) return '';
  const newIdx = idx + hours;
  return newIdx < TIME_SLOTS.length ? TIME_SLOTS[newIdx] : TIME_SLOTS[TIME_SLOTS.length - 1];
};

// ─── Sub-components ─────────────────────────────────────────────────

function StatusBadge({ status, lateMins }) {
  const cfg = {
    present:  [C.green, C.greenBg, 'PRESENT'],
    late:     [C.amber, C.amberBg, `LATE ${lateMins}m`],
    absent:   [C.red, C.redBg, 'ABSENT'],
    incomplete: [C.red, C.redBg, 'INCOMPLETE'],
    off:      [C.text3, 'rgba(255,255,255,0.04)', 'OFF'],
    future:   [C.text3, 'rgba(255,255,255,0.04)', '—'],
    nodata:   [C.text3, 'rgba(255,255,255,0.04)', 'NO DATA'],
  };
  const [color, bg, label] = cfg[status] || cfg.nodata;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', padding: '2px 8px',
      background: bg, color, borderRadius: 20, fontSize: 9,
      fontWeight: 700, letterSpacing: '0.04em', flexShrink: 0,
    }}>{label}</span>
  );
}

function TimeSelect({ value, onChange, placeholder = '— Off —', disabled = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <button type="button" disabled={disabled}
        onClick={() => !disabled && setOpen(o => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 12px', borderRadius: 10,
          background: disabled ? 'rgba(255,255,255,0.03)' : C.glass2,
          border: `1px solid ${open ? C.accent : C.border}`,
          color: value ? C.text1 : C.text3, fontSize: 13, fontWeight: value ? 600 : 400,
          cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.4 : 1,
          transition: 'all 0.15s', textAlign: 'left',
        }}>
        <span>{value || placeholder}</span>
        <ChevronDown size={14} style={{ color: C.text3, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 9999,
          background: '#1a1a22', border: `1px solid ${C.borderLit}`, borderRadius: 10,
          boxShadow: C.shadowL, maxHeight: 200, overflowY: 'auto',
        }}>
          <div onClick={() => { onChange(''); setOpen(false); }}
            style={{ padding: '10px 12px', fontSize: 12, color: C.text3, cursor: 'pointer', borderBottom: `1px solid ${C.border}` }}>
            {placeholder}
          </div>
          {options.map(opt => (
            <div key={opt} onClick={() => { onChange(opt); setOpen(false); }}
              style={{
                padding: '10px 12px', fontSize: 13, fontWeight: 500,
                color: value === opt ? C.accent : C.text1,
                background: value === opt ? C.accentBg : 'transparent', cursor: 'pointer',
              }}>{opt}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main component ─────────────────────────────────────────────────
export default function AttendanceTest() {
  const { staffRecords, importStaff, importLegacyAttendance, clearStaffData, employees, updateStaffRecord, saveWeekSchedule, getWeekSchedule, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd } = useApp();
  const { user } = useAuth();
  const userEmail = user?.email || '';

  const todayPHStr = useMemo(() => getTodayPH(), []);

  const recordMap = useMemo(() => {
    const m = new Map();
    for (const r of staffRecords) m.set(`${r.staff}_${r.inDate}`, r);
    return m;
  }, [staffRecords]);

  const [toast, setToast] = useState(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef(null);
  const legacyFileRef = useRef(null);
  const exportRef = useRef(null);

  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(new Date());
  const [slideDir, setSlideDir] = useState(null);
  const [slideKey, setSlideKey] = useState(0);

  const weekStart = sharedDateStart ? new Date(sharedDateStart) : startOfWeek(currentDate, { weekStartsOn: 1 });
  const weekEnd = sharedDateEnd ? new Date(sharedDateEnd) : endOfWeek(currentDate, { weekStartsOn: 1 });
  const daysInWeek = eachDayOfInterval({ start: weekStart, end: weekEnd });

  const [editingCell, setEditingCell] = useState(null);
  const [profileEmp, setProfileEmp] = useState(null);
  const [editingScheduleEmp, setEditingScheduleEmp] = useState(null);
  const [editingScheduleWeek, setEditingScheduleWeek] = useState('');
  const [scheduleRows, setScheduleRows] = useState({});

  const [viewMode, setViewMode] = useState('day');
  const [selectedEmp, setSelectedEmp] = useState(null);

  const showToast = (msg, type) => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  // ─── Upload handlers ───────────────────────────────────────────
  const handleFileUpload = (file) => {
    if (!file) return;
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: (r) => {
        const { added, updated } = importStaff(r.data);
        showToast(`Imported ${added} new${updated > 0 ? `, updated ${updated}` : ''} records!`, 'success');
      },
      error: (e) => showToast(`CSV error: ${e.message}`, 'error'),
    });
  };

  const handleLegacyUpload = (file) => {
    if (!file) return;
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: (r) => {
        const { addedRecords, updatedRecords, addedScheds, matchedNames, unmatchedNames } = importLegacyAttendance(r.data);
        let msg = `Imported ${addedRecords} records`;
        if (updatedRecords) msg += `, updated ${updatedRecords}`;
        msg += `, ${addedScheds} schedule weeks`;
        if (matchedNames.length) msg += ` (${matchedNames.join(', ')})`;
        if (unmatchedNames.length) msg += `. Skipped: ${unmatchedNames.join(', ')}`;
        showToast(msg, 'success');
      },
    });
  };

  const handleExport = async () => {
    if (!exportRef.current) return;
    const canvas = await html2canvas(exportRef.current, { backgroundColor: '#ffffff', scale: 2 });
    const link = document.createElement('a');
    link.download = `Schedule-${format(weekStart, 'MMM-d')}-${format(weekEnd, 'MMM-d-yyyy')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  // ─── Attendance edit ───────────────────────────────────────────
  const handleSaveEdit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const in24 = fd.get('inTime') || '';
    const out24 = fd.get('outTime') || '';
    const inStr = to12Hour(in24);
    const outStr = to12Hour(out24);
    const missingClockOut = !!inStr && !outStr;

    let paidMinutes = 0;
    if (inStr && outStr) {
      const i = parseTime(inStr), o = parseTime(outStr);
      if (i && o) { let d = differenceInMinutes(o, i); if (d < 0) d += 1440; paidMinutes = d; }
    }
    updateStaffRecord(getEmployeeMatchKey(editingCell.employee), format(editingCell.date, 'yyyy-MM-dd'), {
      inTime: inStr, outTime: outStr, missingClockOut, paidMinutes,
    });
    setEditingCell(null);
  };

  // ─── Schedule edit ────────────────────────────────────────────
  const openScheduleModal = (emp, forDay) => {
    const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    const refDay = forDay || weekStart;
    const wsDate = startOfWeek(refDay, { weekStartsOn: 1 });
    const wsStr = format(wsDate, 'yyyy-MM-dd');
    const wk = getWeekSchedule(emp, wsStr);
    const init = {};
    DAYS.forEach(d => { init[d] = { in: wk?.[d]?.in || '', out: wk?.[d]?.out || '' }; });
    setScheduleRows(init);
    setEditingScheduleEmp(emp);
    setEditingScheduleWeek(wsStr);
  };

  const handleScheduleInChange = (day, val) => {
    const outVal = val ? addHours(val, 9) : '';
    setScheduleRows(p => ({ ...p, [day]: { in: val, out: outVal } }));
  };
  const handleScheduleOutChange = (day, val) => {
    setScheduleRows(p => ({ ...p, [day]: { ...p[day], out: val } }));
  };
  const handleSaveSchedule = (e) => {
    e.preventDefault();
    const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    const ns = {};
    DAYS.forEach(d => { ns[d] = { in: scheduleRows[d]?.in || '', out: scheduleRows[d]?.out || '', isOff: !scheduleRows[d]?.in }; });
    saveWeekSchedule(editingScheduleEmp.id, editingScheduleWeek, ns);
    if (editingScheduleEmp.email) {
      const sendPush = httpsCallable(functions, 'sendPushNotification');
      const wsD = new Date(editingScheduleWeek);
      const weD = addDays(wsD, 6);
      const label = `${format(wsD, 'MMM d')} – ${format(weD, 'MMM d')}`;
      sendPush({ targetEmails: [editingScheduleEmp.email], title: 'Schedule Updated', body: `Your schedule for ${label} has been updated`, tag: 'schedule-update' }).catch(() => {});
    }
    setEditingScheduleEmp(null);
  };

  // ESC handlers
  useEffect(() => {
    if (!editingScheduleEmp && !editingCell) return;
    const h = (e) => { if (e.key === 'Escape') { setEditingScheduleEmp(null); setEditingCell(null); } };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [editingScheduleEmp, editingCell]);

  // ─── Status helpers ────────────────────────────────────────────
  const getDayStatus = (emp, day, recordMapLocal, todayStr) => {
    const ds = format(day, 'yyyy-MM-dd');
    const dn = format(day, 'EEE');
    const wsStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const sched = getWeekSchedule(emp, wsStr)?.[dn];
    const isOff = !sched || sched.isOff || !sched.in;
    const isFuture = ds > todayStr;
    const rec = recordMapLocal.get(`${getEmployeeMatchKey(emp)}_${ds}`);

    if (isOff) return { status: 'off', color: C.text3, bg: C.glass };
    if (isFuture) return { status: 'future', color: C.text3, bg: C.glass };
    if (!rec || !rec.inTime) return { status: 'absent', color: C.red, bg: C.redBg };
    if (rec.missingClockOut) return { status: 'incomplete', color: C.red, bg: C.redBg };

    // Check late
    if (sched?.in && !sched.isOff) {
      const ai = parseTime(rec.inTime), si = parseTime(sched.in);
      if (ai && si) {
        const lateMins = differenceInMinutes(ai, si);
        if (lateMins > LATE_THRESHOLD_MINUTES) return { status: 'late', color: C.amber, bg: C.amberBg, lateMins };
      }
    }
    return { status: 'present', color: C.green, bg: C.greenBg };
  };

  // ─── Render ────────────────────────────────────────────────────
  return (
    <div style={{ background: C.bg, minHeight: '100vh', fontFamily: "'Inter', system-ui, -apple-system, sans-serif", paddingBottom: 80 }}>
      {/* Ambient glows */}
      <div style={{ position: 'fixed', top: '-15%', right: '-25%', width: '65vw', height: '65vw', maxWidth: 400, maxHeight: 400, borderRadius: '50%', background: `radial-gradient(circle, ${C.accentG} 0%, transparent 65%)`, pointerEvents: 'none', zIndex: 0 }} />
      <div style={{ position: 'fixed', bottom: '5%', left: '-15%', width: '55vw', height: '55vw', maxWidth: 300, maxHeight: 300, borderRadius: '50%', background: 'radial-gradient(circle, rgba(110,231,168,0.06) 0%, transparent 65%)', pointerEvents: 'none', zIndex: 0 }} />

      {/* ── Toast ── */}
      {toast && (
        <div className="fade-in" style={{
          position: 'fixed', top: 16, left: 16, right: 16, zIndex: 9999,
          padding: '12px 16px', borderRadius: C.radiusSm,
          background: toast.type === 'success' ? C.greenBg : C.redBg,
          border: `1px solid ${toast.type === 'success' ? C.green : C.red}`,
          color: toast.type === 'success' ? C.green : C.red,
          fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8,
          boxShadow: C.shadowL,
        }}>
          {toast.type === 'success' ? <CheckCircle size={16} /> : <XCircle size={16} />}
          {toast.msg}
        </div>
      )}

      {/* ── Sticky Header ── */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: 'rgba(7,8,14,0.72)',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        borderBottom: `1px solid ${C.border}`,
        padding: '12px 16px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: C.text1, letterSpacing: '-0.02em' }}>Attendance</h1>
          <div style={{ display: 'flex', gap: 6 }}>
            {/* Hidden file inputs */}
            <input type="file" accept=".csv" style={{ display: 'none' }} ref={fileInputRef} onChange={e => handleFileUpload(e.target.files[0])} />
            <input type="file" accept=".csv" style={{ display: 'none' }} ref={legacyFileRef} onChange={e => { handleLegacyUpload(e.target.files[0]); e.target.value = ''; }} />
            <button onClick={() => fileInputRef.current?.click()} style={{
              width: 32, height: 32, borderRadius: C.radiusSm, background: C.glass2,
              border: `1px solid ${C.border}`, color: C.text2,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', boxShadow: C.shadowS,
            }} title="Upload CSV"><FileSpreadsheet size={14} /></button>
            <button onClick={() => legacyFileRef.current?.click()} style={{
              width: 32, height: 32, borderRadius: C.radiusSm, background: C.glass2,
              border: `1px solid ${C.border}`, color: C.text2,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', boxShadow: C.shadowS,
            }} title="Import Legacy"><Download size={14} /></button>
            <button onClick={() => setActivityOpen(true)} style={{
              width: 32, height: 32, borderRadius: C.radiusSm, background: C.glass2,
              border: `1px solid ${C.border}`, color: C.text2,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', boxShadow: C.shadowS,
            }}><Clock size={14} /></button>
            {!confirmClear ? (
              <button onClick={() => setConfirmClear(true)} style={{
                width: 32, height: 32, borderRadius: C.radiusSm,
                background: C.redBg, border: `1px solid rgba(240,128,128,0.2)`, color: C.red,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', boxShadow: C.shadowS,
              }}><Trash2 size={14} /></button>
            ) : (
              <div style={{ display: 'flex', gap: 4 }}>
                <button onClick={() => setConfirmClear(false)} style={{
                  padding: '0 10px', height: 32, borderRadius: C.radiusSm, background: C.glass2,
                  border: `1px solid ${C.border}`, color: C.text2, fontSize: 11, fontWeight: 600, cursor: 'pointer',
                }}>No</button>
                <button onClick={() => { clearStaffData(); setConfirmClear(false); showToast('All attendance data cleared', 'success'); }} style={{
                  padding: '0 10px', height: 32, borderRadius: C.radiusSm,
                  background: C.red, border: 'none', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                }}>Clear All?</button>
              </div>
            )}
          </div>
        </div>

        {/* Week navigation */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button onClick={() => {
            setSlideDir('left'); setSlideKey(k => k + 1);
            setSharedDateStart(''); setSharedDateEnd('');
            setCurrentDate(d => { const n = new Date(d); n.setDate(n.getDate()-7); return n; });
          }} style={{
            width: 30, height: 30, borderRadius: 8, background: C.glass2,
            border: `1px solid ${C.border}`, color: C.text2,
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
          }}><ChevronLeft size={16} /></button>
          <DateRangePicker
            value="custom" customOnly={true}
            customStart={sharedDateStart || format(weekStart, 'yyyy-MM-dd')}
            customEnd={sharedDateEnd || format(weekEnd, 'yyyy-MM-dd')}
            contextDate={selectedDay}
            onChange={(key, start, end) => {
              setSlideDir(null); setSlideKey(k => k + 1);
              if (start) setSharedDateStart(start);
              if (end) setSharedDateEnd(end);
            }}
          />
          <button onClick={() => {
            setSlideDir('right'); setSlideKey(k => k + 1);
            setSharedDateStart(''); setSharedDateEnd('');
            setCurrentDate(d => { const n = new Date(d); n.setDate(n.getDate()+7); return n; });
          }} style={{
            width: 30, height: 30, borderRadius: 8, background: C.glass2,
            border: `1px solid ${C.border}`, color: C.text2,
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
          }}><ChevronRight size={16} /></button>
        </div>
      </div>

      <ActivityLogPanel page="attendance" open={activityOpen} onClose={() => setActivityOpen(false)} />

      {/* ── Content ── */}
      <div key={slideKey} className={slideDir === 'right' ? 'attend-slide-right' : slideDir === 'left' ? 'attend-slide-left' : ''}
        style={{ padding: '10px 12px', position: 'relative', zIndex: 1 }}>

        {/* ── View Toggle ── */}
        <div style={{ display: 'flex', background: C.glass, borderRadius: 12, padding: 3, marginBottom: 10, border: `1px solid ${C.border}` }}>
          {[
            ['day', Calendar, 'Day View'],
            ['employee', Users, 'Employee View'],
          ].map(([mode, Icon, label]) => (
            <button key={mode} onClick={() => setViewMode(mode)} style={{
              flex: 1, padding: '8px 0', borderRadius: 10, border: 'none',
              background: viewMode === mode ? C.accent : 'transparent',
              color: viewMode === mode ? '#fff' : C.text2,
              fontSize: 12, fontWeight: 700, cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              transition: 'all 0.2s',
            }}><Icon size={14} />{label}</button>
          ))}
        </div>

        {/* ═══════════ DAY VIEW ═══════════ */}
        {viewMode === 'day' && (
          <>
            {/* Day pill selector */}
            <div className="hide-scrollbar" style={{
              display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 6, marginBottom: 8,
            }}>
              {daysInWeek.map(day => {
                const isActive = format(day, 'yyyy-MM-dd') === format(selectedDay, 'yyyy-MM-dd');
                const isToday = format(day, 'yyyy-MM-dd') === todayPHStr;
                return (
                  <button key={day.toString()} onClick={() => setSelectedDay(day)} style={{
                    flexShrink: 0, minWidth: 44, padding: '6px 8px', borderRadius: 12,
                    border: `1px solid ${isActive ? C.accent : C.border}`,
                    background: isActive ? C.accent : C.glass2,
                    color: isActive ? '#fff' : isToday ? C.accent : C.text2,
                    fontSize: 10, fontWeight: isActive ? 700 : 600, cursor: 'pointer',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                    transition: 'all 0.15s',
                  }}>
                    <span style={{ fontSize: 8, opacity: 0.7, textTransform: 'uppercase' }}>{format(day, 'EEE')}</span>
                    <span style={{ fontSize: 16, fontWeight: 800, lineHeight: 1 }}>{format(day, 'd')}</span>
                  </button>
                );
              })}
            </div>

            {/* Employee cards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {employees.map(emp => {
                const ds = format(selectedDay, 'yyyy-MM-dd');
                const dn = format(selectedDay, 'EEE');
                const wsStr = format(startOfWeek(selectedDay, { weekStartsOn: 1 }), 'yyyy-MM-dd');
                const daySched = getWeekSchedule(emp, wsStr)?.[dn];
                const isOff = !daySched || daySched.isOff || !daySched.in;
                const isFuture = ds > todayPHStr;
                const rec = recordMap.get(`${getEmployeeMatchKey(emp)}_${ds}`);
                const statusInfo = getDayStatus(emp, selectedDay, recordMap, todayPHStr);
                const borderColor = statusInfo.color;

                return (
                  <div key={emp.id} style={{
                    ...glass(), overflow: 'hidden',
                    borderLeft: `3px solid ${isOff || isFuture ? C.border : borderColor}`,
                    opacity: isOff ? 0.55 : 1,
                  }}>
                    {/* Top row: employee info + status */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px' }}>
                      {/* Avatar */}
                      <div onClick={() => setProfileEmp(emp)} style={{
                        width: 38, height: 38, borderRadius: '50%', flexShrink: 0, cursor: 'pointer',
                        background: `linear-gradient(135deg, ${C.accentG}, ${C.accentBg})`,
                        border: `2px solid ${C.accent}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 15, fontWeight: 800, color: C.accent,
                      }}>{getEmployeeDisplayName(emp)[0]}</div>

                      {/* Name + role */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.text1 }}>{getEmployeeMatchKey(emp)}</div>
                        <div style={{ fontSize: 10, color: C.text3, marginTop: 1 }}>{emp.role}</div>
                      </div>

                      {/* Status + times */}
                      <div style={{ textAlign: 'right', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {isOff ? (
                          <StatusBadge status="off" />
                        ) : isFuture ? (
                          <StatusBadge status="future" />
                        ) : rec?.missingClockOut ? (
                          <StatusBadge status="incomplete" />
                        ) : rec?.inTime ? (
                          <>
                            <div style={{ fontSize: 12, fontWeight: 700, color: statusInfo.color, lineHeight: 1.3 }}>
                              {rec.inTime} – {rec.outTime || '???'}
                            </div>
                            <StatusBadge status={statusInfo.status} lateMins={statusInfo.lateMins} />
                          </>
                        ) : (
                          <StatusBadge status="absent" />
                        )}
                        {daySched?.in && !isOff && (
                          <div style={{ fontSize: 9, color: C.text3 }}>{daySched.in} – {daySched.out}</div>
                        )}
                      </div>
                    </div>

                    {/* Action row */}
                    <div style={{ display: 'flex', borderTop: `1px solid ${C.border}` }}>
                      <button onClick={() => setEditingCell({ employee: emp, date: selectedDay, record: rec })} style={{
                        flex: 1, padding: '8px 0', background: 'transparent', border: 'none',
                        color: C.text2, fontSize: 10, fontWeight: 600, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                        borderRight: `1px solid ${C.border}`,
                      }}><Edit2 size={11} />Edit Time</button>
                      <button onClick={() => openScheduleModal(emp, selectedDay)} style={{
                        flex: 1, padding: '8px 0', background: 'transparent', border: 'none',
                        color: C.text2, fontSize: 10, fontWeight: 600, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                      }}><Calendar size={11} />Schedule</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* ═══════════ EMPLOYEE VIEW ═══════════ */}
        {viewMode === 'employee' && (
          <>
            {/* Employee pill selector */}
            <div className="hide-scrollbar" style={{
              display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 6, marginBottom: 10,
            }}>
              {employees.map(emp => {
                const isActive = selectedEmp?.id === emp.id;
                return (
                  <button key={emp.id} onClick={() => setSelectedEmp(emp)} style={{
                    flexShrink: 0, padding: '6px 12px', borderRadius: 20,
                    border: `1px solid ${isActive ? C.accent : C.border}`,
                    background: isActive ? C.accent : C.glass2,
                    color: isActive ? '#fff' : C.text2,
                    fontSize: 11, fontWeight: 700, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 6, transition: 'all 0.15s',
                  }}>
                    <span style={{
                      width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
                      background: isActive ? 'rgba(255,255,255,0.2)' : C.accentBg,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 9, fontWeight: 800, color: isActive ? '#fff' : C.accent,
                    }}>{getEmployeeDisplayName(emp)[0]}</span>
                    {getEmployeeMatchKey(emp)}
                  </button>
                );
              })}
            </div>

            {!selectedEmp ? (
              <div style={{ ...glass(), padding: 36, textAlign: 'center', color: C.text3, fontSize: 13 }}>
                Select an employee above to see their week
              </div>
            ) : (() => {
              let mPaid = 0, mSched = 0;
              daysInWeek.forEach(day => {
                const ds = format(day, 'yyyy-MM-dd');
                const dn = format(day, 'EEE');
                const wsStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
                const daySched = getWeekSchedule(selectedEmp, wsStr)?.[dn];
                const rec = recordMap.get(`${getEmployeeMatchKey(selectedEmp)}_${ds}`);
                if (rec) mPaid += (rec.paidMinutes || 0);
                if (daySched?.in && !daySched.isOff) {
                  const si = parseTime(daySched.in), so = parseTime(daySched.out);
                  if (si && so) { let d = differenceInMinutes(so, si); if (d < 0) d += 1440; mSched += d; }
                }
              });

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {/* Employee summary card */}
                  <div onClick={() => setProfileEmp(selectedEmp)} style={{
                    ...glass(), padding: '12px', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer',
                  }}>
                    <div style={{
                      width: 42, height: 42, borderRadius: '50%', flexShrink: 0,
                      background: `linear-gradient(135deg, ${C.accentG}, ${C.accentBg})`,
                      border: `2px solid ${C.accent}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 17, fontWeight: 800, color: C.accent,
                    }}>{getEmployeeDisplayName(selectedEmp)[0]}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: C.text1 }}>{getEmployeeMatchKey(selectedEmp)}</div>
                      <div style={{ fontSize: 10, color: C.text3 }}>{selectedEmp.role} · Tap for full profile</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: C.accent }}>{(mPaid / 60).toFixed(1)}h</div>
                      <div style={{ fontSize: 10, color: C.text3 }}>{(mSched / 60).toFixed(1)}h sched</div>
                    </div>
                  </div>

                  {/* Day cards */}
                  {daysInWeek.map(day => {
                    const ds = format(day, 'yyyy-MM-dd');
                    const dn = format(day, 'EEE');
                    const wsStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
                    const daySched = getWeekSchedule(selectedEmp, wsStr)?.[dn];
                    const isOff = !daySched || daySched.isOff || !daySched.in;
                    const isFuture = ds > todayPHStr;
                    const rec = recordMap.get(`${getEmployeeMatchKey(selectedEmp)}_${ds}`);
                    const statusInfo = getDayStatus(selectedEmp, day, recordMap, todayPHStr);

                    return (
                      <div key={day.toString()} style={{
                        ...glass(), overflow: 'hidden',
                        borderLeft: `3px solid ${isOff || isFuture ? C.border : statusInfo.color}`,
                        opacity: isOff ? 0.55 : 1,
                      }}>
                        <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, padding: '10px 12px' }}>
                          {/* Day number */}
                          <div style={{ textAlign: 'center', minWidth: 32, flexShrink: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                            <div style={{ fontSize: 8, fontWeight: 700, color: C.text3, textTransform: 'uppercase' }}>{format(day, 'EEE')}</div>
                            <div style={{ fontSize: 18, fontWeight: 800, color: C.text1, lineHeight: 1 }}>{format(day, 'd')}</div>
                          </div>

                          {/* Divider */}
                          <div style={{ width: 1, background: C.border, flexShrink: 0 }} />

                          {/* Content */}
                          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div>
                              <div style={{ fontSize: 7, fontWeight: 700, color: C.text3, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>Attendance</div>
                              {rec?.missingClockOut ? (
                                <div style={{ fontSize: 11, fontWeight: 700, color: C.red, display: 'flex', alignItems: 'center', gap: 4 }}>
                                  <AlertCircle size={11} />Missing Out ({rec.inTime})
                                </div>
                              ) : rec?.inTime ? (
                                <div style={{ fontSize: 12, fontWeight: 700, color: statusInfo.color }}>{rec.inTime} – {rec.outTime}</div>
                              ) : isFuture ? (
                                <span style={{ fontSize: 11, color: C.text3 }}>—</span>
                              ) : (
                                <span style={{ fontSize: 11, color: C.text3 }}>No Data</span>
                              )}
                            </div>
                            <div>
                              <div style={{ fontSize: 7, fontWeight: 700, color: C.text3, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>Schedule</div>
                              {isOff ? (
                                <span style={{ padding: '1px 6px', background: 'rgba(255,255,255,0.05)', borderRadius: 8, fontSize: 9, fontWeight: 700, color: C.text3 }}>OFF</span>
                              ) : (
                                <div style={{ fontSize: 11, color: C.text2 }}>{daySched?.in} – {daySched?.out}</div>
                              )}
                            </div>
                          </div>

                          {/* Actions */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center' }}>
                            <button onClick={() => setEditingCell({ employee: selectedEmp, date: day, record: rec })} style={{
                              width: 28, height: 28, borderRadius: 8, background: C.glass2,
                              border: `1px solid ${C.border}`, color: C.text2,
                              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                            }}><Edit2 size={12} /></button>
                            <button onClick={() => openScheduleModal(selectedEmp, day)} style={{
                              width: 28, height: 28, borderRadius: 8, background: C.glass2,
                              border: `1px solid ${C.border}`, color: C.text2,
                              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                            }}><Calendar size={12} /></button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </>
        )}
      </div>

      {/* ═══════════ BOTTOM SHEET: Edit Attendance ═══════════ */}
      {editingCell && (
        <div className="modal-overlay" onClick={() => setEditingCell(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: C.text1 }}>Edit Attendance</div>
                <div style={{ fontSize: 12, color: C.text2, marginTop: 2 }}>
                  {getEmployeeDisplayName(editingCell.employee)} · {format(editingCell.date, 'EEE, MMM d, yyyy')}
                </div>
              </div>
              <button style={{
                width: 32, height: 32, borderRadius: 10, background: C.glass2,
                border: `1px solid ${C.border}`, color: C.text2,
                display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
              }} onClick={() => setEditingCell(null)}><XCircle size={18} /></button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: C.text2, marginBottom: 6 }}>Clock In</label>
                <input type="time" name="inTime" className="input"
                  defaultValue={editingCell.record?.inTime ? to24Hour(editingCell.record.inTime) : ''}
                  style={{ background: C.glass2, border: `1px solid ${C.border}`, borderRadius: 10, color: C.text1, padding: '10px 14px', fontSize: 14, width: '100%' }}
                />
              </div>
              <div style={{ marginBottom: 24 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: C.text2, marginBottom: 6 }}>Clock Out</label>
                <input type="time" name="outTime" className="input"
                  defaultValue={editingCell.record?.outTime ? to24Hour(editingCell.record.outTime) : ''}
                  style={{ background: C.glass2, border: `1px solid ${C.border}`, borderRadius: 10, color: C.text1, padding: '10px 14px', fontSize: 14, width: '100%' }}
                />
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" onClick={() => setEditingCell(null)} style={{
                  flex: 1, padding: '10px 0', borderRadius: 10, background: C.glass2,
                  border: `1px solid ${C.border}`, color: C.text2, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                }}>Cancel</button>
                <button type="submit" style={{
                  flex: 1, padding: '10px 0', borderRadius: 10,
                  background: `linear-gradient(135deg, ${C.accent}, ${C.purple})`,
                  border: 'none', color: '#1a1a1a', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                  boxShadow: `0 2px 8px ${C.accentG}`,
                }}>Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════ BOTTOM SHEET: Edit Schedule ═══════════ */}
      {editingScheduleEmp && (
        <div className="modal-overlay" onClick={() => setEditingScheduleEmp(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 700, color: C.text1 }}>Edit Schedule</div>
                <div style={{ fontSize: 12, color: C.accent, fontWeight: 600, marginTop: 2 }}>
                  {getEmployeeDisplayName(editingScheduleEmp)} · {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d, yyyy')}
                </div>
              </div>
              <button style={{
                width: 32, height: 32, borderRadius: 10, background: C.glass2,
                border: `1px solid ${C.border}`, color: C.text2,
                display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
              }} onClick={() => setEditingScheduleEmp(null)}><XCircle size={18} /></button>
            </div>
            <p style={{ fontSize: 11, color: C.text3, marginBottom: 16, marginTop: 4 }}>
              Leave In Time blank to mark as day off.
            </p>

            <form onSubmit={handleSaveSchedule}>
              <div style={{
                display: 'grid', gridTemplateColumns: '48px 36px 1fr 1fr 34px',
                gap: '0 4px', fontSize: 9, fontWeight: 700,
                color: C.text3, textTransform: 'uppercase', letterSpacing: '0.06em',
                paddingBottom: 8, borderBottom: `1px solid ${C.border}`, marginBottom: 6, textAlign: 'center',
              }}>
                <div style={{ textAlign: 'left' }}>Date</div>
                <div style={{ textAlign: 'left' }}>Day</div>
                <div>In</div>
                <div>Out</div>
                <div>Hrs</div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
                {(() => {
                  let weekTotal = 0;
                  const rows = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day, i) => {
                    const row = scheduleRows[day] || { in: '', out: '' };
                    const hasIn = !!row.in;
                    const dayDate = addDays(weekStart, i);
                    let dayMins = 0;
                    if (row.in && row.out) {
                      const si = parseTime(row.in), so = parseTime(row.out);
                      if (si && so) { dayMins = differenceInMinutes(so, si); if (dayMins < 0) dayMins += 1440; weekTotal += dayMins; }
                    }
                    return (
                      <div key={day} style={{
                        display: 'grid', gridTemplateColumns: '48px 36px 1fr 1fr 34px',
                        gap: '0 4px', alignItems: 'center',
                        padding: '4px 8px', borderRadius: 10,
                        background: hasIn ? C.accentG : C.glass,
                        border: `1px solid ${hasIn ? C.accent : C.border}`,
                      }}>
                        <div style={{ fontSize: 10, fontWeight: 600, color: hasIn ? C.text2 : C.text3, textAlign: 'left' }}>{format(dayDate, 'MMM dd')}</div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: hasIn ? C.text1 : C.text3, textAlign: 'left' }}>{day}</div>
                        <TimeSelect value={row.in} onChange={v => handleScheduleInChange(day, v)} placeholder="— Off —" />
                        <TimeSelect value={row.out} onChange={v => handleScheduleOutChange(day, v)} placeholder="— None —" disabled={!hasIn} />
                        <div style={{ fontSize: 9, fontWeight: 600, color: C.text3, textAlign: 'center' }}>{dayMins > 0 ? (dayMins/60).toFixed(1)+'h' : ''}</div>
                      </div>
                    );
                  });
                  return [...rows, (
                    <div key="total" style={{
                      display: 'grid', gridTemplateColumns: '48px 36px 1fr 1fr 34px',
                      gap: '0 4px', alignItems: 'center', padding: '4px 8px',
                      borderTop: `1px solid ${C.border}`,
                    }}>
                      <div /><div />
                      <div />
                      <div style={{ fontSize: 9, fontWeight: 700, color: C.text3, textAlign: 'right', paddingRight: 4 }}>Week</div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: C.accent, textAlign: 'center' }}>{weekTotal > 0 ? (weekTotal/60).toFixed(1)+'h' : ''}</div>
                    </div>
                  )];
                })()}
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" onClick={() => setEditingScheduleEmp(null)} style={{
                  flex: 1, padding: '10px 0', borderRadius: 10, background: C.glass2,
                  border: `1px solid ${C.border}`, color: C.text2, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                }}>Cancel</button>
                <button type="submit" style={{
                  flex: 1, padding: '10px 0', borderRadius: 10,
                  background: `linear-gradient(135deg, ${C.accent}, ${C.purple})`,
                  border: 'none', color: '#1a1a1a', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                  boxShadow: `0 2px 8px ${C.accentG}`,
                }}>Save Schedule</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Profile Modal */}
      {profileEmp && (
        <EmployeeProfileModalTest employee={profileEmp} onClose={() => setProfileEmp(null)}
          dateRange={{ start: weekStart, end: weekEnd }} staffRecords={staffRecords} />
      )}

      {/* Hidden export table for screenshot */}
      <div ref={exportRef} style={{ position: 'absolute', left: '-9999px', top: 0, background: '#fff', color: '#222', padding: 28, fontFamily: 'Montserrat, Arial, sans-serif', minWidth: 720 }}>
        <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 20, color: '#1a1a2e' }}>Schedule — {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d, yyyy')}</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '10px 14px', border: '1px solid #b0b0b0', background: '#b4c6e7', color: '#1a1a2e', fontSize: 13, fontWeight: 700 }}>Employee</th>
              {daysInWeek.map(day => (
                <th key={day.toString()} style={{ textAlign: 'center', padding: '10px 14px', border: '1px solid #b0b0b0', background: '#b4c6e7', color: '#1a1a2e', fontSize: 13, fontWeight: 700 }}>
                  {format(day, 'EEE')}<br/>{format(day, 'd')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {employees.map(emp => {
              const wsStr = format(weekStart, 'yyyy-MM-dd');
              const wk = getWeekSchedule(emp, wsStr);
              return (
                <tr key={emp.id}>
                  <td style={{ padding: '9px 14px', border: '1px solid #d0d0d0', fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{getEmployeeDisplayName(emp)}</td>
                  {daysInWeek.map(day => {
                    const dn = format(day, 'EEE');
                    const ds = wk?.[dn];
                    const off = !ds || ds.isOff || !ds.in;
                    return (
                      <td key={day.toString()} style={{ padding: '9px 14px', border: '1px solid #d0d0d0', fontSize: 12, textAlign: 'center', color: off ? '#999' : '#333' }}>
                        {off ? 'OFF' : `${ds.in} – ${ds.out}`}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
