import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Papa from 'papaparse';
import html2canvas from 'html2canvas';
import { startOfWeek, endOfWeek, eachDayOfInterval, format, parse, differenceInMinutes, addDays } from 'date-fns';
import { FileSpreadsheet, Trash2, ChevronLeft, ChevronRight, CheckCircle, XCircle, AlertCircle, Edit2, ChevronDown, Clock, Download, UserPlus, GripVertical, Calendar, MoreVertical, Archive, ArchiveRestore } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import EmployeeProfileModal from '../components/EmployeeProfileModal';
import DateRangePicker, { MiniCalendar } from '../components/DateRangePicker';
import ActivityLogPanel from '../components/ActivityLogPanel';
import { LATE_THRESHOLD_MINUTES, getTodayPH, getHolidayMultiplier, getDayTypeLabel } from '../lib/attendanceUtils';
import { getEmployeeDisplayName, getEmployeeMatchKey } from '../lib/utils';

// ─── Upload status toast ──────────────────────────────────────
function Toast({ message, type }) {
  if (!message) return null;
  return (
    <div className="fade-in" style={{
      position: 'fixed', top: 20, right: 20, zIndex: 9999,
      background: type === 'success' ? 'var(--green-light)' : 'var(--red-light)',
      border: `1px solid ${type === 'success' ? 'var(--green)' : 'var(--red)'}`,
      color: type === 'success' ? 'var(--green)' : 'var(--red)',
      padding: '12px 20px', borderRadius: 'var(--radius)', fontSize: 13, fontWeight: 600,
      display: 'flex', alignItems: 'center', gap: 8, boxShadow: 'var(--shadow-lg)',
    }}>
      {type === 'success' ? <CheckCircle size={16} /> : <XCircle size={16} />}
      {message}
    </div>
  );
}

// ─── Custom dark-themed time dropdown ────────────────────────
function TimeSelect({ value, onChange, options, placeholder = '— Off —', disabled = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const handleSelect = (val) => { onChange(val); setOpen(false); };

  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen(o => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 14px', borderRadius: 'var(--radius)',
          background: disabled ? 'rgba(255,255,255,0.03)' : 'var(--surface)',
          border: `1px solid ${open ? 'var(--accent)' : 'var(--border)'}`,
          color: value ? 'var(--text-1)' : 'var(--text-3)',
          fontSize: 13, fontWeight: value ? 600 : 400,
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.45 : 1,
          transition: 'all 0.15s', textAlign: 'left',
        }}
      >
        <span>{value || placeholder}</span>
        <ChevronDown size={14} style={{ flexShrink: 0, color: 'var(--text-3)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 9999,
          background: 'var(--bg-2)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius)', boxShadow: 'var(--shadow-lg)',
          maxHeight: 220, overflowY: 'auto', overscrollBehavior: 'contain',
        }}>
          <div
            onClick={() => handleSelect('')}
            style={{
              padding: '10px 14px', fontSize: 12, color: 'var(--text-3)',
              cursor: 'pointer', borderBottom: '1px solid var(--border)',
              background: !value ? 'var(--surface-2)' : 'transparent',
            }}
          >{placeholder}</div>
          {options.map(opt => (
            <div
              key={opt}
              onClick={() => handleSelect(opt)}
              style={{
                padding: '10px 14px', fontSize: 13, fontWeight: 500,
                color: value === opt ? 'var(--accent)' : 'var(--text-1)',
                background: value === opt ? 'var(--accent-light)' : 'transparent',
                cursor: 'pointer', transition: 'background 0.1s',
              }}
              onMouseEnter={e => { if (value !== opt) e.currentTarget.style.background = 'var(--surface-2)'; }}
              onMouseLeave={e => { if (value !== opt) e.currentTarget.style.background = 'transparent'; }}
            >{opt}</div>
          ))}
        </div>
      )}
    </div>
  );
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
        background: open ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.06)',
        border: '1px solid var(--border)',
        color: 'var(--text-2)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', boxShadow: '0 1px 2px rgba(0,0,0,0.4)',
      }}>
        <MoreVertical size={16} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: 0, zIndex: 60,
          minWidth: 200, background: '#1a1a22',
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          borderRadius: 16, border: '1px solid rgba(255,255,255,0.1)',
          padding: 6, marginTop: 6,
          boxShadow: '0 8px 32px rgba(0,0,0,0.7)',
        }}>
          {items.map((item, i) => (
            <button key={i} onClick={() => { item.onClick(); setOpen(false); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 12, width: '100%',
                padding: '12px 14px', border: 'none', borderRadius: 12,
                background: 'transparent', color: item.danger ? 'var(--red)' : 'var(--text-1)',
                fontSize: 13, fontWeight: 500, cursor: 'pointer', textAlign: 'left',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.09)'}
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

// Module-level constant — never re-instantiated on render
const TIME_SLOTS = (() => {
  const slots = [];
  for (let h = 9; h <= 23; h++) {
    const period = h < 12 ? 'AM' : 'PM';
    const display = h <= 12 ? h : h - 12;
    slots.push(`${display}:00 ${period}`);
  }
  slots.push('12:00 AM'); // midnight (next day)
  return slots;
})();

export default function Attendance() {
  const { staffRecords, importStaff, importLegacyAttendance, clearStaffData, employees, activeEmployees, updateStaffRecord, updateEmployeeSchedule, saveWeekSchedule, getWeekSchedule, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd, upsertEmployee, reorderEmployees, setEmployeeActive, setEmployeeHoliday, removeEmployeeHoliday, holidays, addHoliday, removeHoliday } = useApp();
  const { user } = useAuth();
  const userEmail = user?.email || '';

  // O(1) lookup: "name_yyyy-MM-dd" → record
  const recordMap = React.useMemo(() => {
    const m = new Map();
    for (const r of staffRecords) m.set(`${r.staff}_${r.inDate}`, r);
    return m;
  }, [staffRecords]);

  const holidayDateSet = React.useMemo(() => new Set(Object.keys(holidays)), [holidays]);

  const todayPHStr = React.useMemo(() => getTodayPH(), []);

  const addHours = (timeStr, hours) => {
    if (!timeStr) return '';
    const idx = TIME_SLOTS.indexOf(timeStr);
    if (idx === -1) return '';
    const newIdx = idx + hours;
    return newIdx < TIME_SLOTS.length ? TIME_SLOTS[newIdx] : TIME_SLOTS[TIME_SLOTS.length - 1];
  };
  
  const [toast, setToast] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showHolidayPanel, setShowHolidayPanel] = useState(false);
  const [holidayDate, setHolidayDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [holidayType, setHolidayType] = useState('regular');
  const [holidayTypeOpen, setHolidayTypeOpen] = useState(false);
  const [holidayCalOpen, setHolidayCalOpen] = useState(false);
  const [holidayCalPos, setHolidayCalPos] = useState({ top: 0, left: 0 });
  const [holidayCalKey, setHolidayCalKey] = useState(0);
  const holidayTypeRef = useRef(null);
  const holidayCalRef = useRef(null);
  const holidayPortalRef = useRef(null);
  const holidayDateRef = useRef(null);
  const [showArchivedModal, setShowArchivedModal] = useState(false);
  // Archived staff are kept out of the on-screen roster; viewed via the 3-dots menu popup.
  const archivedEmployees = employees.filter(e => e.active === false);
  const archivedCount = archivedEmployees.length;
  const [exportFilterOpen, setExportFilterOpen] = useState(false);
  const [exportSelectedIds, setExportSelectedIds] = useState(null); // null = all employees
  const fileInputRef = useRef(null);
  const legacyFileRef = useRef(null);
  const exportRef = useRef(null);

  // Date range selection
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(new Date());
  
  // Slide animation state
  const [slideDir, setSlideDir] = useState(null); // 'left' | 'right'
  const [slideKey, setSlideKey] = useState(0);

  const weekStart = sharedDateStart ? new Date(sharedDateStart) : startOfWeek(currentDate, { weekStartsOn: 1 });
  const weekEnd = sharedDateEnd ? new Date(sharedDateEnd) : endOfWeek(currentDate, { weekStartsOn: 1 });
  const daysInWeek = eachDayOfInterval({ start: weekStart, end: weekEnd });

  // Modal state
  const [editingCell, setEditingCell] = useState(null);
  const [profileEmp, setProfileEmp] = useState(null);
  const [editingScheduleEmp, setEditingScheduleEmp] = useState(null);
  const [editingScheduleWeek, setEditingScheduleWeek] = useState(''); // weekStart string for week-specific save
  const [scheduleRows, setScheduleRows] = useState({});

  // View mode toggle
  const [viewMode, setViewMode] = useState('day'); // 'day' | 'employee'
  const [selectedEmp, setSelectedEmp] = useState(null);

  // ─── Drag and drop employee reorder ───────────────────────────
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);
  const showToast = (msg, type) => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const handleFileUpload = (file) => {
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const { added, updated } = importStaff(results.data);
        let msg = `Imported ${added} new staff records`;
        if (updated > 0) msg += `, updated ${updated} existing`;
        showToast(msg + ' successfully!', 'success');
      },
      error: (error) => {
        showToast(`Error parsing CSV: ${error.message}`, 'error');
      }
    });
  };

  const handleLegacyUpload = (file) => {
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const r = importLegacyAttendance(results.data);
        let msg = `Imported ${r.addedRecords} attendance records`;
        if (r.updatedRecords > 0) msg += `, updated ${r.updatedRecords} existing`;
        msg += `, ${r.addedScheds} schedule weeks`;
        if (r.matchedNames.length) msg += ` (${r.matchedNames.join(', ')})`;
        if (r.unmatchedNames.length) msg += `. Skipped unknown: ${r.unmatchedNames.join(', ')}`;
        showToast(msg, 'success');
      },
      error: (error) => {
        showToast(`Error parsing CSV: ${error.message}`, 'error');
      }
    });
  };

  const doExportSchedule = async () => {
    if (!exportRef.current) return;
    // Force re-render with selected employees before capture
    await new Promise(r => setTimeout(r, 50));
    const canvas = await html2canvas(exportRef.current, {
      backgroundColor: '#ffffff',
      scale: 2,
    });
    const link = document.createElement('a');
    const startStr = format(weekStart, 'MMM-d');
    const endStr = format(weekEnd, 'MMM-d-yyyy');
    const filterSuffix = exportSelectedIds && exportSelectedIds.length === 1
      ? employees.find(e => e.id === exportSelectedIds[0])?.firstName || ''
      : '';
    link.download = filterSuffix
      ? `Schedule-${filterSuffix}-${startStr}-${endStr}.png`
      : `Schedule-${startStr}-${endStr}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setExportFilterOpen(false);
    setExportSelectedIds(null);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const parseTime = (timeStr) => {
    if (!timeStr) return null;
    try {
      return parse(timeStr, 'h:mm a', new Date());
    } catch {
      return null;
    }
  };

  const getStatusColor = (record, scheduleStartStr) => {
    return 'transparent';
  };

  const getStatusTextColor = (record, daySched) => {
    if (!record) return 'var(--text-3)';
    if (record.missingClockOut) return 'var(--red)';
    
    if (record.inTime && daySched && !daySched.isOff) {
      const actualIn = parseTime(record.inTime);
      const schedIn = parseTime(daySched.in);
      if (actualIn && schedIn && differenceInMinutes(actualIn, schedIn) > LATE_THRESHOLD_MINUTES) {
        return 'var(--accent)'; // Late
      }
    }
    return 'var(--green)'; // On time
  };

  const to24Hour = (timeStr) => {
    if (!timeStr) return '';
    try {
      const d = parse(timeStr, 'h:mm a', new Date());
      return isNaN(d) ? '' : format(d, 'HH:mm');
    } catch { return ''; }
  };
  
  const to12Hour = (timeStr) => {
    if (!timeStr) return '';
    try {
      const d = parse(timeStr, 'HH:mm', new Date());
      return isNaN(d) ? '' : format(d, 'h:mm a');
    } catch { return ''; }
  };

  const handleSaveEdit = (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const inTime24 = formData.get('inTime') || '';
    const outTime24 = formData.get('outTime') || '';

    const inTimeStr = to12Hour(inTime24);
    const outTimeStr = to12Hour(outTime24);
    const missingClockOut = !!inTimeStr && !outTimeStr;

    let paidMinutes = 0;
    if (inTimeStr && outTimeStr) {
      const inD = parseTime(inTimeStr);
      const outD = parseTime(outTimeStr);
      if (inD && outD) {
        let diff = differenceInMinutes(outD, inD);
        if (diff < 0) diff += 24 * 60;
        paidMinutes = diff;
      }
    }

    const updates = {
      inTime: inTimeStr,
      outTime: outTimeStr,
      missingClockOut,
      paidMinutes
    };

    const dateStr = format(editingCell.date, 'yyyy-MM-dd');
    updateStaffRecord(getEmployeeMatchKey(editingCell.employee), dateStr, updates);
    setEditingCell(null);
  };

  const openScheduleModal = (emp, forDay) => {
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const refDay = forDay || weekStart;
    const weekStartDate = startOfWeek(refDay, { weekStartsOn: 1 });
    const weekStartStr = format(weekStartDate, 'yyyy-MM-dd');
    const weekSched = getWeekSchedule(emp, weekStartStr);
    const initial = {};
    DAYS.forEach(day => {
      const s = weekSched?.[day];
      initial[day] = { in: s?.in || '', out: s?.out || '' };
    });
    setScheduleRows(initial);
    setEditingScheduleEmp(emp);
    setEditingScheduleWeek(weekStartStr);
  };

  const handleScheduleInChange = (day, val) => {
    const outVal = val ? addHours(val, 9) : '';
    setScheduleRows(prev => ({ ...prev, [day]: { in: val, out: outVal } }));
  };

  const handleScheduleOutChange = (day, val) => {
    setScheduleRows(prev => ({ ...prev, [day]: { ...prev[day], out: val } }));
  };

  const handleSaveSchedule = (e) => {
    e.preventDefault();
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const newSchedule = {};
    DAYS.forEach(day => {
      newSchedule[day] = {
        in: scheduleRows[day]?.in || '',
        out: scheduleRows[day]?.out || '',
        isOff: !scheduleRows[day]?.in,
      };
    });
    // Save as week-specific — does NOT affect other weeks
    saveWeekSchedule(editingScheduleEmp.id, editingScheduleWeek, newSchedule);

    // Push notification to the employee
    if (editingScheduleEmp.email) {
      console.log('[Push] Calling sendPushNotification for:', editingScheduleEmp.email);
      const sendPush = httpsCallable(functions, "sendPushNotification");
      const weekStart = new Date(editingScheduleWeek);
      const weekEnd = addDays(weekStart, 6);
      const weekLabel = `${format(weekStart, 'MMM d')} – ${format(weekEnd, 'MMM d')}`;
      sendPush({
        targetEmails: [editingScheduleEmp.email],
        title: "Schedule Updated",
        body: `Your schedule for ${weekLabel} has been updated`,
        tag: "schedule-update",
      }).then(r => console.log('[Push] CF response:', r.data))
        .catch(e => console.warn('[Push] CF error:', e));
    }

    setEditingScheduleEmp(null);
  };

  const moreItems = [
    { label: 'Upload CSV', icon: <FileSpreadsheet size={14} />, onClick: () => fileInputRef.current?.click() },
    { label: 'Import Legacy', icon: <FileSpreadsheet size={14} />, onClick: () => legacyFileRef.current?.click() },
    { label: 'Add Employee', icon: <UserPlus size={14} />, onClick: () => {
      const newId = Date.now().toString();
      const schedule = { Mon:{isOff:true,in:'',out:''}, Tue:{isOff:true,in:'',out:''}, Wed:{isOff:true,in:'',out:''}, Thu:{isOff:true,in:'',out:''}, Fri:{isOff:true,in:'',out:''}, Sat:{isOff:true,in:'',out:''}, Sun:{isOff:true,in:'',out:''} };
      const stub = {
        id: newId, firstName: 'New', lastName: 'Employee', role: '', rate: 0,
        schedule, rateHistory: [{ rate: 0, effectiveDate: '2026-01-01', note: 'Starting rate', createdAt: new Date().toISOString() }],
        email: '', scEnabled: true, scStartDate: '', holidayDays: {},
      };
      upsertEmployee(stub);
      setProfileEmp(stub);
    }},
    { label: 'Export Schedule', icon: <Download size={14} />, onClick: () => { setExportSelectedIds(null); setExportFilterOpen(true); } },
    { label: 'Holidays', icon: <Calendar size={14} />, onClick: () => setShowHolidayPanel(p => !p) },
    ...(archivedCount > 0 ? [{ label: `Archived Employees (${archivedCount})`, icon: <Archive size={14} />, onClick: () => setShowArchivedModal(true) }] : []),
    { label: 'Activity Log', icon: <Clock size={14} />, onClick: () => setActivityOpen(true) },
    { label: 'Test Notification', icon: <CheckCircle size={14} />, onClick: async () => {
      const sendPush = httpsCallable(functions, "sendPushNotification");
      try {
        const res = await sendPush({ targetEmails: [userEmail], title: "Test Notification", body: "This is a test push from D'Luca.", tag: "test" });
        console.log('[Push] Test response:', res.data);
      } catch(e) { console.warn('[Push] Test failed:', e); }
    }},
  ];

  // ESC closes the schedule modal
  useEffect(() => {
    if (!editingScheduleEmp) return;
    const handler = (e) => { if (e.key === 'Escape') setEditingScheduleEmp(null); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [editingScheduleEmp]);

  // ESC closes the attendance edit modal
  useEffect(() => {
    if (!editingCell) return;
    const handler = (e) => { if (e.key === 'Escape') setEditingCell(null); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [editingCell]);

  // Close holiday type dropdown on click outside
  useEffect(() => {
    if (!holidayTypeOpen) return;
    function handler(e) {
      if (holidayTypeRef.current && !holidayTypeRef.current.contains(e.target)) setHolidayTypeOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [holidayTypeOpen]);

  // Close holiday calendar on click outside — checks both the button AND the portal
  useEffect(() => {
    if (!holidayCalOpen) return;
    function handler(e) {
      const inBtn = holidayCalRef.current && holidayCalRef.current.contains(e.target);
      const inPortal = holidayPortalRef.current && holidayPortalRef.current.contains(e.target);
      if (!inBtn && !inPortal) setHolidayCalOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [holidayCalOpen]);

  return (
    <div className="fade-in">
      {toast && <Toast message={toast.msg} type={toast.type} />}

      {/* ── Page Header ── */}
      <div className="page-header" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div className="page-title">Attendance</div>
          <div className="desktop-only page-subtitle">Staff schedules &amp; clock-in tracking</div>
        </div>
        {/* Date navigation + Actions dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="btn-icon" onClick={() => {
            setSlideDir('left');
            setSlideKey(k => k + 1);
            setSharedDateStart(''); setSharedDateEnd('');
            setCurrentDate(d => { const n = new Date(d); n.setDate(n.getDate()-7); return n; });
          }}><ChevronLeft size={18}/></button>

          <DateRangePicker
            value="custom"
            customOnly={true}
            customStart={sharedDateStart || format(weekStart, 'yyyy-MM-dd')}
            customEnd={sharedDateEnd || format(weekEnd, 'yyyy-MM-dd')}
            contextDate={selectedDay}
            onChange={(key, start, end) => {
              setSlideDir(null);
              setSlideKey(k => k + 1);
              if (start) setSharedDateStart(start);
              if (end) setSharedDateEnd(end);
            }}
          />

          <button className="btn-icon" onClick={() => {
            setSlideDir('right');
            setSlideKey(k => k + 1);
            setSharedDateStart(''); setSharedDateEnd('');
            setCurrentDate(d => { const n = new Date(d); n.setDate(n.getDate()+7); return n; });
          }}><ChevronRight size={18}/></button>

          <MoreMenu items={moreItems} />

          {!confirmClear ? (
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(true)} style={{ color: 'var(--red)' }}>
              <Trash2 size={14} />
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(false)}>No</button>
              <button className="btn btn-sm" onClick={() => { clearStaffData(); setConfirmClear(false); showToast('All attendance data cleared. Re-import now.', 'success'); }} style={{ background: 'var(--red)', color: '#fff', border: 'none' }}>Clear All?</button>
            </div>
          )}
        </div>
      </div>

      <ActivityLogPanel page="attendance" open={activityOpen} onClose={() => setActivityOpen(false)} />

      {/* ─── Holiday Pay Modal ─── */}
      {showHolidayPanel && (
        <div className="modal-overlay" onClick={() => setShowHolidayPanel(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 480, width: '100%' }}>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Holiday Pay</h3>
              <button className="btn-icon" onClick={() => setShowHolidayPanel(false)}><XCircle size={20} /></button>
            </div>

            {/* Add holiday form */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div ref={holidayCalRef} style={{ position: 'relative' }}>
                  <label className="input-label">Date</label>
                  <button
                    type="button"
                    className="date-range-btn"
                    onClick={(e) => {
                      if (!holidayCalOpen && holidayCalRef.current) {
                        const r = holidayCalRef.current.getBoundingClientRect();
                        setHolidayCalPos({ top: r.bottom + 6, left: Math.max(8, r.left) });
                      }
                      setHolidayCalOpen(o => !o);
                    }}
                    style={{ width: '100%', justifyContent: 'space-between', padding: '8px 12px', fontSize: 13, borderRadius: 'var(--radius-sm)' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Calendar size={14} color="var(--accent)" />
                      <span>{format(new Date(holidayDate + 'T00:00:00'), 'MMM d, yyyy')}</span>
                    </div>
                    <ChevronDown size={14} color="var(--text-2)" />
                  </button>
                  {holidayCalOpen && createPortal(
                    <div ref={holidayPortalRef} className="fade-in" style={{
                      position: 'fixed', top: holidayCalPos.top, left: holidayCalPos.left, zIndex: 5000,
                      background: '#1a1a22', border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 16, padding: 16, boxShadow: '0 16px 48px rgba(0,0,0,0.5)',
                    }}>
                      <MiniCalendar
                        key={holidayCalKey}
                        rangeStart={new Date(holidayDate + 'T00:00:00')}
                        rangeEnd={new Date(holidayDate + 'T00:00:00')}
                        defaultMonth={new Date(holidayDate + 'T00:00:00')}
                        onDateClick={(day) => { setHolidayDate(format(day, 'yyyy-MM-dd')); setHolidayCalOpen(false); }}
                      />
                    </div>,
                    document.body
                  )}
                </div>
                <div ref={holidayTypeRef} style={{ position: 'relative' }}>
                  <label className="input-label">Type</label>
                  <button
                    type="button"
                    className="date-range-btn"
                    onClick={() => setHolidayTypeOpen(o => !o)}
                    style={{ width: '100%', justifyContent: 'space-between', padding: '8px 12px', fontSize: 13, borderRadius: 'var(--radius-sm)' }}
                  >
                    <span>{holidayType === 'regular' ? 'Regular Holiday (2.0x)' : 'Special Holiday (1.3x)'}</span>
                    <ChevronDown size={14} color="var(--text-2)" />
                  </button>
                  {holidayTypeOpen && (
                    <div className="date-range-dropdown fade-in" style={{
                      position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 3000,
                      minWidth: 0, flexDirection: 'column',
                    }}>
                      <div style={{ padding: 6, display: 'flex', flexDirection: 'column' }}>
                        <button type="button"
                          className={`date-range-option ${holidayType === 'regular' ? 'active' : ''}`}
                          onClick={() => { setHolidayType('regular'); setHolidayTypeOpen(false); }}
                        >Regular Holiday (2.0x)</button>
                        <button type="button"
                          className={`date-range-option ${holidayType === 'special' ? 'active' : ''}`}
                          onClick={() => { setHolidayType('special'); setHolidayTypeOpen(false); }}
                        >Special Holiday (1.3x)</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <button
                className="btn btn-sm"
                onClick={() => {
                  addHoliday(holidayDate, holidayType);
                  showToast(`Marked ${holidayDate} as ${holidayType === 'regular' ? 'Regular Holiday (2.0x)' : 'Special Holiday (1.3x)'}`, 'success');
                }}
                style={{ background: 'var(--accent)', color: '#fff', border: 'none', width: '100%', padding: '8px 16px', borderRadius: 'var(--radius-sm)' }}
              >
                Add Holiday
              </button>
            </div>

            <div style={{ height: 1, background: 'var(--border)', marginBottom: 16 }} />

            {/* Existing holidays list */}
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', marginBottom: 10 }}>Marked Holidays</div>
            {(() => {
              const sorted = Object.entries(holidays).sort((a, b) => b[0].localeCompare(a[0]));
              if (sorted.length === 0) return <div style={{ color: 'var(--text-3)', fontSize: 12, padding: '8px 0' }}>No holidays marked yet.</div>;
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {sorted.map(([ds, type]) => {
                    const typeLabel = type === 'regular' ? 'RH 2.0x' : 'SH 1.3x';
                    const badgeColor = type === 'regular' ? 'var(--red)' : 'var(--orange)';
                    const empCount = employees.length;
                    return (
                      <div key={ds} style={{
                        display: 'flex', alignItems: 'center', gap: 8,
                        background: 'var(--surface-2)', borderRadius: 'var(--radius)',
                        padding: '10px 12px',
                      }}>
                        <span style={{ color: badgeColor, fontWeight: 700, fontSize: 13 }}>{typeLabel}</span>
                        <span style={{ color: 'var(--text-1)', fontSize: 13 }}>{ds}</span>
                        <span style={{ color: 'var(--text-3)', fontSize: 11, marginLeft: 'auto' }}>({empCount} emp)</span>
                        <button
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '2px 6px', color: 'var(--text-3)', fontSize: 11 }}
                          onClick={() => {
                            removeHoliday(ds);
                            showToast(`Removed holiday on ${ds}`, 'success');
                          }}
                        >Remove</button>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            <div style={{ marginTop: 16, fontSize: 10, color: 'var(--text-3)', lineHeight: 1.5 }}>
              Regular Holiday = 2.0x (2.6x on rest day) · Special Holiday = 1.3x (1.5x on rest day) · Rest Day = 1.3x
            </div>
          </div>
        </div>
      )}

      <div className="page-body">
        <div
          key={slideKey}
          className={slideDir === 'right' ? 'attend-slide-right' : slideDir === 'left' ? 'attend-slide-left' : ''}
          style={{ display: 'flex', flexDirection: 'column', gap: 0 }}
        >

        {/* ═══════════ MOBILE ONLY SECTION ═══════════ */}
        <div className="attendance-mobile" style={{ width: '100%', boxSizing: 'border-box', overflowX: 'hidden' }}>

          {/* Mobile actions row */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
            <MoreMenu items={moreItems} />
          </div>

          {/* View Toggle */}
          <div style={{ display: 'flex', width: '100%', background: 'var(--surface)', borderRadius: 10, padding: 3, marginBottom: 10, boxSizing: 'border-box' }}>
            {[['day', 'Day View'], ['employee', 'Employee View']].map(([mode, label]) => (
              <button key={mode} onClick={() => setViewMode(mode)} style={{
                flex: '1 1 0', minWidth: 0, padding: '6px 0', borderRadius: 8, border: 'none',
                background: viewMode === mode ? 'var(--accent)' : 'transparent',
                color: viewMode === mode ? '#fff' : 'var(--text-3)',
                fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}>{label}</button>
            ))}
          </div>

          {/* ── DAY VIEW ── */}
          {viewMode === 'day' && (
            <>
              {/* Day tab selector */}
              <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 8, width: '100%', boxSizing: 'border-box' }}>
                {daysInWeek.map(day => {
                  const isActive = format(day, 'yyyy-MM-dd') === format(selectedDay, 'yyyy-MM-dd');
                  return (
                    <button key={day.toString()} onClick={() => setSelectedDay(day)} style={{
                      flexShrink: 0, width: 40, padding: '4px 0', borderRadius: 8,
                      border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                      background: isActive ? 'var(--accent)' : 'var(--surface)',
                      color: isActive ? '#fff' : 'var(--text-2)',
                      fontSize: 10, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
                    }}>
                      <span style={{ fontSize: 8, opacity: 0.8 }}>{format(day, 'EEE').toUpperCase()}</span>
                      <span style={{ fontSize: 14 }}>{format(day, 'd')}</span>
                    </button>
                  );
                })}
              </div>

              {/* Employee cards for selected day */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', boxSizing: 'border-box' }}>
                {activeEmployees.map(emp => {
                  const dateStr = format(selectedDay, 'yyyy-MM-dd');
                  const dayName = format(selectedDay, 'EEE');
                  const selDayWeekStart = startOfWeek(selectedDay, { weekStartsOn: 1 });
                  const weekSched = getWeekSchedule(emp, format(selDayWeekStart, 'yyyy-MM-dd'));
                  const daySched = weekSched?.[dayName] || null;
                  const empKey = getEmployeeMatchKey(emp);
                  const record = recordMap.get(`${empKey}_${dateStr}`);
                  const isOff = daySched?.isOff || (!daySched?.in);
                  const isFuture = dateStr > todayPHStr;
                  const color = getStatusTextColor(record, daySched);
                  return (
                    <div key={emp.id} className="card" style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', gap: 8, width: '100%', boxSizing: 'border-box', overflow: 'hidden', opacity: isOff ? 0.55 : 1, background: isOff ? 'rgba(255,255,255,0.02)' : undefined }}>
                      <div style={{ width: 32, height: 32, borderRadius: '50%', flexShrink: 0, background: 'var(--accent-light)', border: '1.5px solid var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: 'var(--accent)' }}>{getEmployeeDisplayName(emp)[0]}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{getEmployeeMatchKey(emp)}</div>
                        <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 1 }}>{emp.role}</div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        {isOff ? (
                          <span style={{ padding: '3px 10px', background: 'rgba(255,255,255,0.05)', borderRadius: 20, fontSize: 11, fontWeight: 700, color: 'var(--text-3)' }}>OFF</span>
                        ) : isFuture ? (
                          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-3)' }}>—</span>
                        ) : (
                          <>
                            <div style={{ fontSize: 12, fontWeight: 700, color: (record && record.inTime) ? color : 'var(--text-3)', lineHeight: 1.5 }}>
                              {(record && record.inTime) ? (record.missingClockOut ? `${record.inTime} – ???` : `${record.inTime} – ${record.outTime}`) : 'No Data'}
                            </div>
                            {daySched?.in && <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 2 }}>Sched: {daySched.in} – {daySched.out}</div>}
                          </>
                        )}
                      </div>
                      <button className="btn-icon" style={{ flexShrink: 0 }} onClick={() => openScheduleModal(emp, selectedDay)}><Edit2 size={15} /></button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* ── EMPLOYEE VIEW ── */}
          {viewMode === 'employee' && (
            <>
              {/* Employee pill selector */}
              <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 10, width: '100%', boxSizing: 'border-box' }}>
                {activeEmployees.map(emp => {
                  const isActive = selectedEmp?.id === emp.id;
                  return (
                    <button key={emp.id} onClick={() => setSelectedEmp(emp)} style={{
                      flexShrink: 0, padding: '6px 12px', borderRadius: 16,
                      border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                      background: isActive ? 'var(--accent)' : 'var(--surface)',
                      color: isActive ? '#fff' : 'var(--text-2)',
                      fontSize: 11, fontWeight: 700, cursor: 'pointer', transition: 'all 0.15s',
                      display: 'flex', alignItems: 'center', gap: 6,
                    }}>
                      <span style={{ width: 18, height: 18, borderRadius: '50%', flexShrink: 0, background: isActive ? 'rgba(255,255,255,0.2)' : 'var(--accent-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 800, color: isActive ? '#fff' : 'var(--accent)' }}>{getEmployeeDisplayName(emp)[0]}</span>
                      {getEmployeeMatchKey(emp)}
                    </button>
                  );
                })}
              </div>

              {/* Week breakdown for selected employee */}
              {(() => {
                if (!selectedEmp) return (
                  <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
                    Select an employee above to see their week
                  </div>
                );
                let mPaid = 0;
                let mSched = 0;
                daysInWeek.forEach(day => {
                  const dateStr = format(day, 'yyyy-MM-dd');
                  const dayName = format(day, 'EEE');
                  const daySched = selectedEmp.schedule?.[dayName] || null;
                  const empKey = getEmployeeMatchKey(selectedEmp);
                  const record = recordMap.get(`${empKey}_${dateStr}`);
                  if (record) mPaid += (record.paidMinutes || 0);

                  let sInStr = '10:00 AM';
                  let sOutStr = '07:00 PM';
                  let isOff = false;
                  if (daySched) {
                    if (daySched.in) sInStr = daySched.in;
                    if (daySched.out) sOutStr = daySched.out;
                    isOff = daySched.isOff;
                  }
                  if (!isOff) {
                    const sIn = parseTime(sInStr);
                    const sOut = parseTime(sOutStr);
                    if (sIn && sOut) {
                      let diff = differenceInMinutes(sOut, sIn);
                      if (diff < 0) diff += 24 * 60;
                      mSched += diff;
                    }
                  }
                });

                return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', boxSizing: 'border-box' }}>
                  {/* Employee header card */}
                  <div 
                    className="card" 
                    style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10, marginBottom: 2, cursor: 'pointer' }}
                    onClick={() => setProfileEmp(selectedEmp)}
                  >
                    <div style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0, background: 'var(--surface-3)', border: '2px solid var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 800, color: 'var(--accent)' }}>{(getEmployeeMatchKey(selectedEmp))[0]}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-1)' }}>{getEmployeeMatchKey(selectedEmp)}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{selectedEmp.role} · Tap for full profile</div>
                    </div>
                    <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', gap: 3, paddingRight: 4 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', lineHeight: 1 }}>{(mPaid / 60).toFixed(1)}h</div>
                      <div style={{ height: 1, background: 'rgba(255,255,255,0.05)', width: '100%' }} />
                      <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-3)', lineHeight: 1 }}>{(mSched / 60).toFixed(1)}h sched</div>
                    </div>
                  </div>

                  {daysInWeek.map(day => {
                    const dateStr = format(day, 'yyyy-MM-dd');
                    const dayName = format(day, 'EEE');
                    const empDayWeekStart = startOfWeek(day, { weekStartsOn: 1 });
                    const weekSched = getWeekSchedule(selectedEmp, format(empDayWeekStart, 'yyyy-MM-dd'));
                    const daySched = weekSched?.[dayName] || null;
                    const empKey2 = getEmployeeMatchKey(selectedEmp);
                    const record = recordMap.get(`${empKey2}_${dateStr}`);
                    const isOff = daySched?.isOff || !daySched?.in;
                    const isFuture = dateStr > todayPHStr;
                    const color = getStatusTextColor(record, daySched);
                    const borderColor = isOff || isFuture ? 'var(--border)' : record ? color : 'rgba(255,255,255,0.08)';
                    return (
                      <div key={day.toString()} className="card" style={{
                        padding: '8px 10px', display: 'flex', alignItems: 'stretch', gap: 10,
                        borderLeft: `3px solid ${borderColor}`, width: '100%', boxSizing: 'border-box', overflow: 'hidden',
                        opacity: isOff ? 0.55 : 1, background: isOff ? 'rgba(255,255,255,0.02)' : undefined,
                      }}>
                        {/* Day number */}
                        <div style={{ textAlign: 'center', minWidth: 28, flexShrink: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                          <div style={{ fontSize: 8, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{format(day, 'EEE')}</div>
                          <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-1)', lineHeight: 1 }}>{format(day, 'd')}</div>
                        </div>

                        {/* Vertical divider */}
                        <div style={{ width: 1, background: 'var(--border)', flexShrink: 0 }} />

                        {/* Stacked content */}
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {/* Attendance row */}
                          <div>
                            <div style={{ fontSize: 8, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 1 }}>Attendance</div>
                            {record?.missingClockOut
                              ? <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--red)' }}>⚠ Missing clock-out ({record.inTime})</div>
                              : record
                                ? <div style={{ fontSize: 12, fontWeight: 700, color }}>{record.inTime} – {record.outTime}</div>
                                : isFuture
                                  ? <span style={{ fontSize: 11, color: 'var(--text-3)' }}>—</span>
                                  : <span style={{ fontSize: 11, color: 'var(--text-3)' }}>No Data</span>
                            }
                          </div>

                          {/* Schedule row */}
                          <div>
                            <div style={{ fontSize: 8, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 1 }}>Schedule</div>
                            {isOff
                              ? <span style={{ display: 'inline-block', padding: '1px 6px', background: 'rgba(255,255,255,0.05)', borderRadius: 8, fontSize: 9, fontWeight: 700, color: 'var(--text-3)' }}>OFF</span>
                              : <div style={{ fontSize: 11, color: 'var(--text-2)' }}>{daySched?.in} – {daySched?.out}</div>
                            }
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
        {/* end attendance-mobile */}

        {/* ─────────────── DESKTOP TABLE ─────────────── */}
        <div className="card full attendance-desktop" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 160, position: 'sticky', left: 0, background: '#111116', zIndex: 3 }}>
                    Employee
                  </th>
                  {daysInWeek.map(day => {
                    const ds = format(day, 'yyyy-MM-dd');
                    const hasHoliday = holidayDateSet.has(ds);
                    const hasRegular = holidays[ds] === 'regular';
                    return (
                    <th key={day.toString()} style={{
                      textAlign: 'center', minWidth: 90,
                      background: hasHoliday ? 'rgba(255,255,255,0.04)' : undefined,
                    }}>
                      <div style={{ fontSize: 10, color: 'var(--text-2)' }}>{format(day, 'EEE')}</div>
                      <div style={{ fontSize: 14, color: 'var(--text-1)', marginTop: 2 }}>{format(day, 'd')}</div>
                      {hasHoliday && (
                        <span style={{
                          display: 'inline-block', marginTop: 3,
                          fontSize: 7.5, fontWeight: 800, letterSpacing: '0.06em',
                          color: hasRegular ? '#fc8181' : '#f6ad55',
                          background: hasRegular ? 'rgba(252,129,129,0.12)' : 'rgba(246,173,85,0.12)',
                          border: `1px solid ${hasRegular ? 'rgba(252,129,129,0.3)' : 'rgba(246,173,85,0.3)'}`,
                          padding: '1px 7px', borderRadius: 6,
                        }}>
                          {hasRegular ? 'REGULAR HOLIDAY' : 'SPECIAL HOLIDAY'}
                        </span>
                      )}
                    </th>
                  );})}
                  <th style={{ textAlign: 'center', width: 64 }}>Hrs</th>
                </tr>
              </thead>
              <tbody>
                {activeEmployees.map((emp, idx) => {
                  let weeklyPaidMins = 0;
                  let weeklySchedMins = 0;
                  const isDragging = dragIndex === idx;
                  const isDragOver = dragOverIndex === idx && dragIndex !== idx;
                  return (
                    <tr key={emp.id}
                      draggable
                      onDragStart={e => {
                        setDragIndex(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', idx.toString());
                        e.currentTarget.style.opacity = '0.4';
                      }}
                      onDragOver={e => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDragOverIndex(idx);
                      }}
                      onDragLeave={() => setDragOverIndex(null)}
                      onDrop={e => {
                        e.preventDefault();
                        if (dragIndex !== null && dragIndex !== idx) {
                          // idx values index into activeEmployees; translate to the
                          // real employees array so reordering survives the archived filter.
                          const from = employees.findIndex(x => x.id === activeEmployees[dragIndex].id);
                          const to = employees.findIndex(x => x.id === activeEmployees[idx].id);
                          if (from !== -1 && to !== -1) reorderEmployees(from, to);
                        }
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={e => {
                        e.currentTarget.style.opacity = '1';
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      style={{
                        opacity: isDragging ? 0.4 : 1,
                        borderTop: isDragOver ? '2px solid var(--accent)' : '1px solid transparent',
                        transition: 'opacity 0.15s',
                      }}
                    >
                      <td style={{ position: 'sticky', left: 0, background: '#111116', zIndex: 2, borderRight: '1px solid var(--border)', padding: '12px 14px', width: 160, minWidth: 160 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span
                            style={{ cursor: 'grab', color: 'var(--text-3)', display: 'flex', alignItems: 'center', flexShrink: 0 }}
                            onMouseDown={e => e.stopPropagation()}
                          >
                            <GripVertical size={14} />
                          </span>
                          <div
                            style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                            onClick={() => setProfileEmp(emp)}
                          >
                            <div style={{ width: 32, height: 32, borderRadius: '50%', flexShrink: 0, background: 'var(--surface-3)', border: '1px solid var(--glass-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 800, color: 'var(--accent)' }}>
                              {getEmployeeDisplayName(emp)[0]}
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{getEmployeeMatchKey(emp)}</div>
                              <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 1, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{emp.role || 'Staff'}</div>
                            </div>
                          </div>
                        </div>
                      </td>
                      {daysInWeek.map(day => {
                        const dateStr = format(day, 'yyyy-MM-dd');
                        const dayName = format(day, 'EEE');
                        const cellWeekStart = startOfWeek(day, { weekStartsOn: 1 });
                        const weekSched = getWeekSchedule(emp, format(cellWeekStart, 'yyyy-MM-dd'));
                        const daySched = weekSched ? weekSched[dayName] : null;
                        const empKey3 = getEmployeeMatchKey(emp);
                        const record = recordMap.get(`${empKey3}_${dateStr}`);
                        let sInStr = '10:00 AM';
                        let sOutStr = '07:00 PM';
                        let isOff = false;
                        if (daySched) {
                          if (daySched.in) sInStr = daySched.in;
                          if (daySched.out) sOutStr = daySched.out;
                          isOff = daySched.isOff;
                        }

                        // ── Status helpers ──
                        const isFuture = dateStr > todayPHStr;
                        const isToday = dateStr === todayPHStr;
                        const shiftStarted = !isToday || (() => {
                          const si = parseTime(sInStr);
                          if (!si) return false;
                          const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
                          return now >= si;
                        })();
                        const isAbsent = !isFuture && (!record || !record.inTime) && !isOff && !!(daySched?.in) && shiftStarted;
                        let lateMins = 0;
                        const isLate = !!record && !record.missingClockOut && !isOff && (() => {
                          const ai = parseTime(record.inTime);
                          const si = parseTime(sInStr);
                          if (ai && si) {
                            const d = differenceInMinutes(ai, si);
                            if (d > LATE_THRESHOLD_MINUTES) { lateMins = d; return true; }
                          }
                          return false;
                        })();

                        // Paid hours — computed dynamically from actual in/out
                        // If employee stayed the full shift: paid = schedule − late minutes
                        // Otherwise: paid = actual time worked
                        if (record && !record.missingClockOut) {
                          const ai = parseTime(record.inTime);
                          const ao = parseTime(record.outTime);
                          if (ai && ao) {
                            let actual = differenceInMinutes(ao, ai);
                            if (actual < 0) actual += 1440;
                            let paid = actual;
                            if (!isOff) {
                              const si = parseTime(sInStr);
                              const so = parseTime(sOutStr);
                              if (si && so) {
                                let schedDur = differenceInMinutes(so, si);
                                if (schedDur < 0) schedDur += 1440;
                                let fromSi = differenceInMinutes(ao, si);
                                if (fromSi < 0) fromSi += 1440;
                                if (fromSi >= schedDur) paid = Math.max(0, schedDur - lateMins);
                              }
                            }
                            weeklyPaidMins += paid;
                          }
                        }

                        if (!isOff) {
                          const sIn = parseTime(sInStr);
                          const sOut = parseTime(sOutStr);
                          if (sIn && sOut) {
                            let diff = differenceInMinutes(sOut, sIn);
                            if (diff < 0) diff += 24 * 60;
                            weeklySchedMins += diff;
                          }
                        }

                        return (
                          <td key={day.toString()} style={{ padding: '4px 3px', borderRight: '1px solid rgba(255,255,255,0.03)', verticalAlign: 'top', background: holidayDateSet.has(dateStr) ? 'rgba(255,255,255,0.035)' : undefined }}>
                            <div 
                              style={{
                                minHeight: 64,
                                transition: 'all 0.15s',
                                borderRadius: 'var(--radius-sm)',
                                overflow: 'hidden',
                                background: isAbsent
                                  ? 'rgba(248,113,113,0.07)'
                                  : isLate
                                  ? 'rgba(251,191,36,0.06)'
                                  : isOff
                                  ? 'rgba(255,255,255,0.02)'
                                  : 'transparent',
                                border: isAbsent
                                  ? '1px solid rgba(248,113,113,0.18)'
                                  : isLate
                                  ? '1px solid rgba(251,191,36,0.18)'
                                  : isOff
                                  ? '1px solid rgba(255,255,255,0.04)'
                                  : '1px solid transparent',
                                opacity: isOff ? 0.55 : 1,
                              }}
                              className="attendance-cell"
                            >
                              {/* ── Top row: Actual Attendance ── */}
                              <div 
                                onClick={() => setEditingCell({ employee: emp, date: day, record })}
                                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.04)'}
                                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                style={{
                                  padding: '4px 6px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  gap: 1,
                                  minHeight: 32,
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  transition: 'background 0.15s',
                                }}
                              >
                                {(!record || !record.inTime) ? (
                                  daySched && daySched.isOff ? (
                                    <span style={{ fontSize: 9, color: 'var(--text-3)', letterSpacing: '0.04em' }}>—</span>
                                  ) : isFuture ? (
                                    <span style={{ fontSize: 9, color: 'var(--text-3)', letterSpacing: '0.04em' }}>—</span>
                                  ) : isAbsent ? (
                                    <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--red)',
                                      background: 'rgba(248,113,113,0.15)', padding: '2px 8px',
                                      borderRadius: 10, letterSpacing: '0.05em' }}>ABSENT</span>
                                  ) : (
                                    <span style={{ fontSize: 9, color: 'var(--text-3)' }}>No Data</span>
                                  )
                                ) : record.missingClockOut ? (
                                  <>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 10, color: 'var(--red)', fontWeight: 600 }}>
                                      <AlertCircle size={10} /> Missing Out
                                    </div>
                                    <div style={{ fontSize: 10, color: 'var(--red)', opacity: 0.8 }}>{record.inTime}</div>
                                  </>
                                ) : (
                                  <>
                                    <div style={{
                                      fontSize: 10, fontWeight: 700,
                                      color: isLate ? '#f59e0b' : 'var(--green)',
                                      textAlign: 'center', whiteSpace: 'nowrap',
                                    }}>
                                      {record.inTime} – <span style={{ fontWeight: 500 }}>{record.outTime}</span>
                                    </div>
                                    {isLate && (
                                      <span style={{ fontSize: 8, fontWeight: 800, color: '#f59e0b',
                                        background: 'rgba(245,158,11,0.15)', padding: '1px 7px',
                                        borderRadius: 8, letterSpacing: '0.06em', marginTop: 1 }}>LATE</span>
                                    )}
                                  </>
                                )}
                              </div>

                              {/* ── Divider ── */}
                              <div style={{ height: 1, background: 'rgba(255,255,255,0.05)', margin: '0 4px' }} />

                              {/* ── Bottom row: Schedule ── */}
                              <div 
                                onClick={() => openScheduleModal(emp, day)}
                                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.04)'}
                                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                style={{
                                  padding: '4px 6px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  gap: 1,
                                  minHeight: 28,
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  transition: 'background 0.15s',
                                }}
                              >
                                {isOff ? (
                                  <div style={{
                                    padding: '2px 10px',
                                    background: 'rgba(255,255,255,0.05)',
                                    borderRadius: '10px',
                                    fontSize: 9,
                                    fontWeight: 700,
                                    color: 'var(--text-3)',
                                    letterSpacing: '0.06em',
                                  }}>OFF</div>
                                ) : (
                                  <div style={{ fontSize: 9, color: 'var(--text-3)', textAlign: 'center', whiteSpace: 'nowrap' }}>
                                    {sInStr} – <span>{sOutStr}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        );
                      })}
                      
                      <td style={{ verticalAlign: 'top', padding: '4px 3px' }}>
                        <div style={{
                          minHeight: 64, display: 'flex', flexDirection: 'column',
                        }}>
                          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 32 }}>
                            <span style={{ fontWeight: 700, color: 'var(--accent)', fontSize: 11 }}>{(weeklyPaidMins / 60).toFixed(1)}h</span>
                          </div>
                          <div style={{ height: 1, background: 'rgba(255,255,255,0.05)', margin: '0 4px' }} />
                          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 28 }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-3)', fontSize: 10 }}>{(weeklySchedMins / 60).toFixed(1)}h</span>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </div> {/* end slide animation wrapper */}
      </div>

      {/* Edit Modal */}
      {editingCell && (
        <div className="modal-overlay" onClick={() => setEditingCell(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-1)' }}>
                Edit Attendance
              </div>
              <button className="btn-icon" onClick={() => setEditingCell(null)}><XCircle size={20} /></button>
            </div>

            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 14, color: 'var(--text-2)', marginBottom: 8 }}>
                <span style={{ color: 'var(--text-1)', fontWeight: 600 }}>{getEmployeeDisplayName(editingCell.employee)}</span> on {format(editingCell.date, 'EEEE, MMM d, yyyy')}
              </div>
            </div>

            <form onSubmit={handleSaveEdit}>
              <div className="input-group" style={{ marginBottom: 16 }}>
                <label className="input-label">Clock In Time</label>
                <input
                  type="time"
                  name="inTime"
                  className="input"
                  defaultValue={editingCell.record?.inTime ? to24Hour(editingCell.record.inTime) : ''}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSaveEdit({ preventDefault: () => {}, target: e.target.form }); } }}
                />
              </div>

              <div className="input-group" style={{ marginBottom: 24 }}>
                <label className="input-label">Clock Out Time</label>
                <input
                  type="time"
                  name="outTime"
                  className="input"
                  defaultValue={editingCell.record?.outTime ? to24Hour(editingCell.record.outTime) : ''}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSaveEdit({ preventDefault: () => {}, target: e.target.form }); } }}
                />
              </div>

              <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setEditingCell(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Schedule Modal */}
      {editingScheduleEmp && (
        <div className="modal-overlay" onClick={() => setEditingScheduleEmp(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 460, width: '100%' }}>
            
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-1)' }}>
                  Edit Schedule — This Week Only
                </div>
                <div style={{ fontSize: 13, color: 'var(--accent)', fontWeight: 600, marginTop: 2 }}>
                  {getEmployeeDisplayName(editingScheduleEmp)} · {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d, yyyy')}
                </div>
              </div>
              <button className="btn-icon" onClick={() => setEditingScheduleEmp(null)} style={{ marginLeft: 8, flexShrink: 0 }}>
                <XCircle size={20} />
              </button>
            </div>
            <p style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 20, marginTop: 6 }}>
              Leave In Time blank to mark that day as day off.
            </p>

            <form onSubmit={handleSaveSchedule}>
              {/* Column headers */}
              <div style={{
                display: 'grid', gridTemplateColumns: '54px 40px 1fr 1fr 38px',
                gap: '0 6px', fontSize: 10, fontWeight: 700,
                color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em',
                paddingBottom: 8, borderBottom: '1px solid var(--border)', marginBottom: 8,
                textAlign: 'center',
              }}>
                <div style={{ textAlign: 'left' }}>Date</div>
                <div style={{ textAlign: 'left' }}>Day</div>
                <div>In</div>
                <div>Out</div>
                <div>Hrs</div>
              </div>

              {/* Day rows */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                {(() => {
                  let weeklyTotal = 0;
                  const dayEls = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => {
                    const row = scheduleRows[day] || { in: '', out: '' };
                    const hasIn = !!row.in;
                    const dayDate = addDays(weekStart, i);
                    let dayMins = 0;
                    if (row.in && row.out) {
                      const si = parseTime(row.in);
                      const so = parseTime(row.out);
                      if (si && so) {
                        dayMins = differenceInMinutes(so, si);
                        if (dayMins < 0) dayMins += 1440;
                        weeklyTotal += dayMins;
                      }
                    }
                    const durText = dayMins > 0 ? (dayMins / 60).toFixed(1) + 'h' : '';
                    return (
                      <div key={day} style={{
                        display: 'grid', gridTemplateColumns: '54px 40px 1fr 1fr 38px',
                        gap: '0 6px', alignItems: 'center',
                        padding: '6px 10px', borderRadius: 'var(--radius)',
                        background: hasIn ? 'var(--accent-glow)' : 'var(--surface)',
                        border: `1px solid ${hasIn ? 'var(--accent)' : 'var(--border)'}`,
                        transition: 'all 0.2s',
                      }}>
                        <div style={{
                          fontSize: 11, fontWeight: 600,
                          color: hasIn ? 'var(--text-2)' : 'var(--text-3)',
                          textAlign: 'left',
                        }}>{format(dayDate, 'MMM dd')}</div>
                        <div style={{
                          fontSize: 13, fontWeight: 700,
                          color: hasIn ? 'var(--text-1)' : 'var(--text-3)',
                          textAlign: 'left',
                        }}>{day}</div>

                        <TimeSelect
                          value={row.in}
                          onChange={val => handleScheduleInChange(day, val)}
                          options={TIME_SLOTS}
                          placeholder="— Off —"
                        />

                        <TimeSelect
                          value={row.out}
                          onChange={val => handleScheduleOutChange(day, val)}
                          options={TIME_SLOTS}
                          placeholder="— None —"
                          disabled={!hasIn}
                        />

                        <div style={{
                          fontSize: 10, fontWeight: 600,
                          color: 'var(--text-3)',
                          textAlign: 'center',
                        }}>{durText}</div>
                      </div>
                    );
                  });
                  const totalText = weeklyTotal > 0 ? (weeklyTotal / 60).toFixed(1) + 'h' : '';
                  const totalEl = (
                    <div key="total" style={{
                      display: 'grid', gridTemplateColumns: '54px 40px 1fr 1fr 38px',
                      gap: '0 6px', alignItems: 'center',
                      padding: '6px 10px', borderRadius: 'var(--radius)',
                      borderTop: '1px solid var(--border)',
                    }}>
                      <div />
                      <div />
                      <div />
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textAlign: 'right', paddingRight: 8 }}>Week</div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', textAlign: 'center' }}>{totalText}</div>
                    </div>
                  );
                  return [...dayEls, totalEl];
                })()}
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setEditingScheduleEmp(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Schedule</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Hidden export table for PNG capture — Excel-style */}
      <div ref={exportRef} style={{
        position: 'absolute',
        left: '-9999px',
        top: 0,
        background: '#ffffff',
        color: '#222222',
        padding: 28,
        fontFamily: 'Montserrat, Arial, sans-serif',
        minWidth: 720,
      }}>
        <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 20, color: '#1a1a2e', fontFamily: 'Montserrat, Arial, sans-serif' }}>
          Schedule &mdash; {format(weekStart, 'MMM d')} &ndash; {format(weekEnd, 'MMM d, yyyy')}
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{
                textAlign: 'left', padding: '10px 14px',
                border: '1px solid #b0b0b0',
                background: '#b4c6e7', color: '#1a1a2e',
                fontSize: 13, fontWeight: 700,
                fontFamily: 'Montserrat, Arial, sans-serif',
              }}>Employee</th>
              {daysInWeek.map(day => (
                <th key={day.toString()} style={{
                  textAlign: 'center', padding: '10px 14px',
                  border: '1px solid #b0b0b0',
                  background: '#b4c6e7', color: '#1a1a2e',
                  fontSize: 13, fontWeight: 700,
                  fontFamily: 'Montserrat, Arial, sans-serif',
                }}>
                  {format(day, 'EEE')}<br/>{format(day, 'd')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(exportSelectedIds ? activeEmployees.filter(e => exportSelectedIds.includes(e.id)) : activeEmployees).map(emp => {
              const weekStartStr = format(weekStart, 'yyyy-MM-dd');
              const weekSched = getWeekSchedule(emp, weekStartStr);
              return (
                <tr key={emp.id}>
                  <td style={{
                    padding: '9px 14px', border: '1px solid #d0d0d0',
                    fontSize: 13, fontWeight: 700, color: '#1a1a2e',
                    fontFamily: 'Montserrat, Arial, sans-serif',
                  }}>{getEmployeeDisplayName(emp)}</td>
                  {daysInWeek.map(day => {
                    const dayName = format(day, 'EEE');
                    const daySched = weekSched?.[dayName];
                    const isOff = !daySched || daySched.isOff || !daySched.in;
                    return (
                      <td key={day.toString()} style={{
                        padding: '9px 14px', border: '1px solid #d0d0d0',
                        fontSize: 12, textAlign: 'center',
                        color: isOff ? '#999' : '#333',
                        fontWeight: 400,
                        fontFamily: 'Montserrat, Arial, sans-serif',
                      }}>
                        {isOff ? 'OFF' : `${daySched.in} – ${daySched.out}`}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Employee Profile Modal */}
      {profileEmp && (
        <EmployeeProfileModal
          employee={profileEmp}
          onClose={() => setProfileEmp(null)}
          dateRange={{ start: weekStart, end: weekEnd }}
          staffRecords={staffRecords}
        />
      )}

      {/* ─── Archived Employees Modal ─── */}
      {showArchivedModal && (
        <div className="modal-overlay" onClick={() => setShowArchivedModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 400, width: '100%', padding: 0, overflow: 'hidden', borderRadius: 16 }}>
            {/* Header */}
            <div style={{ padding: '16px 18px 12px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <Archive size={17} style={{ color: '#d9a441' }} />
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)' }}>Archived Employees</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>Hidden from payroll & attendance</div>
                </div>
              </div>
              <button className="btn-icon" onClick={() => setShowArchivedModal(false)} style={{ width: 30, height: 30, flexShrink: 0 }}><XCircle size={18} /></button>
            </div>

            {/* List */}
            <div style={{ padding: '8px 12px 12px', maxHeight: 360, overflowY: 'auto' }}>
              {archivedEmployees.length === 0 ? (
                <div style={{ padding: '28px 12px', textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>No archived employees.</div>
              ) : archivedEmployees.map(emp => (
                <div key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 8px', borderRadius: 10 }}>
                  <div style={{ width: 34, height: 34, borderRadius: '50%', flexShrink: 0, background: 'var(--surface-3)', border: '1px solid var(--glass-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, color: 'var(--accent)' }}>{getEmployeeDisplayName(emp)[0]}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{getEmployeeDisplayName(emp)}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-3)' }}>{emp.role || 'Staff'}{emp.resignedDate ? ` · archived ${emp.resignedDate}` : ''}</div>
                  </div>
                  <button onClick={() => { setProfileEmp(emp); setShowArchivedModal(false); }} style={{
                    flexShrink: 0, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)',
                    background: 'var(--surface)', color: 'var(--text-2)', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                  }}>View info</button>
                  <button onClick={() => setEmployeeActive(emp.id, true)} style={{
                    flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 8,
                    border: '1px solid rgba(110,231,168,0.3)', background: 'var(--green-light)', color: 'var(--green)',
                    fontSize: 11, fontWeight: 700, cursor: 'pointer',
                  }}><ArchiveRestore size={12} />Retrieve</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Hidden file inputs for CSV upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        style={{ display: 'none' }}
        onChange={e => { handleFileUpload(e.target.files[0]); e.target.value = ''; }}
      />
      <input
        ref={legacyFileRef}
        type="file"
        accept=".csv"
        style={{ display: 'none' }}
        onChange={e => { handleLegacyUpload(e.target.files[0]); e.target.value = ''; }}
      />

      {/* ─── Export Employee Selector Modal ─── */}
      {exportFilterOpen && (
        <div className="modal-overlay" onClick={() => setExportFilterOpen(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 380, width: '100%', padding: 0, overflow: 'hidden', borderRadius: 16 }}>
            {/* Header */}
            <div style={{ padding: '16px 18px 12px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)' }}>Export Schedule</div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>Select employees to include</div>
              </div>
              <button className="btn-icon" onClick={() => setExportFilterOpen(false)} style={{ width: 30, height: 30, flexShrink: 0 }}><XCircle size={18} /></button>
            </div>

            {/* Select All / None toolbar */}
            <div style={{ padding: '8px 18px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6 }}>
              <button onClick={() => setExportSelectedIds(activeEmployees.map(e => e.id))} style={{
                padding: '4px 12px', borderRadius: 14, border: '1px solid var(--border)',
                background: 'var(--surface)', color: 'var(--text-2)', cursor: 'pointer',
                fontSize: 11, fontWeight: 600, transition: 'all 0.15s',
              }}>All</button>
              <button onClick={() => setExportSelectedIds([])} style={{
                padding: '4px 12px', borderRadius: 14, border: '1px solid var(--border)',
                background: 'var(--surface)', color: 'var(--text-2)', cursor: 'pointer',
                fontSize: 11, fontWeight: 600, transition: 'all 0.15s',
              }}>None</button>
              <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-3)', alignSelf: 'center' }}>
                {exportSelectedIds ? exportSelectedIds.length : activeEmployees.length}/{activeEmployees.length}
              </span>
            </div>

            {/* Employee list */}
            <div style={{ padding: '6px 18px 6px', maxHeight: 250, overflowY: 'auto' }}>
              {activeEmployees.map(emp => {
                const checked = !exportSelectedIds || exportSelectedIds.includes(emp.id);
                return (
                  <div key={emp.id} style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '7px 8px',
                    borderRadius: 8, cursor: 'pointer', fontSize: 13,
                    color: 'var(--text-1)', fontWeight: 500,
                    transition: 'background 0.1s',
                    userSelect: 'none',
                  }}
                    onMouseDown={e => {
                      e.preventDefault();
                      setExportSelectedIds(prev => {
                        if (!prev) return activeEmployees.filter(e => e.id !== emp.id).map(e => e.id);
                        return prev.includes(emp.id)
                          ? prev.filter(id => id !== emp.id)
                          : [...prev, emp.id];
                      });
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <div style={{
                      width: 18, height: 18, borderRadius: 4, flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: checked ? 'var(--accent)' : 'var(--surface-2)',
                      border: `1.5px solid ${checked ? 'var(--accent)' : 'var(--border)'}`,
                      transition: 'all 0.05s',
                    }}>
                      {checked && (
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </div>
                    <span style={{ fontWeight: checked ? 600 : 400 }}>{getEmployeeDisplayName(emp)}</span>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{ padding: '12px 18px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setExportFilterOpen(false)} style={{
                padding: '7px 16px', borderRadius: 8, border: '1px solid var(--border)',
                background: 'transparent', color: 'var(--text-2)', cursor: 'pointer',
                fontSize: 12, fontWeight: 600,
              }}>Cancel</button>
              <button onClick={() => {
                setExportFilterOpen(false);
                setTimeout(() => doExportSchedule(), 100);
              }} style={{
                padding: '7px 16px', borderRadius: 8, border: 'none',
                background: 'var(--accent)', color: '#fff', cursor: 'pointer',
                fontSize: 12, fontWeight: 700,
              }}>Export</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

