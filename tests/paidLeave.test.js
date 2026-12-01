import test from 'node:test';
import assert from 'node:assert/strict';
import { startOfWeek } from 'date-fns';
import { buildPayrollLookups } from '../src/lib/payrollData.js';
import { calculatePayroll } from '../src/lib/payrollCalculation.js';
import { computeSCDistribution, isPaidLeaveDay, PAID_LEAVE_MINUTES } from '../src/lib/attendanceUtils.js';
import { buildPayslipBody } from '../src/lib/exportUtils.js';

const day = new Date('2026-10-05T00:00:00'); // Monday
const periodDays = [day];
const base = { id: 'e', firstName: 'Sample', rate: 60, schedule: { Mon: { in: '12:00 PM', out: '9:00 PM' } } };
const onLeave = (emp = base) => ({ ...emp, leaveDays: { '2026-10-05': 'paid' } });

function run({ emp = base, rows = [], otApprovals = {}, holidays = {}, lateForgivenKeys = [] } = {}) {
  const lookups = buildPayrollLookups(rows, '2026-10-05', '2026-10-05');
  const scDistribution = computeSCDistribution({}, periodDays, [emp], lookups.recordMap, lookups.getWeekSchedule, startOfWeek, {});
  return calculatePayroll({ activeEmployees: [emp], periodDays, ...lookups, otApprovals, holidays, lateForgivenKeys, scDistribution, customStart: '2026-10-05', customEnd: '2026-10-05', todayPHStr: '2026-10-22' })[0];
}

test('paid leave helper reads leaveDays', () => {
  assert.equal(PAID_LEAVE_MINUTES, 480);
  assert.equal(isPaidLeaveDay(onLeave(), '2026-10-05'), true);
  assert.equal(isPaidLeaveDay(onLeave(), '2026-10-06'), false);
  assert.equal(isPaidLeaveDay(base, '2026-10-05'), false);
  assert.equal(isPaidLeaveDay(null, '2026-10-05'), false);
});

test('a paid leave day with no clock-in pays a fixed 8 hours', () => {
  assert.equal(run().netSalary, 0); // without leave: absent, unpaid
  const p = run({ emp: onLeave() });
  assert.equal(p.days[0].status, 'LEAVE');
  assert.equal(p.regMinsTotal, 480);
  assert.equal(p.basicPay, 480);
  assert.equal(p.leaveDayCount, 1);
  assert.equal(p.leavePay, 480);
  assert.equal(p.netSalary, 480);
});

test('paid leave ignores clock-ins, lateness and unapproved OT that day', () => {
  const rows = [{ staff: 'Sample', inDate: '2026-10-05', inTime: '1:00 PM', outTime: '11:00 PM' }];
  const p = run({ emp: onLeave(), rows });
  assert.equal(p.lateDed, 0);
  assert.equal(p.otPay, 0);
  assert.equal(p.pendingOTMins, 0);
  assert.equal(p.netSalary, 480);
});

test('paid leave gets no holiday premium and works on a rest day', () => {
  assert.equal(run({ emp: onLeave(), holidays: { '2026-10-05': 'regular' } }).netSalary, 480);
  const restDay = onLeave({ ...base, schedule: { Mon: { isOff: true } } });
  const p = run({ emp: restDay });
  assert.equal(p.netSalary, 480);
  assert.equal(p.rdotBasicPay, 0);
  assert.equal(p.restDayPremium, 0);
});

test('paid leave uses the rate in effect on that day', () => {
  const emp = onLeave({ ...base, rateHistory: [{ effectiveDate: '2026-01-01', rate: 40 }] });
  assert.equal(run({ emp }).netSalary, 320);
});

test('payslip shows paid leave on its own line', () => {
  const p = run({ emp: onLeave() });
  const html = buildPayslipBody(p, 'Oct 5, 2026');
  assert.match(html, /Paid Leave \(1 day · 8h 0m\)<\/span><span>₱480\.00/);
  assert.match(html, /Basic Salary \(0h 0m\)<\/span><span>₱0\.00/);
});
