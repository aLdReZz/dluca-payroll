import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, addDays, addMonths, subMonths, isSameDay, isSameMonth, isWithinInterval, isBefore } from 'date-fns';
import { DATE_RANGES, getDateRange } from '../lib/utils';

// ─── Mini Calendar ────────────────────────────────────────────
export function MiniCalendar({ rangeStart, rangeEnd, onDateClick, defaultMonth }) {
  const [viewMonth, setViewMonth] = useState(defaultMonth || rangeEnd || rangeStart || new Date());

  const weeks = useMemo(() => {
    const monthStart = startOfMonth(viewMonth);
    const monthEnd = endOfMonth(viewMonth);
    const calStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const calEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
    const rows = [];
    let day = calStart;
    while (day <= calEnd) {
      const week = [];
      for (let i = 0; i < 7; i++) {
        week.push(new Date(day));
        day = addDays(day, 1);
      }
      rows.push(week);
    }
    return rows;
  }, [viewMonth]);

  const isInRange = (d) => {
    if (!rangeStart || !rangeEnd) return false;
    const s = isBefore(rangeStart, rangeEnd) ? rangeStart : rangeEnd;
    const e = isBefore(rangeStart, rangeEnd) ? rangeEnd : rangeStart;
    return isWithinInterval(d, { start: s, end: e });
  };

  return (
    <div className="mini-cal">
      <div className="mini-cal-header">
        <button className="mini-cal-nav" onClick={() => setViewMonth(m => subMonths(m, 1))}>
          <ChevronLeft size={14} />
        </button>
        <span className="mini-cal-month">{format(viewMonth, 'MMMM yyyy')}</span>
        <button className="mini-cal-nav" onClick={() => setViewMonth(m => addMonths(m, 1))}>
          <ChevronRight size={14} />
        </button>
      </div>
      <div className="mini-cal-grid">
        {['Mo','Tu','We','Th','Fr','Sa','Su'].map(d => (
          <div key={d} className="mini-cal-dow">{d}</div>
        ))}
        {weeks.flat().map((day, i) => {
          const inMonth = isSameMonth(day, viewMonth);
          const isStart = rangeStart && isSameDay(day, rangeStart);
          const isEnd = rangeEnd && isSameDay(day, rangeEnd);
          const inRange = isInRange(day);
          const isToday = isSameDay(day, new Date());
          let cls = 'mini-cal-day';
          if (!inMonth) cls += ' outside';
          if (isStart || isEnd) cls += ' selected';
          if (inRange && !isStart && !isEnd) cls += ' in-range';
          if (isToday && !isStart && !isEnd) cls += ' today';
          return (
            <button key={i} className={cls} onClick={() => onDateClick(day)}>
              {format(day, 'd')}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Date Range Picker ────────────────────────────────────────
export default function DateRangePicker({ value, customStart, customEnd, onChange, customOnly, contextDate }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos]   = useState({ top: 0, right: 0 });
  const [picking, setPicking] = useState(null); // null | 'start' | 'end'
  const [tempStart, setTempStart] = useState(null);
  const [tempEnd, setTempEnd] = useState(null);
  const [pickerKey, setPickerKey] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) { 
      if (ref.current && !ref.current.contains(e.target) && !e.target.closest('.date-range-dropdown')) { 
        setOpen(false); 
        setPicking(null); 
      } 
    }
    function handleEsc(e) {
      if (e.key === 'Escape' && open) { setOpen(false); setPicking(null); }
    }
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const { start, end } = getDateRange(value, customStart, customEnd);
  const label = DATE_RANGES.find(r => r.key === value)?.label || 'Custom';

  function selectPreset(key) {
    onChange(key, null, null);
    setOpen(false);
    setPicking(null);
  }

  function handleDateClick(day) {
    if (picking === 'start') {
      setTempStart(day);
      setPicking('end');
    } else if (picking === 'end') {
      const s = isBefore(day, tempStart) ? day : tempStart;
      const e = isBefore(day, tempStart) ? tempStart : day;
      setTempEnd(e);
      setTempStart(s);
      onChange('custom', format(s, 'yyyy-MM-dd'), format(e, 'yyyy-MM-dd'));
      setOpen(false);
      setPicking(null);
    }
  }

  const displayLabel = (value === 'custom' || customOnly) && customStart && customEnd
    ? `${format(new Date(customStart), 'MMM d')} – ${format(new Date(customEnd), 'MMM d')}`
    : label;

  function handleToggle() {
    if (!open && ref.current) {
      const r = ref.current.getBoundingClientRect();
      setPos({ top: r.bottom + 6, right: window.innerWidth - r.right });
      setPicking('start');
      setTempStart(null);
      setTempEnd(null);
      setPickerKey(k => k + 1);
    }
    setOpen(o => !o);
  }

  return (
    <div className="date-range-wrapper" ref={ref}>
      <button className="date-range-btn" onClick={handleToggle}>
        <Calendar size={14} color="var(--accent)" />
        <span className="date-range-label">{displayLabel}</span>
        <ChevronDown size={14} color="var(--text-2)" />
      </button>

      {open && createPortal(
        <div className="date-range-dropdown fade-in" style={{ position: 'fixed', top: pos.top, left: Math.max(8, window.innerWidth - pos.right - 320), right: 'auto', maxWidth: 'calc(100vw - 16px)', zIndex: 4000, overflowY: 'auto', maxHeight: '80vh' }}>
          {/* Preset list */}
          {!customOnly && (
            <div className="date-range-presets">
              {DATE_RANGES.filter(r => r.key !== 'custom').map((r, i, arr) => (
                <React.Fragment key={r.key}>
                  <button
                    className={`date-range-option ${value === r.key ? 'active' : ''}`}
                    onClick={() => selectPreset(r.key)}
                  >{r.label}</button>
                  {/* Separator after 'All Dates' */}
                  {r.key === 'all_dates' && <div className="date-range-divider" />}
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Calendar for custom pick */}
          {(picking || customOnly) && (
            <div className="date-range-calendar">
              <div className="date-range-pick-hint">
                {(!picking || picking === 'start')
                  ? 'Pick start date'
                  : 'Pick end date'}
              </div>
              <MiniCalendar
                key={pickerKey}
                rangeStart={tempStart}
                rangeEnd={tempEnd}
                onDateClick={handleDateClick}
                defaultMonth={contextDate || (customStart ? new Date(customStart + 'T00:00:00') : null)}
              />
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
