import React, { useMemo } from 'react';
import { format, parse, eachDayOfInterval, getDaysInMonth, startOfMonth, endOfMonth } from 'date-fns';
import { useApp } from '../context/AppContext';
import { useUserRole } from '../context/UserRoleContext';
import { calcDailyPaid, getTodayPH } from '../lib/attendanceUtils';
import { getEmployeeDisplayName } from '../lib/utils';

export default function MyAttendance() {
  const { staffRecords, employees, loading } = useApp();
  const { employeeId } = useUserRole();

  const employee = employees.find(e => e.id === employeeId);
  const empName = employee?.name || '';

  // Build record map
  const recordMap = useMemo(() => {
    const m = new Map();
    for (const r of staffRecords) m.set(r.inDate, r);
    return m;
  }, [staffRecords]);

  // Month navigation
  const [currentMonth, setCurrentMonth] = React.useState(new Date());
  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });

  const todayStr = useMemo(() => getTodayPH(), []);

  if (loading) return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">My Attendance</div>
          <div className="page-subtitle">Loading…</div>
        </div>
      </div>
      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {[1,2,3].map(i => <div key={i} className="skeleton" style={{ height: 60, borderRadius: 'var(--radius)' }} />)}
      </div>
    </div>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">My Attendance</div>
          <div className="page-subtitle">{getEmployeeDisplayName(employee) || 'Loading...'} — {employee?.role}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-ghost"
            onClick={() => setCurrentMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
          >
            &#8592;
          </button>
          <span style={{ fontSize: 13, fontWeight: 600, minWidth: 120, textAlign: 'center' }}>
            {format(monthStart, 'MMMM yyyy')}
          </span>
          <button className="btn btn-ghost"
            onClick={() => setCurrentMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
          >
            &#8594;
          </button>
        </div>
      </div>

      <div className="page-body">
        <div className="card" style={{ overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 600 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th style={thStyle}>Date</th>
                <th style={thStyle}>Day</th>
                <th style={thStyle}>In Time</th>
                <th style={thStyle}>Out Time</th>
                <th style={thStyle}>Paid Hours</th>
                <th style={thStyle}>Status</th>
              </tr>
            </thead>
            <tbody>
              {daysInMonth.map(day => {
                const dateStr = format(day, 'yyyy-MM-dd');
                const record = recordMap.get(dateStr);
                const isToday = dateStr === todayStr;

                let status = 'OFF';
                let statusColor = 'var(--text-3)';
                if (record) {
                  if (record.missingClockOut) {
                    status = 'INCOMPLETE';
                    statusColor = 'var(--yellow)';
                  } else {
                    status = 'PRESENT';
                    statusColor = 'var(--green)';
                  }
                }

                const paidHours = record
                  ? (calcDailyPaid(record, null, false, false, []).paidMinutes / 60).toFixed(1)
                  : '—';

                return (
                  <tr key={dateStr} style={{
                    borderBottom: '1px solid var(--border)',
                    background: isToday ? 'rgba(91,156,255,0.06)' : 'transparent',
                  }}>
                    <td style={tdStyle}>
                      {format(day, 'MMM dd')}
                      {isToday && <span style={{ fontSize: 10, color: 'var(--accent)', marginLeft: 6 }}>Today</span>}
                    </td>
                    <td style={{ ...tdStyle, color: 'var(--text-2)' }}>{format(day, 'EEE')}</td>
                    <td style={tdStyle}>{record?.inTime || '—'}</td>
                    <td style={tdStyle}>{record?.outTime || (record?.missingClockOut ? '—' : '—')}</td>
                    <td style={tdStyle}>{paidHours}</td>
                    <td style={tdStyle}>
                      <span style={{
                        background: record ? `${statusColor}20` : 'rgba(255,255,255,0.05)',
                        color: statusColor,
                        padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700,
                      }}>
                        {status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {daysInMonth.length === 0 && (
            <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
              No attendance records for this month.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const thStyle = {
  textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 600,
  color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.5px',
};

const tdStyle = {
  padding: '10px 12px', fontSize: 13, color: 'var(--text)',
};
