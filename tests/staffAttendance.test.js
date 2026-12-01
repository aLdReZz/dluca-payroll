import test from 'node:test';
import assert from 'node:assert/strict';
import { getStaffRegularHours } from '../src/lib/staffAttendance.js';
import { calcDailyPaid } from '../src/lib/attendanceUtils.js';

const schedule = { in: '12:00 PM', out: '9:00 PM' };
const shift = { inDate: '2026-10-20', outDate: '2026-10-20', inTime: '12:00 PM', outTime: '9:00 PM' };

test('staff regular paid hours match Payroll for a scheduled nine-hour shift', () => {
  assert.equal(calcDailyPaid(shift, schedule).paidMins, 480);
  assert.equal(getStaffRegularHours(shift, schedule), '8.0');
});
test('staff view does not include early or late overtime in regular paid hours', () => {
  const extra = { ...shift, inTime: '11:30 AM', outTime: '10:00 PM' };
  const calculated = calcDailyPaid(extra, schedule);
  assert.equal(calculated.preShiftOT, 30);
  assert.equal(calculated.postShiftOT, 60);
  assert.equal(getStaffRegularHours(extra, schedule), '8.0');
});
test('late arrivals and shortened weekly schedules use Payroll regular minutes', () => {
  assert.equal(getStaffRegularHours({ ...shift, inTime: '12:30 PM' }, schedule), '7.5');
  assert.equal(getStaffRegularHours(shift, { in: '12:00 PM', out: '5:00 PM' }), '4.0');
});
test('overnight schedules produce finite regular hours', () => {
  assert.equal(getStaffRegularHours({ ...shift, inTime: '6:00 PM', outTime: '3:00 AM', outDate: '2026-10-21' }, { in: '6:00 PM', out: '3:00 AM' }), '8.0');
});
test('rest-day or unscheduled work is not displayed as ordinary paid hours', () => {
  assert.equal(getStaffRegularHours(shift, { isOff: true }), '0.0');
  assert.equal(getStaffRegularHours(shift, undefined), '0.0');
});
test('missing or invalid clock-outs never show NaN or invent paid hours', () => {
  assert.equal(getStaffRegularHours(null, schedule), '—');
  assert.equal(getStaffRegularHours({ ...shift, outTime: '', missingClockOut: true }, schedule), '0.0');
  assert.equal(getStaffRegularHours({ ...shift, inTime: 'invalid' }, schedule), '0.0');
});
