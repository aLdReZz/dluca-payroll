import { format, differenceInMinutes, startOfWeek } from 'date-fns';
import { getEmployeeMatchKey, getRateForDate } from './utils.js';
import { parseTime as parseT2, LATE_THRESHOLD_MINUTES, calcDailyPaid, getHolidayMultiplier, isPaidLeaveDay, PAID_LEAVE_MINUTES } from './attendanceUtils.js';

function calcLate(record, daySched) {
  if (!record?.inTime) return 0;
  if (!daySched || daySched.isOff || !daySched.in) return 0;
  const si = parseT2(daySched.in), ai = parseT2(record.inTime);
  if (!si || !ai) return 0;
  const diff = differenceInMinutes(ai, si);
  return diff > LATE_THRESHOLD_MINUTES ? diff : 0;
}


export function calculatePayroll({ activeEmployees, periodDays, recordMap, getWeekSchedule, otApprovals, lateForgivenKeys, scDistribution, customStart, customEnd, holidays, todayPHStr }) {
  return activeEmployees.map(emp => {
    let regMinsTotal = 0, otMinsTotal = 0, approvedOTMins = 0, pendingOTMins = 0, approvedPreOTMins = 0, approvedPostOTMins = 0, approvedRdotMins = 0, pendingRdotMins = 0;
    let lateMinsTotal = 0, appliedLateMins = 0, scTotal = 0, holidayPremium = 0, restDayPremium = 0;
    let regPay = 0, otPay = 0, basicMinsTotal = 0, basicPay = 0, rdotBasicPay = 0;
    let leaveDayCount = 0, leavePay = 0;
    const days = [];
    for (const day of periodDays) {
      const nameKey = getEmployeeMatchKey(emp);
      const ds = format(day, 'yyyy-MM-dd');
      const dn = format(day, 'EEE');
      // Paid leave: fixed 8 regular hours at that day's rate. No OT, late,
      // holiday premium or rest-day rules apply; any clock-in that day is ignored.
      if (isPaidLeaveDay(emp, ds)) {
        const dayRate = getRateForDate(emp, ds);
        const reg = PAID_LEAVE_MINUTES;
        const dayPay = (reg / 60) * dayRate;
        const sc = scDistribution.employeeShares.get(emp.id)?.daily[ds] || 0;
        regMinsTotal += reg; basicMinsTotal += reg;
        basicPay += dayPay; regPay += dayPay; scTotal += sc;
        leaveDayCount += 1; leavePay += dayPay;
        days.push({ ds, dn, date: format(day,'MMM d'), status: 'LEAVE', isOff: false, rec: recordMap.get(`${nameKey}_${ds}`) || null, paid: reg, reg, pre: 0, post: 0, preOtKey: `${nameKey}_${ds}_pre`, preOtStatus: null, postOtKey: `${nameKey}_${ds}`, postOtStatus: null, late: 0, lateKey: `${nameKey}_${ds}`, forgiven: false, appLate: 0, sc, multiplier: 1, dayHolidayType: undefined, dayRate, rdotMins: 0, rdotKey: '', rdotStatus: null, isLeave: true });
        continue;
      }
      const weekStartStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const daySched = getWeekSchedule(emp, weekStartStr)?.[dn];
      const isOff = !daySched || daySched.isOff || !daySched.in;
      const rec = recordMap.get(`${nameKey}_${ds}`);
      const { paidMins: effectivePaid, preShiftOT, postShiftOT } = calcDailyPaid(rec, daySched);
      // RDOT: employee worked on their day off
      let rdotMins = 0, rdotKey = '', rdotStatus = null;
      if (isOff && rec && rec.inTime && rec.outTime) {
        rdotMins = effectivePaid; // calcDailyPaid: login duration, minus 1hr lunch only if a break was punched
        rdotKey = `${nameKey}_${ds}_rdot`;
        rdotStatus = rdotMins > 0 ? (otApprovals[rdotKey] || 'pending') : null;
      }
      const reg = isOff && rdotMins > 0 ? (rdotStatus === 'approved' ? rdotMins : 0) : effectivePaid;
      const pre = isOff ? 0 : preShiftOT;
      const post = isOff ? 0 : postShiftOT;
      const dayRate = getRateForDate(emp, ds);
      const late = calcLate(rec, daySched);
      const preOtKey  = `${nameKey}_${ds}_pre`;
      const postOtKey = `${nameKey}_${ds}`;
      // Fallback for pre: use _pre key. Post uses existing key for backward compat.
      const preOtStatus  = pre > 0 ? (otApprovals[preOtKey] || 'pending') : null;
      const postOtStatus = post > 0 ? (otApprovals[postOtKey] || 'pending') : null;
      const lateKey = `${nameKey}_${ds}`;
      const forgiven = lateForgivenKeys.includes(lateKey);
      const sc = scDistribution.employeeShares.get(emp.id)?.daily[ds] || 0;

      // Holiday / special day multiplier
      const dayHolidayType = holidays[ds];
      const multiplier = getHolidayMultiplier(dayHolidayType, isOff);

      // Per-day earnings using that day's effective rate
      const dayBasicPay = (reg / 60) * dayRate;
      const dayPremiumAmt = dayBasicPay * (multiplier - 1);
      const dayRegPay = dayBasicPay + dayPremiumAmt;
      const dayPreOtPay = preOtStatus === 'approved' ? (pre / 60) * dayRate * 1.25 : 0;
      const dayPostOtPay = postOtStatus === 'approved' ? (post / 60) * dayRate * 1.25 : 0;
      regMinsTotal += reg;
      // Days worked on a rest day (RDOT) get their own line — everything else is "basic"
      if (isOff && reg > 0) {
        rdotBasicPay += dayBasicPay;
      } else {
        basicMinsTotal += reg;
        basicPay += dayBasicPay;
      }
      // Real declared holidays go to Holiday Premium; a plain worked rest day
      // (no holiday) is a separate Rest Day / RDOT Premium
      if (dayHolidayType) holidayPremium += dayPremiumAmt;
      else if (isOff && reg > 0) restDayPremium += dayPremiumAmt;
      const dayOT = pre + post;
      otMinsTotal += dayOT;
      if (preOtStatus === 'approved') { approvedOTMins += pre; approvedPreOTMins += pre; }
      if (postOtStatus === 'approved') { approvedOTMins += post; approvedPostOTMins += post; }
      if (preOtStatus === 'pending' && pre > 0) pendingOTMins += pre;
      if (postOtStatus === 'pending' && post > 0) pendingOTMins += post;
      if (rdotStatus === 'approved') approvedRdotMins += rdotMins;
      if (rdotStatus === 'pending' && rdotMins > 0) pendingRdotMins += rdotMins;
      lateMinsTotal += late;
      if (!forgiven) appliedLateMins += late;
      scTotal += sc;
      regPay += dayRegPay;
      otPay += dayPreOtPay + dayPostOtPay;
      const status = !rec ? (isOff ? 'OFF' : ds > todayPHStr ? '--' : 'ABSENT') : rec.missingClockOut ? 'INCOMPLETE' : isOff ? 'RDOT' : 'PRESENT';
      days.push({ ds, dn, date: format(day,'MMM d'), status, isOff, rec, paid: reg, reg, pre, post, preOtKey, preOtStatus, postOtKey, postOtStatus, late, lateKey, forgiven, appLate: forgiven ? 0 : late, sc, multiplier, dayHolidayType, dayRate, rdotMins, rdotKey, rdotStatus });
    }
    // Late deduction uses each day's rate
    const lateDed = days.reduce((s, d) => {
      if (!d.forgiven && d.appLate > 0) return s + (d.appLate / 60) * d.dayRate;
      return s;
    }, 0);
    const periodAdj = (emp.adjustments || []).filter(a => a.date >= customStart && a.date <= customEnd);
    const adjIncome = periodAdj.filter(a => a.type === 'income').reduce((s,a) => s+a.amount, 0);
    const adjDed    = periodAdj.filter(a => a.type === 'deduction').reduce((s,a) => s+a.amount, 0);
    const totalDed = lateDed + adjDed;
    const payDate = (() => {
      try {
        const end = new Date(customEnd + 'T00:00:00');
        if (end.getDate() <= 15) {
          end.setDate(20);
        } else {
          end.setMonth(end.getMonth() + 1, 5);
        }
        return end.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
      } catch { return ''; }
    })();
    return { emp, days, regMinsTotal, otMinsTotal, approvedOTMins, approvedPreOTMins, approvedPostOTMins, pendingOTMins, approvedRdotMins, pendingRdotMins, lateMinsTotal, appliedLateMins, scTotal, regPay, otPay, lateDed, adjIncome, adjDed, totalDed, periodAdj, holidayPremium, restDayPremium, basicMinsTotal, basicPay, rdotBasicPay, leaveDayCount, leavePay, netSalary: regPay + otPay + adjIncome + scTotal - totalDed, payDate };
  });
}
