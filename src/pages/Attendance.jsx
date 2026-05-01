import React, { useState, useRef, useEffect } from 'react';
import Papa from 'papaparse';
import { startOfWeek, endOfWeek, eachDayOfInterval, format, parse, differenceInMinutes } from 'date-fns';
import { FileSpreadsheet, ChevronLeft, ChevronRight, CheckCircle, XCircle, AlertCircle, Edit2, ChevronDown } from 'lucide-react';
import { useApp } from '../context/AppContext';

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
                background: value === opt ? 'rgba(232,124,58,0.08)' : 'transparent',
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


export default function Attendance() {
  const { staffRecords, importStaff, employees, updateStaffRecord, updateEmployeeSchedule } = useApp();

  // ── Time slot helpers ──
  const TIME_SLOTS = (() => {
    const slots = [];
    for (let h = 9; h <= 22; h++) {
      const period = h < 12 ? 'AM' : 'PM';
      const display = h <= 12 ? h : h - 12;
      slots.push(`${display}:00 ${period}`);
    }
    return slots;
  })();

  const addHours = (timeStr, hours) => {
    if (!timeStr) return '';
    const idx = TIME_SLOTS.indexOf(timeStr);
    if (idx === -1) return '';
    const newIdx = idx + hours;
    return newIdx < TIME_SLOTS.length ? TIME_SLOTS[newIdx] : TIME_SLOTS[TIME_SLOTS.length - 1];
  };
  
  const [toast, setToast] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  // Week selection
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(new Date());
  
  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(currentDate, { weekStartsOn: 1 });
  const daysInWeek = eachDayOfInterval({ start: weekStart, end: weekEnd });

  // Modal state
  const [editingCell, setEditingCell] = useState(null);
  const [editingScheduleEmp, setEditingScheduleEmp] = useState(null);
  const [scheduleRows, setScheduleRows] = useState({});

  // View mode toggle
  const [viewMode, setViewMode] = useState('day'); // 'day' | 'employee'
  const [selectedEmp, setSelectedEmp] = useState(null);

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
        const count = importStaff(results.data);
        showToast(`Imported ${count} new staff records successfully!`, 'success');
      },
      error: (error) => {
        showToast(`Error parsing CSV: ${error.message}`, 'error');
      }
    });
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
      if (actualIn && schedIn && differenceInMinutes(actualIn, schedIn) > 5) {
        return 'var(--accent)'; // Late
      }
    }
    return 'var(--green)'; // On time
  };

  const handleSaveEdit = (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const updates = {
      inTime: formData.get('inTime'),
      outTime: formData.get('outTime'),
      missingClockOut: !formData.get('outTime')
    };
    
    // If fixing missing clockout, we might also want to recalculate paidMinutes manually
    // But for now, we just update the outTime and clear the flag
    
    const dateStr = format(editingCell.date, 'd MMM yyyy');
    updateStaffRecord(editingCell.employee.name, dateStr, updates);
    setEditingCell(null);
  };

  const openScheduleModal = (emp) => {
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const initial = {};
    DAYS.forEach(day => {
      const s = emp.schedule?.[day];
      initial[day] = { in: s?.in || '', out: s?.out || '' };
    });
    setScheduleRows(initial);
    setEditingScheduleEmp(emp);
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
    updateEmployeeSchedule(editingScheduleEmp.id, newSchedule);
    setEditingScheduleEmp(null);
  };

  return (
    <div className="fade-in">
      {toast && <Toast message={toast.msg} type={toast.type} />}

      {/* ── Page Header ── */}
      <div className="page-header" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div className="page-title">Attendance</div>
          <div className="page-subtitle" style={{ display: 'none' }} className="desktop-only page-subtitle">Staff schedules &amp; clock-in tracking</div>
        </div>
        {/* Week navigator — always visible in header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="btn-icon" onClick={() => setCurrentDate(d => { const n = new Date(d); n.setDate(n.getDate()-7); return n; })}><ChevronLeft size={18}/></button>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', whiteSpace: 'nowrap' }}>
            {format(weekStart,'MMM d')} – {format(weekEnd,'MMM d, yyyy')}
          </span>
          <button className="btn-icon" onClick={() => setCurrentDate(d => { const n = new Date(d); n.setDate(n.getDate()+7); return n; })}><ChevronRight size={18}/></button>
        </div>
      </div>

      <div className="page-body">

        {/* ── Upload strip ── */}
        <div
          className="card"
          style={{
            marginBottom: 14, padding: '12px 16px',
            border: isDragging ? '2px dashed var(--accent)' : '1px dashed var(--border)',
            display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 12,
            cursor: 'pointer', background: isDragging ? 'rgba(232,124,58,0.06)' : 'var(--surface)',
            transition: 'all 0.2s',
          }}
          onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <input type="file" accept=".csv" style={{ display: 'none' }} ref={fileInputRef} onChange={e => handleFileUpload(e.target.files[0])} />
          <FileSpreadsheet size={22} color="var(--accent)" style={{ flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>Upload Staff CSV</div>
            <div style={{ fontSize: 11, color: 'var(--text-3)' }}>Drag &amp; drop or click to upload Utak Staff Details CSV</div>
          </div>
        </div>

        {/* ── View Toggle ── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14, background: 'var(--surface)', borderRadius: 'var(--radius)', padding: 4, width: 'fit-content' }}>
          {[['day', 'Day View'], ['employee', 'Employee View']].map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              style={{
                padding: '7px 18px', borderRadius: 8, border: 'none',
                background: viewMode === mode ? 'var(--accent)' : 'transparent',
                color: viewMode === mode ? '#fff' : 'var(--text-3)',
                fontSize: 12, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s',
              }}
            >{label}</button>
          ))}
        </div>

        {/* ─────────────── MOBILE VIEW ─────────────── */}
        <div className="attendance-mobile">
          {viewMode === 'day' && (
            <>
              {/* Day tab selector */}
              <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 12 }}>
                {daysInWeek.map(day => {
                  const isActive = format(day, 'yyyy-MM-dd') === format(selectedDay, 'yyyy-MM-dd');
                  return (
                    <button key={day.toString()} onClick={() => setSelectedDay(day)} style={{
                      flexShrink: 0, width: 44, padding: '6px 0', borderRadius: 10,
                      border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                      background: isActive ? 'var(--accent)' : 'var(--surface)',
                      color: isActive ? '#fff' : 'var(--text-2)',
                      fontSize: 11, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
                    }}>
                      <span style={{ fontSize: 9, opacity: 0.8 }}>{format(day, 'EEE').toUpperCase()}</span>
                      <span style={{ fontSize: 15 }}>{format(day, 'd')}</span>
                    </button>
                  );
                })}
          </div>

          {/* Employee cards for selected day */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {employees.map(emp => {
              const dateStr = format(selectedDay, 'yyyy-MM-dd');
              const dayName = format(selectedDay, 'EEE');
              const daySched = emp.schedule?.[dayName] || null;
              const record = staffRecords.find(r => r.staff === emp.name && r.inDate === dateStr);
              const isOff = daySched?.isOff || (!daySched?.in);
              const color = getStatusTextColor(record, daySched);

              return (
                <div key={emp.id} className="card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12 }}>
                  {/* Avatar */}
                  <div style={{
                    width: 40, height: 40, borderRadius: '50%', flexShrink: 0,
                    background: 'rgba(232,124,58,0.12)', border: '1.5px solid rgba(232,124,58,0.3)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 16, fontWeight: 700, color: 'var(--accent)',
                  }}>{emp.name[0]}</div>

                  {/* Name */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)' }}>{emp.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>{emp.role}</div>
                  </div>

                  {/* Times */}
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    {isOff ? (
                      <span style={{ padding: '3px 10px', background: 'rgba(255,255,255,0.05)', borderRadius: 20, fontSize: 11, fontWeight: 700, color: 'var(--text-3)' }}>OFF</span>
                    ) : (
                      <>
                        <div style={{ fontSize: 12, fontWeight: 700, color: record ? color : 'var(--text-3)', lineHeight: 1.5 }}>
                          {record
                            ? (record.missingClockOut ? `${record.inTime} – ???` : `${record.inTime} – ${record.outTime}`)
                            : 'No Data'}
                        </div>
                        {daySched?.in && (
                          <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 2 }}>
                            Sched: {daySched.in} – {daySched.out}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Edit button */}
                  <button className="btn-icon" style={{ flexShrink: 0 }} onClick={() => openScheduleModal(emp)}>
                    <Edit2 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
          </>
          )}
        </div>

        {/* ═══ EMPLOYEE VIEW (mobile) ═══ */}
        {viewMode === 'employee' && (
          <div className="attendance-mobile">
              {/* Employee selector row */}
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 6, marginBottom: 14 }}>
                {employees.map(emp => {
                  const isActive = selectedEmp?.id === emp.id;
                  return (
                    <button key={emp.id} onClick={() => setSelectedEmp(emp)} style={{
                      flexShrink: 0, padding: '8px 14px', borderRadius: 20,
                      border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                      background: isActive ? 'var(--accent)' : 'var(--surface)',
                      color: isActive ? '#fff' : 'var(--text-2)',
                      fontSize: 12, fontWeight: 700, cursor: 'pointer', transition: 'all 0.15s',
                      display: 'flex', alignItems: 'center', gap: 8,
                    }}>
                      <span style={{
                        width: 24, height: 24, borderRadius: '50%', flexShrink: 0,
                        background: isActive ? 'rgba(255,255,255,0.2)' : 'rgba(232,124,58,0.15)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 11, fontWeight: 800, color: isActive ? '#fff' : 'var(--accent)',
                      }}>{emp.name[0]}</span>
                      {emp.name}
                    </button>
                  );
                })}
              </div>

              {/* Week breakdown for selected employee */}
              {selectedEmp ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {/* Employee header */}
                  <div className="card" style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
                    <div style={{
                      width: 44, height: 44, borderRadius: '50%', flexShrink: 0,
                      background: 'rgba(232,124,58,0.15)', border: '2px solid var(--accent)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 18, fontWeight: 800, color: 'var(--accent)',
                    }}>{selectedEmp.name[0]}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-1)' }}>{selectedEmp.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{selectedEmp.role}</div>
                    </div>
                    <button className="btn-ghost btn-sm" style={{ fontSize: 11 }} onClick={() => openScheduleModal(selectedEmp)}>
                      <Edit2 size={11} style={{ marginRight: 4 }} /> Edit Schedule
                    </button>
                  </div>

                  {/* Day-by-day breakdown */}
                  {daysInWeek.map(day => {
                    const dateStr = format(day, 'yyyy-MM-dd');
                    const dayName = format(day, 'EEE');
                    const daySched = selectedEmp.schedule?.[dayName] || null;
                    const record = staffRecords.find(r => r.staff === selectedEmp.name && r.inDate === dateStr);
                    const isOff = daySched?.isOff || !daySched?.in;
                    const color = getStatusTextColor(record, daySched);

                    return (
                      <div key={day.toString()} className="card" style={{
                        padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 14,
                        borderLeft: `3px solid ${isOff ? 'var(--border)' : record ? color : 'var(--border)'}`,
                      }}>
                        {/* Day label */}
                        <div style={{ textAlign: 'center', minWidth: 38, flexShrink: 0 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase' }}>{format(day, 'EEE')}</div>
                          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-1)', lineHeight: 1.2 }}>{format(day, 'd')}</div>
                        </div>

                        {/* Divider */}
                        <div style={{ width: 1, alignSelf: 'stretch', background: 'var(--border)' }} />

                        {/* Attendance */}
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>Attendance</div>
                          {isOff && !record ? (
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)' }}>—</span>
                          ) : record?.missingClockOut ? (
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--red)' }}>⚠ Missing Clock-out</div>
                          ) : record ? (
                            <div style={{ fontSize: 12, fontWeight: 700, color }}>{record.inTime} – {record.outTime}</div>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>No Data</span>
                          )}
                        </div>

                        {/* Schedule */}
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>Schedule</div>
                          {isOff ? (
                            <span style={{ padding: '2px 8px', background: 'rgba(255,255,255,0.05)', borderRadius: 12, fontSize: 10, fontWeight: 700, color: 'var(--text-3)' }}>OFF</span>
                          ) : (
                            <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
                              {daySched?.in} – {daySched?.out}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
                  Select an employee above to view their week
                </div>
              )}
            </div>
          )}

        {/* ─────────────── DESKTOP TABLE ─────────────── */}
        <div className="card full attendance-desktop" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 160, position: 'sticky', left: 0, background: 'var(--surface)', zIndex: 1 }}>
                    Employee
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 6, fontSize: 9, fontWeight: 600, letterSpacing: '0.04em' }}>
                      <span style={{ color: 'var(--green)' }}>▲ Attendance</span>
                      <span style={{ color: 'var(--text-3)' }}>▼ Schedule</span>
                    </div>
                  </th>
                  {daysInWeek.map(day => (
                    <th key={day.toString()} style={{ textAlign: 'center', minWidth: 90 }}>
                      <div style={{ fontSize: 10, color: 'var(--text-2)' }}>{format(day, 'EEE')}</div>
                      <div style={{ fontSize: 14, color: 'var(--text-1)', marginTop: 2 }}>{format(day, 'd')}</div>
                    </th>
                  ))}
                  <th style={{ textAlign: 'center', width: 64 }}>Hrs</th>
                </tr>
              </thead>
              <tbody>
                {employees.map(emp => {
                  let weeklyPaidMins = 0;
                  return (
                    <tr key={emp.id}>
                      <td style={{ position: 'sticky', left: 0, background: 'var(--surface)', zIndex: 1, borderRight: '1px solid var(--border)' }}>
                        <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-1)' }}>{emp.name}</div>
                        <button className="btn-ghost btn-sm" style={{ marginTop: 5, padding: '3px 7px', fontSize: 10 }} onClick={() => openScheduleModal(emp)}>
                          <Edit2 size={9} style={{ marginRight: 3 }} /> Edit Sched
                        </button>
                      </td>
                      {daysInWeek.map(day => {
                        const dateStr = format(day, 'yyyy-MM-dd');
                        const dayName = format(day, 'EEE');
                        const daySched = emp.schedule ? emp.schedule[dayName] : null;
                        const record = staffRecords.find(r => r.staff === emp.name && r.inDate === dateStr);
                        if (record) weeklyPaidMins += (record.paidMinutes || 0);

                        return (
                          <td key={day.toString()} style={{ padding: '6px 4px', borderRight: '1px solid rgba(255,255,255,0.03)', verticalAlign: 'top' }}>
                            <div 
                              onClick={() => setEditingCell({ employee: emp, date: day, record })}
                              style={{
                                minHeight: 76,
                                cursor: 'pointer',
                                transition: 'all 0.15s',
                                borderRadius: 'var(--radius-sm)',
                                overflow: 'hidden',
                              }}
                              className="attendance-cell"
                            >
                              {/* ── Top row: Actual Attendance ── */}
                              <div style={{
                                padding: '6px 8px',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 1,
                                minHeight: 36,
                                justifyContent: 'center',
                              }}>
                                {!record ? (
                                  daySched && daySched.isOff ? (
                                    <span style={{ fontSize: 9, color: 'var(--text-3)', letterSpacing: '0.04em' }}>—</span>
                                  ) : (
                                    record?.missingClockOut ? (
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 10, color: 'var(--red)', fontWeight: 600 }}>
                                        <AlertCircle size={10} /> Missing Out
                                      </div>
                                    ) : (
                                      <span style={{ fontSize: 9, color: 'var(--text-3)' }}>No Data</span>
                                    )
                                  )
                                ) : record.missingClockOut ? (
                                  <>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 10, color: 'var(--red)', fontWeight: 600 }}>
                                      <AlertCircle size={10} /> Missing Out
                                    </div>
                                    <div style={{ fontSize: 10, color: 'var(--red)', opacity: 0.8 }}>{record.inTime}</div>
                                  </>
                                ) : (
                                  <div style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    color: getStatusTextColor(record, daySched),
                                    textAlign: 'center',
                                    lineHeight: 1.4,
                                  }}>
                                    {record.inTime}<br />
                                    <span style={{ fontWeight: 500 }}>{record.outTime}</span>
                                  </div>
                                )}
                              </div>

                              {/* ── Divider ── */}
                              <div style={{ height: 1, background: 'rgba(255,255,255,0.05)', margin: '0 6px' }} />

                              {/* ── Bottom row: Schedule ── */}
                              <div style={{
                                padding: '5px 8px',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 1,
                                minHeight: 32,
                                justifyContent: 'center',
                              }}>
                                {daySched && daySched.isOff ? (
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
                                  <div style={{ fontSize: 9.5, color: 'var(--text-3)', textAlign: 'center', lineHeight: 1.4 }}>
                                    {daySched ? daySched.in : '10:00 AM'}<br />
                                    <span>{daySched ? daySched.out : '07:00 PM'}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        );
                      })}
                      
                      <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--accent)' }}>
                        {(weeklyPaidMins / 60).toFixed(1)}h
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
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
                <span style={{ color: 'var(--text-1)', fontWeight: 600 }}>{editingCell.employee.name}</span> on {format(editingCell.date, 'EEEE, MMM d, yyyy')}
              </div>
            </div>

            <form onSubmit={handleSaveEdit}>
              <div className="input-group" style={{ marginBottom: 16 }}>
                <label className="input-label">Clock In Time</label>
                <input 
                  type="text" 
                  name="inTime"
                  className="input" 
                  defaultValue={editingCell.record?.inTime || ''}
                  placeholder="e.g. 10:45 AM"
                />
              </div>

              <div className="input-group" style={{ marginBottom: 24 }}>
                <label className="input-label">Clock Out Time</label>
                <input 
                  type="text" 
                  name="outTime"
                  className="input" 
                  defaultValue={editingCell.record?.outTime || ''}
                  placeholder="e.g. 8:05 PM"
                />
              </div>

              <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingCell(null)}>Cancel</button>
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
                  Edit Schedule
                </div>
                <div style={{ fontSize: 13, color: 'var(--accent)', fontWeight: 600, marginTop: 2 }}>
                  {editingScheduleEmp.name} · {editingScheduleEmp.role}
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
                display: 'grid', gridTemplateColumns: '44px 1fr 1fr',
                gap: '0 10px', fontSize: 10, fontWeight: 700,
                color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em',
                paddingBottom: 8, borderBottom: '1px solid var(--border)', marginBottom: 8,
                textAlign: 'center',
              }}>
                <div style={{ textAlign: 'left' }}>Day</div>
                <div>In Time</div>
                <div>Out Time</div>
              </div>

              {/* Day rows */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 24 }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => {
                  const row = scheduleRows[day] || { in: '', out: '' };
                  const hasIn = !!row.in;
                  return (
                    <div key={day} style={{
                      display: 'grid', gridTemplateColumns: '44px 1fr 1fr',
                      gap: '0 10px', alignItems: 'center',
                      padding: '6px 10px', borderRadius: 'var(--radius)',
                      background: hasIn ? 'rgba(232,124,58,0.05)' : 'var(--surface)',
                      border: `1px solid ${hasIn ? 'rgba(232,124,58,0.2)' : 'var(--border)'}`,
                      transition: 'all 0.2s',
                    }}>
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
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setEditingScheduleEmp(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Schedule</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

