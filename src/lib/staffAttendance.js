import { calcDailyPaid } from './attendanceUtils.js';

// Staff attendance is a read-only view of regular hours, not an OT approval.
// Match Payroll's schedule/rest-day rules without counting pending extra work.
export function getStaffRegularHours(record, daySched) {
  if (!record) return '—';
  const isRestDay = !daySched || daySched.isOff || !daySched.in;
  const regularMinutes = isRestDay ? 0 : calcDailyPaid(record, daySched).paidMins;
  return (regularMinutes / 60).toFixed(1);
}
