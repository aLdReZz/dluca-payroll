import React, { useState, useRef, useEffect } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';
import { format } from 'date-fns';
import { DATE_RANGES, getDateRange } from '../lib/utils';

export default function DateRangePicker({ value, customStart, customEnd, onChange }) {
  const [open, setOpen] = useState(false);
  const [localStart, setLocalStart] = useState(customStart || '');
  const [localEnd, setLocalEnd] = useState(customEnd || '');
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const { start, end } = getDateRange(value, customStart, customEnd);
  const label = DATE_RANGES.find(r => r.key === value)?.label || 'Select Range';

  function selectPreset(key) {
    if (key !== 'custom') { onChange(key, null, null); setOpen(false); }
    else { onChange('custom', localStart, localEnd); }
  }

  function applyCustom() {
    onChange('custom', localStart, localEnd);
    setOpen(false);
  }

  return (
    <div className="date-range-wrapper" ref={ref}>
      <button className="date-range-btn" onClick={() => setOpen(o => !o)}>
        <Calendar size={14} color="var(--accent)" />
        <span>{label}</span>
        {value !== 'custom' && (
          <span style={{ color: 'var(--text-2)', fontSize: 12 }}>
            {format(start, 'MMM d')} – {format(end, 'MMM d, yyyy')}
          </span>
        )}
        {value === 'custom' && customStart && customEnd && (
          <span style={{ color: 'var(--text-2)', fontSize: 12 }}>
            {format(new Date(customStart), 'MMM d')} – {format(new Date(customEnd), 'MMM d, yyyy')}
          </span>
        )}
        <ChevronDown size={14} color="var(--text-2)" />
      </button>

      {open && (
        <div className="date-range-dropdown fade-in">
          {DATE_RANGES.filter(r => r.key !== 'custom').map(r => (
            <button
              key={r.key}
              className={`date-range-option ${value === r.key ? 'active' : ''}`}
              onClick={() => selectPreset(r.key)}
            >{r.label}</button>
          ))}
          <div className="date-range-divider" />
          <div className="custom-date-inputs">
            <div>
              <label className="input-label">From</label>
              <input type="date" value={localStart}
                onChange={e => setLocalStart(e.target.value)} />
            </div>
            <div>
              <label className="input-label">To</label>
              <input type="date" value={localEnd}
                onChange={e => setLocalEnd(e.target.value)} />
            </div>
            <button className="btn btn-primary btn-sm" onClick={applyCustom}
              disabled={!localStart || !localEnd}>
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
