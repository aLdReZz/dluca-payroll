import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, addDays, addMonths, subMonths, isSameDay, isSameMonth, isWithinInterval, isBefore } from 'date-fns';
import { DATE_RANGES, getDateRange } from '../lib/utils';

// ─── Mini Calendar ────────────────────────────────────────────
function MiniCalendar({ rangeStart, rangeEnd, onDateClick }) {
  const [viewMonth, setViewMonth] = useState(rangeEnd || rangeStart || new Date());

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
export default function DateRangePicker({ value, customStart, customEnd, onChange }) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(null); // null | 'start' | 'end'
  const [tempStart, setTempStart] = useState(null);
  const [tempEnd, setTempEnd] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) { setOpen(false); setPicking(null); } }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const { start, end } = getDateRange(value, customStart, customEnd);
  const label = DATE_RANGES.find(r => r.key === value)?.label || 'Custom';

  function selectPreset(key) {
    onChange(key, null, null);
    setOpen(false);
    setPicking(null);
  }

  function startCustomPick() {
    setPicking('start');
    setTempStart(null);
    setTempEnd(null);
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

  const displayLabel = value === 'custom' && customStart && customEnd
    ? `${format(new Date(customStart), 'MMM d')} – ${format(new Date(customEnd), 'MMM d, yyyy')}`
    : `${label}  ${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;

  return (
    <div className="date-range-wrapper" ref={ref}>
      <button className="date-range-btn" onClick={() => setOpen(o => !o)}>
        <Calendar size={14} color="var(--accent)" />
        <span className="date-range-label">{displayLabel}</span>
        <ChevronDown size={14} color="var(--text-2)" />
      </button>

      {open && (
        <div className="date-range-dropdown fade-in">
          {/* Preset list */}
          <div className="date-range-presets">
            {DATE_RANGES.filter(r => r.key !== 'custom').map(r => (
              <button
                key={r.key}
                className={`date-range-option ${value === r.key ? 'active' : ''}`}
                onClick={() => selectPreset(r.key)}
              >{r.label}</button>
            ))}
            <div className="date-range-divider" />
            <button
              className={`date-range-option ${picking ? 'active' : ''}`}
              onClick={startCustomPick}
            >
              Custom Range…
            </button>
          </div>

          {/* Calendar for custom pick */}
          {picking && (
            <div className="date-range-calendar">
              <div className="date-range-pick-hint">
                {picking === 'start'
                  ? '← Pick start date'
                  : '← Now pick end date'}
              </div>
              <MiniCalendar
                rangeStart={tempStart}
                rangeEnd={tempEnd}
                onDateClick={handleDateClick}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
