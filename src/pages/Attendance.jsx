import { useFormDraft } from '../lib/useFormDraft';
import React, { useState, useRef, useEffect } from 'react';
import { createPortal, flushSync } from 'react-dom';
import Papa from 'papaparse';
import { startOfWeek, endOfWeek, eachDayOfInterval, format, parse, differenceInMinutes, addDays } from 'date-fns';
import { FileSpreadsheet, Trash2, ChevronLeft, ChevronRight, CheckCircle, XCircle, AlertCircle, ChevronDown, Clock, Download, UserPlus, GripVertical, Calendar, MoreVertical, Archive, ArchiveRestore } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import EmployeeProfileModal from '../components/EmployeeProfileModal';
import DateRangePicker, { MiniCalendar } from '../components/DateRangePicker';
import ActivityLogPanel from '../components/ActivityLogPanel';
import { LATE_THRESHOLD_MINUTES, getTodayPH, isPaidLeaveDay, PAID_LEAVE_MINUTES } from '../lib/attendanceUtils';
import { getEmployeeDisplayName, getEmployeeMatchKey } from '../lib/utils';
import { useAttendanceDesktop } from '../lib/useAttendanceDesktop';
import { buildScheduleExport, captureSchedulePng } from '../lib/scheduleExport';
import './MobileUsability.css';
import { Stagger, Rise, GlassHero, Ambient } from '../components/DashMotion';
import '../styles/glassV2.css';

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
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2,
          padding: '6px 7px', borderRadius: 'var(--radius-sm)',
          background: disabled ? 'rgba(255,255,255,0.03)' : 'var(--surface)',
          border: `1px solid ${open ? 'var(--accent)' : 'var(--border)'}`,
          color: value ? 'var(--text-1)' : 'var(--text-3)',
          fontSize: 11, fontWeight: value ? 600 : 400,
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.45 : 1,
          transition: 'all 0.15s', textAlign: 'left',
        }}
      >
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{value || placeholder}</span>
        <ChevronDown size={11} style={{ flexShrink: 0, color: 'var(--text-3)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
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
              padding: '7px 10px', fontSize: 11.5, color: 'var(--text-3)',
              cursor: 'pointer', borderBottom: '1px solid var(--border)',
              background: !value ? 'var(--surface-2)' : 'transparent',
            }}
          >{placeholder}</div>
          {options.map(opt => (
            <div
              key={opt}
              onClick={() => handleSelect(opt)}
              style={{
                padding: '7px 10px', fontSize: 11.5, fontWeight: 500,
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
  const { staffRecords, importStaff, importLegacyAttendance, clearStaffData, employees, activeEmployees, updateStaffRecord, saveWeekSchedule, getWeekSchedule, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd, upsertEmployee, reorderEmployees, setEmployeeActive, setEmployeeLeaveDays, holidays, addHoliday, removeHoliday } = useApp();
  const { user } = useAuth();
  const isDesktop = useAttendanceDesktop();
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
  const [activityOpen, setActivityOpen] = useState(false);
  const [showHolidayPanel, setShowHolidayPanel] = useState(false);
  const [holidayDate, setHolidayDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [holidayType, setHolidayType] = useState('regular');
  const [holidayTypeOpen, setHolidayTypeOpen] = useState(false);
  const [holidayCalOpen, setHolidayCalOpen] = useState(false);
  const [holidayCalPos, setHolidayCalPos] = useState({ top: 0, left: 0 });
  const holidayCalKey = 0;
  const holidayTypeRef = useRef(null);
  const holidayCalRef = useRef(null);
  const holidayPortalRef = useRef(null);
  const [showArchivedModal, setShowArchivedModal] = useState(false);
  // Archived staff are kept out of the on-screen roster; viewed via the 3-dots menu popup.
  const archivedEmployees = employees.filter(e => e.active === false);
  const archivedCount = archivedEmployees.length;
  const [exportFilterOpen, setExportFilterOpen] = useState(false);
  const [exportSelectedIds, setExportSelectedIds] = useState(null); // null = all employees
  const fileInputRef = useRef(null);
  const legacyFileRef = useRef(null);
  const exportRef = useRef(null);
  const [exportSnapshot, setExportSnapshot] = useState(null);
  const exportBusy = useRef(false);
  const mounted = useRef(false);
  const toastTimer = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; clearTimeout(toastTimer.current); };
  }, []);
  const [savingEdit, setSavingEdit] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const editSaveLock = useRef(false);
  const scheduleSaveLock = useRef(false);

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
  const [editTimes, setEditTimes] = useState({ inTime: '', outTime: '' });
  const canDiscardAttendance = useFormDraft(editTimes, !!editingCell, `attendance-draft:${editingCell?.employee.id}:${editingCell?.date}`);
  const [profileEmp, setProfileEmp] = useState(null);
  const [editingScheduleEmp, setEditingScheduleEmp] = useState(null);
  const [editingScheduleWeek, setEditingScheduleWeek] = useState(''); // weekStart string for week-specific save
  const [scheduleRows, setScheduleRows] = useState({});
  const [scheduleLeave, setScheduleLeave] = useState({}); // { Mon: true } = paid leave that day
  const canDiscardSchedule = useFormDraft(scheduleRows, !!editingScheduleEmp, `schedule-draft:${editingScheduleEmp?.id}:${editingScheduleWeek}`);
  function changeEditTime(field, event) {
    const value = event.target.value;
    setEditTimes(previous => ({ ...previous, [field]: value }));
  }
  async function closeAttendanceEdit() {
    if (editSaveLock.current || !await canDiscardAttendance()) return;
    setEditingCell(null);
  }
  async function closeScheduleEdit() {
    if (scheduleSaveLock.current || !await canDiscardSchedule()) return;
    setEditingScheduleEmp(null);
  }

  // Mobile view: 'week' grid (default) | 'day' all-staff timeline.
  // Tapping an employee name opens the full EmployeeProfileModal (Activity Log).
  const [mobileView, setMobileView] = useState('week');

  // ─── Drag and drop employee reorder ───────────────────────────
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);
  const showToast = (msg, type) => {
    setToast({ msg, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => { if (mounted.current) setToast(null); }, 3000);
  };

  const handleFileUpload = (file) => {
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
        const { added, updated } = await importStaff(results.data);
        let msg = `Imported ${added} new staff records`;
        if (updated > 0) msg += `, updated ${updated} existing`;
        showToast(msg + ' successfully!', 'success');
        } catch (error) { showToast(error.message || 'Attendance was not saved. Current records were kept.', 'error'); }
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
      complete: async (results) => {
        try {
        const r = await importLegacyAttendance(results.data);
        let msg = `Imported ${r.addedRecords} attendance records`;
        if (r.updatedRecords > 0) msg += `, updated ${r.updatedRecords} existing`;
        msg += `, ${r.addedScheds} schedule weeks`;
        if (r.matchedNames.length) msg += ` (${r.matchedNames.join(', ')})`;
        if (r.unmatchedNames.length) msg += `. Skipped unknown: ${r.unmatchedNames.join(', ')}`;
        showToast(msg, 'success');
        } catch (error) { showToast(error.message || 'Attendance was not saved. Current records were kept.', 'error'); }
      },
      error: (error) => {
        showToast(`Error parsing CSV: ${error.message}`, 'error');
      }
    });
  };

  const doExportSchedule = async () => {
    if (exportBusy.current) return;
    const snapshot = buildScheduleExport(activeEmployees, exportSelectedIds, weekStart, weekEnd, getWeekSchedule);
    if (!snapshot.rows.length) return;
    exportBusy.current = true;
    // Commit the small export snapshot before html2canvas reads the DOM.
    flushSync(() => { setExportFilterOpen(false); setExportSnapshot(snapshot); });
    try {
      const { default: html2canvas } = await import('html2canvas');
      if (!mounted.current) return;
      await captureSchedulePng(exportRef.current, snapshot.filename, html2canvas, () => mounted.current);
      if (mounted.current) setExportSelectedIds(null);
    } catch (error) {
      if (mounted.current) {
        showToast(error.message || 'Schedule export failed. Please try again.', 'error');
        setExportFilterOpen(true);
      }
    } finally {
      exportBusy.current = false;
      if (mounted.current) setExportSnapshot(null);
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

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (editSaveLock.current) return;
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
    editSaveLock.current = true;
    setSavingEdit(true);
    try {
      await updateStaffRecord(getEmployeeMatchKey(editingCell.employee), dateStr, updates);
      if (mounted.current) setEditingCell(null);
    } catch (error) {
      if (mounted.current) showToast(error.message || 'Attendance was not saved. Please retry.', 'error');
    } finally {
      editSaveLock.current = false;
      if (mounted.current) setSavingEdit(false);
    }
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
    const leave = {};
    DAYS.forEach((day, i) => { leave[day] = isPaidLeaveDay(emp, format(addDays(weekStartDate, i), 'yyyy-MM-dd')); });
    setScheduleLeave(leave);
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

  const handleSaveSchedule = async (e) => {
    e.preventDefault();
    if (scheduleSaveLock.current) return;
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
    scheduleSaveLock.current = true;
    setSavingSchedule(true);
    try {
      await saveWeekSchedule(editingScheduleEmp.id, editingScheduleWeek, newSchedule);
    } catch (error) {
      if (mounted.current) showToast(error.message || 'Schedule was not saved. Please retry.', 'error');
      return;
    } finally {
      scheduleSaveLock.current = false;
      if (mounted.current) setSavingSchedule(false);
    }
    if (!mounted.current) return;

    // Paid leave changes for this week (only days that actually changed)
    const leaveChanges = {};
    const wsDate = new Date(editingScheduleWeek + 'T00:00:00');
    DAYS.forEach((day, i) => {
      const ds = format(addDays(wsDate, i), 'yyyy-MM-dd');
      const want = !!scheduleLeave[day];
      if (want !== isPaidLeaveDay(editingScheduleEmp, ds)) leaveChanges[ds] = want;
    });
    if (Object.keys(leaveChanges).length) setEmployeeLeaveDays(editingScheduleEmp.id, leaveChanges);

    // Push notification to the employee
    if (editingScheduleEmp.email) {
      const sendPush = httpsCallable(functions, "sendPushNotification");
      const weekStart = new Date(editingScheduleWeek);
      const weekEnd = addDays(weekStart, 6);
      const weekLabel = `${format(weekStart, 'MMM d')} – ${format(weekEnd, 'MMM d')}`;
      sendPush({
        targetEmails: [editingScheduleEmp.email],
        title: "Schedule Updated",
        body: `Your schedule for ${weekLabel} has been updated`,
        tag: "schedule-update",
      }).catch(() => {});
    }

    setEditingScheduleEmp(null);
  };

  function handleAddEmployee() {
      // This handler runs only on the Add Employee menu click.
      // eslint-disable-next-line react-hooks/purity
      const newId = Date.now().toString();
      const schedule = { Mon:{isOff:true,in:'',out:''}, Tue:{isOff:true,in:'',out:''}, Wed:{isOff:true,in:'',out:''}, Thu:{isOff:true,in:'',out:''}, Fri:{isOff:true,in:'',out:''}, Sat:{isOff:true,in:'',out:''}, Sun:{isOff:true,in:'',out:''} };
      const stub = {
        id: newId, firstName: 'New', lastName: 'Employee', role: '', rate: 0,
        schedule, rateHistory: [{ rate: 0, effectiveDate: '2026-01-01', note: 'Starting rate', createdAt: new Date().toISOString() }],
        email: '', scEnabled: true, scStartDate: '', holidayDays: {},
      };
      upsertEmployee(stub);
      setProfileEmp(stub);
  }

  const moreItems = [
    { label: 'Upload CSV', icon: <FileSpreadsheet size={14} />, onClick: () => fileInputRef.current?.click() },
    { label: 'Import Legacy', icon: <FileSpreadsheet size={14} />, onClick: () => legacyFileRef.current?.click() },
    { label: 'Add Employee', icon: <UserPlus size={14} />, onClick: handleAddEmployee },
    { label: 'Export Schedule', icon: <Download size={14} />, onClick: () => { if (exportBusy.current) return; setExportSelectedIds(null); setExportFilterOpen(true); } },
    { label: 'Holidays', icon: <Calendar size={14} />, onClick: () => setShowHolidayPanel(p => !p) },
    ...(archivedCount > 0 ? [{ label: 'Archived Employees', icon: <Archive size={14} />, onClick: () => setShowArchivedModal(true) }] : []),
    { label: 'Activity Log', icon: <Clock size={14} />, onClick: () => setActivityOpen(true) },
    { label: 'Test Notification', icon: <CheckCircle size={14} />, onClick: async () => {
      const sendPush = httpsCallable(functions, "sendPushNotification");
      try {
        await sendPush({ targetEmails: [userEmail], title: "Test Notification", body: "This is a test push from D'Luca.", tag: "test" });
        showToast('Test notification sent!', 'success');
      } catch {
        showToast('Failed to send test notification', 'error');
      }
    }},
    // Destructive — lives inside the menu (not exposed as a bare icon) and is
    // gated behind an explicit confirm so it can't be triggered accidentally.
    { label: 'Clear All Data', icon: <Trash2 size={14} />, danger: true, onClick: () => {
      if (window.confirm('Clear ALL attendance data? Every imported record will be removed and you will need to re-import. This cannot be undone.')) {
        clearStaffData();
        showToast('All attendance data cleared. Re-import now.', 'success');
      }
    }},
  ];

  // ESC closes the schedule modal
  useEffect(() => {
    if (!editingScheduleEmp) return;
    const handler = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) closeScheduleEdit(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [editingScheduleEmp]);

  // ESC closes the attendance edit modal
  useEffect(() => {
    if (!editingCell) return;
    const handler = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) closeAttendanceEdit(); };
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

  // ─── Mobile schedule view helpers ─────────────────────────────
  const SCHED_WIN_START = 9;   // timeline window: 9am …
  const SCHED_WIN_SPAN  = 16;  // … to 1am (16h)
  const mHourOf = (timeStr) => {
    const d = parseTime(timeStr);
    if (!d || isNaN(d)) return null;
    return d.getHours() + d.getMinutes() / 60;
  };
  const barFill = (status) => ({
    on: 'rgba(110,231,168,0.8)', late: 'rgba(255,217,122,0.85)',
    scheduled: 'rgba(91,156,255,0.55)', missing: 'rgba(240,128,128,0.8)',
    leave: 'rgba(91,156,255,0.85)',
  }[status] || 'rgba(255,255,255,0.2)');
  const cellTint = (status) => ({
    on: 'rgba(110,231,168,0.16)', late: 'rgba(255,217,122,0.16)',
    absent: 'rgba(240,128,128,0.16)', missing: 'rgba(240,128,128,0.16)',
    scheduled: 'rgba(91,156,255,0.10)', leave: 'rgba(91,156,255,0.22)',
  }[status] || 'rgba(255,255,255,0.035)');
  const statusColor = (status) => ({
    on: '#6ee7a8', late: '#ffd97a', absent: '#f08080', missing: '#f08080', scheduled: '#5b9cff', leave: '#5b9cff',
  }[status] || 'transparent');
  // Status + timeline geometry for one employee on one day.
  const getDayInfo = (emp, day) => {
    const dateStr = format(day, 'yyyy-MM-dd');
    const dayName = format(day, 'EEE');
    const wkStart = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const daySched = getWeekSchedule(emp, wkStart)?.[dayName] || null;
    const record = recordMap.get(`${getEmployeeMatchKey(emp)}_${dateStr}`);
    const isOff = daySched?.isOff || !daySched?.in;
    const isFuture = dateStr > todayPHStr;
    let status, label, lateMins = 0;
    if (isPaidLeaveDay(emp, dateStr)) { status = 'leave'; label = 'Paid leave · 8h'; }
    else if (isOff) { status = 'off'; label = 'Off'; }
    else if (record?.missingClockOut) { status = 'missing'; label = `${record.inTime} – ???`; }
    else if (record?.inTime) {
      const ai = parseTime(record.inTime), si = parseTime(daySched.in);
      if (ai && si) { const d = differenceInMinutes(ai, si); if (d > LATE_THRESHOLD_MINUTES) lateMins = d; }
      status = lateMins > 0 ? 'late' : 'on';
      label = `${record.inTime} – ${record.outTime || '???'}`;
    } else if (isFuture) { status = 'scheduled'; label = 'Scheduled'; }
    else { status = 'absent'; label = 'No clock-in'; }
    let left = 0, width = 0;
    if (!isOff) {
      let s = mHourOf(daySched.in), e = mHourOf(daySched.out);
      if (s != null && e != null) {
        if (e <= s) e += 24;
        left = Math.max(0, (s - SCHED_WIN_START) / SCHED_WIN_SPAN * 100);
        width = Math.max(2, Math.min(100 - left, (e - s) / SCHED_WIN_SPAN * 100));
      }
    }
    return { dateStr, dayName, daySched, record, isOff, isFuture, status, label, lateMins, left, width };
  };

  // Week-at-a-glance numbers for the hero card.
  const weekStats = { on: 0, late: 0, missing: 0, absent: 0, upcoming: 0 };
  for (const emp of activeEmployees) {
    for (const day of daysInWeek) {
      const { status } = getDayInfo(emp, day);
      if (status === 'on') weekStats.on++;
      else if (status === 'late') weekStats.late++;
      else if (status === 'missing') weekStats.missing++;
      else if (status === 'absent') weekStats.absent++;
      else if (status === 'scheduled') weekStats.upcoming++;
    }
  }
  const worked = weekStats.on + weekStats.late + weekStats.missing;
  const plannedShifts = worked + weekStats.absent + weekStats.upcoming;

  return (
    <div className="glass-v2 attendance-page">
      <Ambient />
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
                    onClick={() => {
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
        <Stagger style={{ marginBottom: 16 }}>
          <GlassHero
            chip={`${format(weekStart, 'MMM d')} – ${format(weekEnd, 'MMM d')}`}
            label="Shifts worked this week" value={worked}
            stats={[
              { label: 'On time', value: weekStats.on, color: 'var(--green)' },
              { label: 'Late', value: weekStats.late, color: 'var(--yellow)' },
              { label: 'Absent', value: weekStats.absent + weekStats.missing, color: 'var(--red)' },
              { label: 'Upcoming', value: weekStats.upcoming },
            ]}
            bar={plannedShifts ? worked / plannedShifts : 0}
            ring={{ pct: worked ? weekStats.on / worked : 0, label: 'On time' }}
          />
        </Stagger>
        {/* Rise sits outside the keyed slide wrapper so week-to-week navigation
            keeps its own slide animation instead of replaying the entrance. */}
        <Rise initial="hidden" animate="show">
        <div
          key={slideKey}
          className={slideDir === 'right' ? 'attend-slide-right' : slideDir === 'left' ? 'attend-slide-left' : ''}
          style={{ display: 'flex', flexDirection: 'column', gap: 0 }}
        >

        {/* ═══════════ MOBILE ONLY SECTION ═══════════ */}
        {!isDesktop && <div className="attendance-mobile" style={{ width: '100%', boxSizing: 'border-box', overflowX: 'clip' }}>

          {/* Week / Day toggle */}
          <div style={{ display: 'flex', width: '100%', background: 'var(--surface)', borderRadius: 10, padding: 3, marginBottom: 12, boxSizing: 'border-box' }}>
            {[['week', 'Week'], ['day', 'Day']].map(([mode, label]) => (
              <button key={mode} className="mobile-tap-target" aria-pressed={mobileView === mode} onClick={() => {
                setMobileView(mode);
                if (mode === 'day' && (selectedDay < weekStart || selectedDay > weekEnd)) setSelectedDay(weekStart);
              }} style={{
                flex: '1 1 0', minWidth: 0, padding: '7px 0', borderRadius: 8, border: 'none',
                background: mobileView === mode ? 'var(--accent)' : 'transparent',
                color: mobileView === mode ? '#fff' : 'var(--text-3)',
                fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s',
              }}>{label}</button>
            ))}
          </div>

          {/* ── WEEK GRID (default) ── */}
          {mobileView === 'week' && (
            <>
              <div className="mobile-scroll-hint">Swipe to review every day</div>
              <div className="attendance-week-scroll" role="region" aria-label="Weekly attendance grid. Swipe horizontally for every day." tabIndex={0}>
                <div className="attendance-week-grid">
              {/* Day header — tap a day to open everyone for that day */}
              <div className="attendance-week-header" style={{ display: 'grid', gridTemplateColumns: '76px repeat(7, 1fr)', gap: 4, alignItems: 'center', marginBottom: 6 }}>
                <span />
                {daysInWeek.map(day => {
                  const isToday = format(day, 'yyyy-MM-dd') === todayPHStr;
                  return (
                    <button key={day.toString()} className="mobile-tap-target" aria-label={`Show all staff for ${format(day, 'EEEE, MMMM d')}`} onClick={() => { setSelectedDay(day); setMobileView('day'); }} style={{
                      border: 'none', background: isToday ? 'rgba(91,156,255,0.14)' : 'transparent',
                      borderRadius: 6, padding: '3px 0', cursor: 'pointer',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
                    }}>
                      <span style={{ fontSize: 9, color: isToday ? 'var(--accent)' : 'var(--text-3)' }}>{format(day, 'EEEEE')}</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: isToday ? 'var(--accent)' : 'var(--text-2)' }}>{format(day, 'd')}</span>
                    </button>
                  );
                })}
              </div>

              {/* Employee rows — tap a name for their week, tap a cell to edit */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {activeEmployees.map(emp => (
                  <div key={emp.id} className="attendance-week-row" style={{ display: 'grid', gridTemplateColumns: '76px repeat(7, 1fr)', gap: 4, alignItems: 'center' }}>
                    <button className="mobile-tap-target" aria-label={`Open ${getEmployeeDisplayName(emp)} weekly attendance`} onClick={() => setProfileEmp(emp)} style={{
                      display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, border: 'none',
                      background: 'transparent', cursor: 'pointer', padding: 0, textAlign: 'left',
                    }}>
                      <span style={{ width: 20, height: 20, borderRadius: '50%', flexShrink: 0, background: 'var(--accent-light)', border: '1px solid var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: 'var(--accent)' }}>{getEmployeeDisplayName(emp)[0]}</span>
                      <span style={{ fontSize: 12, color: 'var(--text-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{getEmployeeMatchKey(emp)}</span>
                    </button>
                    {daysInWeek.map(day => {
                      const info = getDayInfo(emp, day);
                      return (
                        <button key={day.toString()} className="mobile-tap-target" aria-label={`Edit ${getEmployeeDisplayName(emp)} on ${format(day, 'EEEE, MMMM d')}: ${info.isOff ? 'off' : info.label || info.status}`} onClick={() => openScheduleModal(emp, day)} style={{
                          height: 26, borderRadius: 7, border: 'none', cursor: 'pointer', padding: 0,
                          background: cellTint(info.status),
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                          {info.status === 'leave'
                            ? <span style={{ fontSize: 9, fontWeight: 800, color: '#5b9cff' }}>PL</span>
                            : !info.isOff && (info.status === 'scheduled'
                            ? <span style={{ width: 8, height: 8, borderRadius: 3, border: '1.5px solid var(--accent)', boxSizing: 'border-box' }} />
                            : <span style={{ width: 9, height: 9, borderRadius: 3, background: statusColor(info.status) }} />)}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
                </div>
              </div>

              {/* Legend + hint */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px', marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                {[['On time', '#6ee7a8'], ['Late', '#ffd97a'], ['Absent', '#f08080'], ['Paid leave', '#5b9cff']].map(([l, c]) => (
                  <span key={l} style={{ fontSize: 11, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 9, height: 9, borderRadius: 3, background: c }} />{l}
                  </span>
                ))}
                <span style={{ fontSize: 11, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 3, border: '1.5px solid var(--accent)', boxSizing: 'border-box' }} />Scheduled
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 10, lineHeight: 1.6 }}>
                Tap a <span style={{ color: 'var(--text-2)' }}>name</span> for their week · tap a <span style={{ color: 'var(--accent)' }}>day</span> for everyone · tap a cell to edit
              </div>
            </>
          )}

          {/* ── ALL-STAFF DAY (Option A) ── */}
          {mobileView === 'day' && (
            <>
              {/* Day selector */}
              <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 14, width: '100%', boxSizing: 'border-box' }}>
                {daysInWeek.map(day => {
                  const isActive = format(day, 'yyyy-MM-dd') === format(selectedDay, 'yyyy-MM-dd');
                  return (
                    <button key={day.toString()} className="mobile-tap-target" aria-label={`Show ${format(day, 'EEEE, MMMM d')}`} aria-pressed={isActive} onClick={() => setSelectedDay(day)} style={{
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

              {/* Everyone's shift bars for the selected day */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {activeEmployees.map(emp => {
                  const info = getDayInfo(emp, selectedDay);
                  const labelColor = info.status === 'leave' ? 'var(--accent)' : info.status === 'on' ? 'var(--green)' : info.status === 'late' ? 'var(--yellow)' : (info.status === 'absent' || info.status === 'missing') ? 'var(--red)' : 'var(--text-3)';
                  return (
                    <button key={emp.id} className="mobile-tap-target" aria-label={`Edit ${getEmployeeDisplayName(emp)} on ${format(selectedDay, 'EEEE, MMMM d')}: ${info.isOff ? 'off' : info.label || info.status}`} onClick={() => openScheduleModal(emp, selectedDay)} style={{
                      border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, textAlign: 'left', width: '100%',
                      opacity: info.isOff && info.status !== 'leave' ? 0.5 : 1,
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>{getEmployeeMatchKey(emp)} <span style={{ color: 'var(--text-3)', fontWeight: 400 }}>· {emp.role}</span></span>
                        <span style={{ fontSize: 11, color: labelColor }}>{info.status === 'leave' ? info.label : info.isOff ? 'Off' : info.label}</span>
                      </div>
                      <div style={{ position: 'relative', height: 9, background: 'rgba(255,255,255,0.06)', borderRadius: 999 }}>
                        {!info.isOff && info.width > 0 && (
                          <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${info.left}%`, width: `${info.width}%`, borderRadius: 999,
                            ...(info.status === 'absent'
                              ? { background: 'rgba(240,128,128,0.22)', border: '1px dashed rgba(240,128,128,0.6)', boxSizing: 'border-box' }
                              : { background: barFill(info.status) }) }} />
                        )}
                      </div>
                      {!info.isOff && info.daySched && (
                        <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>sched {info.daySched.in} – {info.daySched.out}</div>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
        } {/* end attendance-mobile */}

        {/* ─────────────── DESKTOP TABLE ─────────────── */}
        {isDesktop && <div className="card full attendance-desktop" style={{ padding: 0, overflow: 'hidden' }}>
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
                        const onLeave = isPaidLeaveDay(emp, dateStr);
                        const isAbsent = !onLeave && !isFuture && (!record || !record.inTime) && !isOff && !!(daySched?.in) && shiftStarted;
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
                        if (onLeave) {
                          weeklyPaidMins += PAID_LEAVE_MINUTES;
                        } else if (record && !record.missingClockOut) {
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
                                background: onLeave
                                  ? 'rgba(91,156,255,0.08)'
                                  : isAbsent
                                  ? 'rgba(248,113,113,0.07)'
                                  : isLate
                                  ? 'rgba(251,191,36,0.06)'
                                  : isOff
                                  ? 'rgba(255,255,255,0.02)'
                                  : 'transparent',
                                border: onLeave
                                  ? '1px solid rgba(91,156,255,0.25)'
                                  : isAbsent
                                  ? '1px solid rgba(248,113,113,0.18)'
                                  : isLate
                                  ? '1px solid rgba(251,191,36,0.18)'
                                  : isOff
                                  ? '1px solid rgba(255,255,255,0.04)'
                                  : '1px solid transparent',
                                opacity: isOff && !onLeave ? 0.55 : 1,
                              }}
                              className="attendance-cell"
                            >
                              {/* ── Top row: Actual Attendance ── */}
                              <div 
                                onClick={() => { setEditTimes({ inTime: to24Hour(record?.inTime), outTime: to24Hour(record?.outTime) }); setEditingCell({ employee: emp, date: day, record }); }}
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
                                {onLeave ? (
                                  <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--accent)',
                                    background: 'rgba(91,156,255,0.15)', padding: '2px 8px',
                                    borderRadius: 10, letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>PAID LEAVE</span>
                                ) : (!record || !record.inTime) ? (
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
        }
        </div> {/* end slide animation wrapper */}
        </Rise>
      </div>

      {/* Edit Modal */}
      {editingCell && (
        <div className="modal-overlay" onClick={closeAttendanceEdit}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-1)' }}>
                Edit Attendance
              </div>
              <button className="btn-icon" onClick={closeAttendanceEdit}><XCircle size={20} /></button>
            </div>

            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 14, color: 'var(--text-2)', marginBottom: 8 }}>
                <span style={{ color: 'var(--text-1)', fontWeight: 600 }}>{getEmployeeDisplayName(editingCell.employee)}</span> on {format(editingCell.date, 'EEEE, MMM d, yyyy')}
              </div>
            </div>

            <form onSubmit={handleSaveEdit}><fieldset disabled={savingEdit} style={{ border: 0, padding: 0, margin: 0 }}>
              <div className="input-group" style={{ marginBottom: 16 }}>
                <label className="input-label">Clock In Time</label>
                <input
                  type="time"
                  name="inTime"
                  className="input"
                  value={editTimes.inTime}
                  onChange={e => changeEditTime('inTime', e)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSaveEdit({ preventDefault: () => {}, target: e.target.form }); } }}
                />
              </div>

              <div className="input-group" style={{ marginBottom: 24 }}>
                <label className="input-label">Clock Out Time</label>
                <input
                  type="time"
                  name="outTime"
                  className="input"
                  value={editTimes.outTime}
                  onChange={e => changeEditTime('outTime', e)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSaveEdit({ preventDefault: () => {}, target: e.target.form }); } }}
                />
              </div>

              <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={closeAttendanceEdit}>Cancel</button>
                <button type="submit" className="btn btn-primary">{savingEdit ? 'Saving…' : 'Save Changes'}</button>
              </div>
            </fieldset></form>
          </div>
        </div>
      )}

      {/* Edit Schedule Modal */}
      {editingScheduleEmp && createPortal((
        <div className="modal-overlay" onClick={closeScheduleEdit} style={{ alignItems: 'center' }}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 460, width: '100%', padding: 16, borderRadius: 'var(--radius-lg)' }}>

            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)' }}>
                  Edit Schedule — This Week Only
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--accent)', fontWeight: 600, marginTop: 2 }}>
                  {getEmployeeDisplayName(editingScheduleEmp)} · {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d, yyyy')}
                </div>
              </div>
              <button className="btn-icon" onClick={closeScheduleEdit} style={{ marginLeft: 8, flexShrink: 0 }}>
                <XCircle size={18} />
              </button>
            </div>
            <p style={{ fontSize: 10, color: 'var(--text-3)', marginBottom: 10, marginTop: 4 }}>
              Leave In Time blank to mark that day as day off. Tick <b style={{ color: 'var(--accent)' }}>PL</b> for paid leave (paid 8 hours).
            </p>

            <form onSubmit={handleSaveSchedule}><fieldset disabled={savingSchedule} style={{ border: 0, padding: 0, margin: 0 }}>
              {/* Column headers */}
              <div style={{
                display: 'grid', gridTemplateColumns: '44px 28px 1fr 1fr 26px 30px',
                gap: '0 5px', fontSize: 9, fontWeight: 700,
                color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em',
                paddingBottom: 6, borderBottom: '1px solid var(--border)', marginBottom: 6,
                textAlign: 'center',
              }}>
                <div style={{ textAlign: 'left' }}>Date</div>
                <div style={{ textAlign: 'left' }}>Day</div>
                <div>In</div>
                <div>Out</div>
                <div>Hrs</div>
                <div title="Paid leave (8 hours)">PL</div>
              </div>

              {/* Day rows */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 10 }}>
                {(() => {
                  let weeklyTotal = 0;
                  const dayEls = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => {
                    const row = scheduleRows[day] || { in: '', out: '' };
                    const hasIn = !!row.in;
                    const isLeave = !!scheduleLeave[day];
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
                        display: 'grid', gridTemplateColumns: '44px 28px 1fr 1fr 26px 30px',
                        gap: '0 5px', alignItems: 'center',
                        padding: '4px 7px', borderRadius: 'var(--radius-sm)',
                        background: isLeave ? 'rgba(91,156,255,0.16)' : hasIn ? 'var(--accent-glow)' : 'var(--surface)',
                        border: `1px solid ${isLeave || hasIn ? 'var(--accent)' : 'var(--border)'}`,
                        transition: 'all 0.2s',
                      }}>
                        <div style={{
                          fontSize: 9.5, fontWeight: 600,
                          color: hasIn ? 'var(--text-2)' : 'var(--text-3)',
                          textAlign: 'left',
                        }}>{format(dayDate, 'MMM dd')}</div>
                        <div style={{
                          fontSize: 11.5, fontWeight: 700,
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
                        }}>{isLeave ? '8h' : durText}</div>

                        <button type="button"
                          aria-pressed={isLeave}
                          aria-label={`Paid leave on ${day}`}
                          title={isLeave ? 'Paid leave — click to remove' : 'Mark as paid leave (8 hours)'}
                          onClick={() => setScheduleLeave(prev => ({ ...prev, [day]: !prev[day] }))}
                          style={{
                            height: 24, borderRadius: 6, cursor: 'pointer', padding: 0,
                            fontSize: 9, fontWeight: 800, letterSpacing: '0.04em',
                            border: `1px solid ${isLeave ? 'var(--accent)' : 'var(--border)'}`,
                            background: isLeave ? 'var(--accent)' : 'transparent',
                            color: isLeave ? '#fff' : 'var(--text-3)',
                          }}>PL</button>
                      </div>
                    );
                  });
                  const totalText = weeklyTotal > 0 ? (weeklyTotal / 60).toFixed(1) + 'h' : '';
                  const totalEl = (
                    <div key="total" style={{
                      display: 'grid', gridTemplateColumns: '44px 28px 1fr 1fr 26px 30px',
                      gap: '0 5px', alignItems: 'center',
                      padding: '4px 7px', borderRadius: 'var(--radius-sm)',
                      borderTop: '1px solid var(--border)',
                    }}>
                      <div />
                      <div />
                      <div />
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textAlign: 'right', paddingRight: 8 }}>Week</div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', textAlign: 'center' }}>{totalText}</div>
                      <div />
                    </div>
                  );
                  return [...dayEls, totalEl];
                })()}
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={closeScheduleEdit}>Cancel</button>
                <button type="submit" className="btn btn-primary">{savingSchedule ? 'Saving…' : 'Save Schedule'}</button>
              </div>
            </fieldset></form>
          </div>
        </div>
      ), document.body)}

      {/* Only mounted while a schedule PNG is being captured. */}
      {exportSnapshot && <div ref={exportRef} data-testid="schedule-export" style={{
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
          Schedule &mdash; {exportSnapshot.title}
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
              {exportSnapshot.days.map(day => (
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
            {exportSnapshot.rows.map(emp => {
              return (
                <tr key={emp.id}>
                  <td style={{
                    padding: '9px 14px', border: '1px solid #d0d0d0',
                    fontSize: 13, fontWeight: 700, color: '#1a1a2e',
                    fontFamily: 'Montserrat, Arial, sans-serif',
                  }}>{emp.name}</td>
                  {exportSnapshot.days.map(day => {
                    const cell = emp.cells[format(day, 'yyyy-MM-dd')];
                    const isOff = cell === 'OFF';
                    return (
                      <td key={day.toString()} style={{
                        padding: '9px 14px', border: '1px solid #d0d0d0',
                        fontSize: 12, textAlign: 'center',
                        color: isOff ? '#999' : '#333',
                        fontWeight: 400,
                        fontFamily: 'Montserrat, Arial, sans-serif',
                      }}>
                        {cell}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>}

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
              <button disabled={exportSelectedIds?.length === 0 || activeEmployees.length === 0} onClick={doExportSchedule} style={{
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

