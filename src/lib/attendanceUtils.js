// ─── Attendance Utilities ─────────────────────────────────────────────────────
// Single source of truth for time parsing and paid-minute calculations.

import { parse, differenceInMinutes, format } from 'date-fns';

/** Returns today's date string (yyyy-MM-dd) in Philippines timezone (UTC+8). */
export function getTodayPH() {
  const phNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
  return format(phNow, 'yyyy-MM-dd');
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
 * Returns { paidMins, otMins, schedMins } where:
 *   - paidMins: regular paid minutes after all deductions
 *   - otMins:   overtime minutes (work beyond scheduled hours)
 *   - schedMins: raw schedule duration in minutes (no lunch deduction applied yet)
 */
export function calcDailyPaid(record, daySched) {
  const noHours = { paidMins: 0, otMins: 0, schedMins: 0 };

  if (!record || record.missingClockOut || !record.inTime || !record.outTime) {
    return noHours;
  }

  const clockIn  = parseTime(record.inTime);
  const clockOut = parseTime(record.outTime);
  if (!clockIn || !clockOut) return noHours;

  let loginMins = differenceInMinutes(clockOut, clockIn);
  if (loginMins < 0) loginMins += 1440;

  // No schedule or off day — paid = login minus lunch if >= 5h, no OT
  if (!daySched || daySched.isOff || !daySched.in || !daySched.out) {
    if (loginMins >= 300) loginMins -= 60;
    return { paidMins: loginMins, otMins: 0, schedMins: 0 };
  }

  const schedStart = parseTime(daySched.in);
  const schedEnd   = parseTime(daySched.out);
  if (!schedStart || !schedEnd) {
    if (loginMins >= 300) loginMins -= 60;
    return { paidMins: loginMins, otMins: 0, schedMins: 0 };
  }

  // Raw schedule duration (before lunch deduction)
  let schedMins = differenceInMinutes(schedEnd, schedStart);
  if (schedMins < 0) schedMins += 1440;

  // Early / late relative to scheduled start
  const earlyMins = Math.max(differenceInMinutes(schedStart, clockIn), 0);
  const lateMins  = Math.max(differenceInMinutes(clockIn, schedStart), 0);

  // Strip early clock-in, then deduct 1h lunch if work time >= 5h
  let workMins = Math.max(loginMins - earlyMins, 0);
  if (workMins >= 300) workMins -= 60;

  // Scheduled paid = schedule minus lunch (if schedule >= 5h)
  const schedPaid = schedMins >= 300 ? schedMins - 60 : schedMins;

  // Cap regular pay at scheduled paid minus late minutes
  const maxPaid = Math.max(schedPaid - lateMins, 0);
  const paidMins = Math.min(workMins, maxPaid);

  // OT = work beyond scheduled hours
  const otMins = Math.max(workMins - schedPaid, 0);

  return { paidMins, otMins, schedMins };
}

// ─── Service Charge Distribution ─────────────────────────────────────────────
// Computes the 60/40 ghost/employee SC split for a pay period.

const DEFAULT_GHOST_MINUTES = 1440; // 2 ghosts × 720 mins each

/**
 * @param {Object} scByDay - { 'yyyy-MM-dd': poolAmount }
 * @param {Date[]} periodDays
 * @param {Object[]} employees
 * @param {Map} recordMap - `${name}_${date}` -> staffRecord
 * @param {Function} getWeekScheduleFn
 * @param {Function} startOfWeekFn
 * @param {Object} manualMinutes - { 'yyyy-MM-dd': { 'EmpName': mins, '__ghost__': mins } }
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
      if (manualDay[emp.name] !== undefined) {
        mins = manualDay[emp.name];
      } else {
        // Automatic: use calcDailyPaid
        const weekSched = getWeekScheduleFn(emp, weekStartStr);
        const daySched = weekSched ? weekSched[dayName] : null;
        const record = recordMap.get(`${emp.name}_${ds}`);
        mins = calcDailyPaid(record, daySched).paidMins;
      }

      if (mins > 0) {
        empMins.push({ empId: emp.id, minutes: mins });
      }
    }

    // Ghost minutes
    let ghostMins = manualDay['__ghost__'] !== undefined ? manualDay['__ghost__'] : DEFAULT_GHOST_MINUTES;
    if (ghostMins < 0) ghostMins = 0;

    const teamMins = empMins.reduce((s, e) => s + e.minutes, 0);
    const totalMins = teamMins + ghostMins;
    if (totalMins <= 0) continue;

    // Split: 60% ghost share off top, 40% distributed proportionally
    const employeePool = pool * 0.4;
    const ghostBaseShare = pool * 0.6;
    const ghostProportionalShare = (ghostMins / totalMins) * employeePool;
    const ghostShare = ghostBaseShare + ghostProportionalShare;

    ghostDaily[ds] = ghostShare;

    // Distribute employee shares from the 40% pool
    for (const { empId, minutes } of empMins) {
      const share = (minutes / totalMins) * employeePool;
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
