// ─── Attendance Utilities ─────────────────────────────────────────────────────
// Single source of truth for time parsing and paid-minute calculations.

import { parse, differenceInMinutes } from 'date-fns';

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
 * Returns the effective paid minutes for a given attendance record + day schedule.
 * Strips time worked BEFORE the scheduled start (early clock-in is unpaid).
 * Returns 0 for missing clock-outs or no record.
 */
export function getEffectivePaidMins(rec, daySched) {
  if (!rec || rec.missingClockOut) return 0;
  const raw = rec.paidMinutes || 0;
  if (!raw) return 0;
  if (!daySched || daySched.isOff || !daySched.in) return raw;
  const si = parseTime(daySched.in);
  const ai = parseTime(rec.inTime);
  if (!si || !ai) return raw;
  // Minutes clocked in before the scheduled start — not compensated
  const earlyMins = Math.max(differenceInMinutes(si, ai), 0);
  return Math.max(raw - earlyMins, 0);
}
