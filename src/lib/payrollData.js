import { format, parse } from 'date-fns';
// Sum once in source order, preserving each day's floating-point addition order.
export function buildDailyServiceCharge(transactions, periodDays) {
  const result = Object.fromEntries(periodDays.map(day => [format(day, 'yyyy-MM-dd'), 0]));
  for (const tx of transactions) {
    if (tx.refunded || !tx.date) continue;
    try {
      const date = format(parse(tx.date, 'd MMM yyyy', new Date()), 'yyyy-MM-dd');
      if (Object.hasOwn(result, date)) result[date] += tx.serviceAmount || 0;
    } catch { /* Match the existing behavior for invalid source dates. */ }
  }
  return result;
}

export function buildPayrollLookups(staffRecords, start, end) {
  const recordMap = new Map(), schedules = new Map();
  for (const record of staffRecords) {
    if (record.inDate >= start && record.inDate <= end) recordMap.set(`${record.staff}_${record.inDate}`, record);
    // Existing schedule lookup uses find (first match); clock records use Map (last match).
    if (record._schedKey && !schedules.has(record._schedKey)) schedules.set(record._schedKey, record);
  }
  return { recordMap, getWeekSchedule: (emp, week) => emp ? schedules.get(`__sched__${emp.id}__${week}`)?.schedule || emp.schedule || {} : {} };
}
