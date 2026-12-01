// ─── Attendance Utilities ─────────────────────────────────────────────────────
// Single source of truth for time parsing and paid-minute calculations.

import { parse, differenceInMinutes, format } from 'date-fns';
import { getEmployeeMatchKey } from './utils.js';

/** Returns today's date string (yyyy-MM-dd) in Philippines timezone (UTC+8). */
export function getTodayPH() {
  const phNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
  return format(phNow, 'yyyy-MM-dd');
}

/** A paid-leave day pays this many regular minutes (fixed 8 hours). */
export const PAID_LEAVE_MINUTES = 480;

/** True when the admin marked `dateStr` (yyyy-MM-dd) as paid leave for this employee. */
export function isPaidLeaveDay(emp, dateStr) {
  return !!emp?.leaveDays?.[dateStr];
}

/** Minutes of lateness before a deduction is applied (grace period). */
export const LATE_THRESHOLD_MINUTES = 0;

/**
 * Parses a 12-hour time string ("10:30 AM") into a Date object.
 * Returns null if the string is invalid.
 */
export function parseTime(t) {
  if (!t) return null;
  try {
    const d = parse(t, 'h:mm a', new Date());
    return isNaN(d.getTime()) ? null : d;
  } catch { return null; }
}

/**
 * Calculates daily paid minutes and OT minutes from raw attendance record + schedule.
 * This is the single source of truth used by both Attendance (Employee Profile)
 * and Payroll pages.  All deductions (early clock-in stripping, late penalty,
 * lunch break) are applied consistently.
 *
 * Returns { paidMins, preShiftOT, postShiftOT, schedMins } where:
 *   - paidMins:    regular paid minutes after all deductions
 *   - preShiftOT:  overtime minutes before scheduled start (early clock-in)
 *   - postShiftOT: overtime minutes after scheduled end
 *   - schedMins:   raw schedule duration in minutes (no lunch deduction applied yet)
 */
export function calcDailyPaid(record, daySched) {
  const noHours = { paidMins: 0, preShiftOT: 0, postShiftOT: 0, schedMins: 0 };

  if (!record || record.missingClockOut || !record.inTime || !record.outTime) {
    return noHours;
  }

  const clockIn  = parseTime(record.inTime);
  const clockOut = parseTime(record.outTime);
  if (!clockIn || !clockOut) return noHours;

  let loginMins = differenceInMinutes(clockOut, clockIn);
  if (loginMins < 0) loginMins += 1440;

  // No schedule or off day (RDOT) — paid = full login duration, no OT split.
  // Lunch is only deducted if the employee actually punched a break — rest-day
  // shifts often skip lunch entirely, so we never assume one like scheduled
  // days do.
  if (!daySched || daySched.isOff || !daySched.in || !daySched.out) {
    const tookBreak = !!(record.breakInTime && record.breakOutTime);
    if (tookBreak) loginMins = Math.max(loginMins - 60, 0);
    return { paidMins: loginMins, preShiftOT: 0, postShiftOT: 0, schedMins: 0 };
  }

  const schedStart = parseTime(daySched.in);
  const schedEnd   = parseTime(daySched.out);
  if (!schedStart || !schedEnd) {
    if (loginMins >= 300) loginMins -= 60;
    return { paidMins: loginMins, preShiftOT: 0, postShiftOT: 0, schedMins: 0 };
  }

  // Raw schedule duration (before lunch deduction)
  let schedMins = differenceInMinutes(schedEnd, schedStart);
  if (schedMins < 0) schedMins += 1440;

  // Early / late relative to scheduled start
  const earlyMins = Math.max(differenceInMinutes(schedStart, clockIn), 0);
  const lateMins  = Math.max(differenceInMinutes(clockIn, schedStart), 0);

  // Keep ALL logged time (don't strip early clock-in), deduct 1h lunch if >= 5h
  let workMins = loginMins;
  if (workMins >= 300) workMins -= 60;

  // Scheduled paid = schedule minus lunch (if schedule >= 5h)
  const schedPaid = schedMins >= 300 ? schedMins - 60 : schedMins;

  // Pre-shift OT = early clock-in minutes
  const preShiftOT = earlyMins;

  // Cap regular pay at scheduled paid minus late minutes
  const maxPaid = Math.max(schedPaid - lateMins, 0);
  const paidMins = Math.min(workMins - preShiftOT, maxPaid);

  // Post-shift OT = work beyond scheduled hours. Late arrival must NOT reduce
  // OT — any time clocked out past the scheduled end counts fully as OT. The
  // late minutes are still deducted from regular paid hours via maxPaid above;
  // adding lateMins back here keeps that deduction from shrinking the OT.
  const postShiftOT = Math.max(workMins - preShiftOT - schedPaid + lateMins, 0);

  return { paidMins, preShiftOT, postShiftOT, schedMins };
}

// ─── Holiday / Special Day Multipliers ──────────────────────────────────────
// Philippine labor law pay multipliers based on day type and rest day status.
//
//   Normal working day              1.0x
//   Rest day                        1.3x
//   Special non-working holiday     1.3x
//   Special holiday + rest day      1.5x
//   Regular holiday                 2.0x
//   Regular holiday + rest day      2.6x

export function getHolidayMultiplier(holidayType, isRestDay) {
  if (holidayType === 'regular') return isRestDay ? 2.6 : 2.0;
  if (holidayType === 'special') return isRestDay ? 1.5 : 1.3;
  if (isRestDay) return 1.3;
  return 1.0;
}

export function getDayTypeLabel(holidayType, isRestDay) {
  if (holidayType === 'regular') return isRestDay ? 'Regular Holiday + Rest Day' : 'Regular Holiday';
  if (holidayType === 'special') return isRestDay ? 'Special Holiday + Rest Day' : 'Special Holiday';
  if (isRestDay) return 'Rest Day';
  return null;
}

// ─── Service Charge Distribution ─────────────────────────────────────────────
// Flat 60/40 split: ghost gets exactly 60%, employees split 40% proportionally.

/**
 * @param {Object} scByDay - { 'yyyy-MM-dd': poolAmount }
 * @param {Date[]} periodDays
 * @param {Object[]} employees
 * @param {Map} recordMap - `${name}_${date}` -> staffRecord
 * @param {Function} getWeekScheduleFn
 * @param {Function} startOfWeekFn
 * @param {Object} manualMinutes - { 'yyyy-MM-dd': { 'EmpName': mins } }
 * @returns {{ employeeShares: Map, ghostTotals: { perDay: Object, total: number } }}
 */
export function computeSCDistribution(scByDay, periodDays, employees, recordMap, getWeekScheduleFn, startOfWeekFn, manualMinutes) {
  const employeeShares = new Map();
  const ghostDaily = {};

  // Init employee shares
  for (const emp of employees) {
    employeeShares.set(emp.id, { daily: {}, total: 0 });
  }

  for (const day of periodDays) {
    const ds = format(day, 'yyyy-MM-dd');
    const pool = scByDay[ds] || 0;
    if (pool <= 0) continue;

    const dayName = format(day, 'EEE');
    const weekStartStr = format(startOfWeekFn(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');

    // Gather eligible employee minutes for this day
    const empMins = []; // { empId, name, minutes }

    const manualDay = manualMinutes[ds] || {};

    for (const emp of employees) {
      // Skip if SC disabled on profile
      if (emp.scEnabled === false) continue;
      // Skip if before SC start date
      if (emp.scStartDate && ds < emp.scStartDate) continue;

      let mins = 0;

      // Manual CSV overrides automatic calculation
      const empKey = getEmployeeMatchKey(emp);
      if (manualDay[empKey] !== undefined) {
        mins = manualDay[empKey];
      } else {
        // Automatic: use calcDailyPaid
        const weekSched = getWeekScheduleFn(emp, weekStartStr);
        const daySched = weekSched ? weekSched[dayName] : null;
        const record = recordMap.get(`${empKey}_${ds}`);
        mins = calcDailyPaid(record, daySched).paidMins;
      }

      if (mins > 0) {
        empMins.push({ empId: emp.id, minutes: mins });
      }
    }

    const teamMins = empMins.reduce((s, e) => s + e.minutes, 0);
    if (teamMins <= 0) continue;

    // Flat 60/40: ghost gets exactly 60%, employees split 40%
    const ghostShare    = pool * 0.6;
    const employeePool  = pool * 0.4;

    ghostDaily[ds] = ghostShare;

    // Distribute employee shares proportionally
    for (const { empId, minutes } of empMins) {
      const share = (minutes / teamMins) * employeePool;
      const entry = employeeShares.get(empId);
      entry.daily[ds] = share;
      entry.total += share;
    }
  }

  // Ghost totals
  let ghostTotal = 0;
  for (const ds of Object.keys(ghostDaily)) {
    ghostTotal += ghostDaily[ds];
  }

  return {
    employeeShares,
    ghostTotals: {
      perDay: ghostDaily,
      total: ghostTotal,
    },
  };
}
