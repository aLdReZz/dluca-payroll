import React, { useState, useMemo } from 'react';
import { format, startOfWeek, eachDayOfInterval, startOfMonth, endOfMonth } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useUserRole } from '../context/UserRoleContext';
import { getEmployeeDisplayName, getEmployeeMatchKey } from '../lib/utils';
import { calcDailyPaid, parseTime, LATE_THRESHOLD_MINUTES, getTodayPH, getHolidayMultiplier, isPaidLeaveDay, PAID_LEAVE_MINUTES } from '../lib/attendanceUtils';
import { peso } from '../lib/utils';
import PayslipModal from '../components/PayslipModal';

function calcLate(record, daySched) {
  if (!record?.inTime) return 0;
  if (!daySched || daySched.isOff || !daySched.in) return 0;
  const si = parseTime(daySched.in);
  const ai = parseTime(record.inTime);
  if (!si || !ai) return 0;
  const diff = ai - si;
  return diff > LATE_THRESHOLD_MINUTES ? diff : 0;
}

export default function MyPayslips() {
  const { employees, staffRecords, otApprovals, lateForgivenKeys, holidays, getWeekSchedule, loading } = useApp();
  const { employeeId } = useUserRole();

  const employee = employees.find(e => e.id === employeeId);
  const [payslipModal, setPayslipModal] = useState(null);

  const [currentMonth, setCurrentMonth] = useState(new Date());
  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const periodDays = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const periodLabel = format(monthStart, 'MMMM yyyy');

  const todayPHStr = useMemo(() => getTodayPH(), []);

  const ep = useMemo(() => {
    if (!employee) return null;

    let regMinsTotal = 0, weightedRegMins = 0, otMinsTotal = 0, approvedOTMins = 0, pendingOTMins = 0;
    let lateMinsTotal = 0, appliedLateMins = 0;
    let basicMinsTotal = 0, basicPay = 0, rdotBasicPay = 0, holidayPremium = 0, restDayPremium = 0;
    let leaveDayCount = 0, leavePay = 0;
    const days = [];

    for (const day of periodDays) {
      const ds = format(day, 'yyyy-MM-dd');
      const dn = format(day, 'EEE');
      if (isPaidLeaveDay(employee, ds)) {
        // Paid leave: fixed 8 regular hours, same as the Payroll page.
        const reg = PAID_LEAVE_MINUTES;
        const dayPay = (reg / 60) * (employee.rate || 0);
        regMinsTotal += reg; weightedRegMins += reg; basicMinsTotal += reg; basicPay += dayPay;
        leaveDayCount += 1; leavePay += dayPay;
        days.push({ ds, dn, date: format(day, 'MMM d'), status: 'LEAVE', isOff: false, rec: null, paid: reg, reg, pre: 0, post: 0, preOtKey: '', preOtStatus: null, postOtKey: '', postOtStatus: null, late: 0, lateKey: '', forgiven: false, appLate: 0, sc: 0, multiplier: 1, dayHolidayType: undefined, rdotMins: 0, rdotKey: '', rdotStatus: null });
        continue;
      }
      const weekStartStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const daySched = getWeekSchedule(employee, weekStartStr)?.[dn];
      const isOff = !daySched || daySched.isOff || !daySched.in;

      const empKey = getEmployeeMatchKey(employee);
      const rec = staffRecords.find(r => r.staff === empKey && r.inDate === ds) || null;

      const { paidMins, preShiftOT, postShiftOT } = calcDailyPaid(rec, daySched);
      // RDOT: employee worked on their day off — requires manual admin approval,
      // same as Payroll.jsx / EmployeeProfileModal.jsx, before it counts in pay.
      let rdotMins = 0, rdotKey = '', rdotStatus = null;
      if (isOff && rec && rec.inTime && rec.outTime) {
        rdotMins = paidMins;
        rdotKey = `${empKey}_${ds}_rdot`;
        rdotStatus = rdotMins > 0 ? (otApprovals[rdotKey] || 'pending') : null;
      }
      const reg = isOff && rdotMins > 0 ? (rdotStatus === 'approved' ? rdotMins : 0) : paidMins;
      const pre = isOff ? 0 : preShiftOT;
      const post = isOff ? 0 : postShiftOT;
      const late = calcLate(rec, daySched);
      const preOtKey  = `${empKey}_${ds}_pre`;
      const postOtKey = `${empKey}_${ds}`;
      const preOtStatus  = pre > 0 ? (otApprovals[preOtKey] || 'pending') : null;
      const postOtStatus = post > 0 ? (otApprovals[postOtKey] || 'pending') : null;
      const lateKey = `${empKey}_${ds}`;
      const forgiven = lateForgivenKeys.includes(lateKey);

      const dayHolidayType = holidays[ds];
      const multiplier = getHolidayMultiplier(dayHolidayType, isOff);

      regMinsTotal += reg;
      weightedRegMins += reg * multiplier;
      const dayBasicPay = (reg / 60) * (employee.rate || 0);
      const dayPremiumAmt = dayBasicPay * (multiplier - 1);
      if (isOff && reg > 0) {
        rdotBasicPay += dayBasicPay;
      } else {
        basicMinsTotal += reg;
        basicPay += dayBasicPay;
      }
      if (dayHolidayType) holidayPremium += dayPremiumAmt;
      else if (isOff && reg > 0) restDayPremium += dayPremiumAmt;
      const dayOT = pre + post;
      otMinsTotal += dayOT;
      if (preOtStatus === 'approved') approvedOTMins += pre;
      if (postOtStatus === 'approved') approvedOTMins += post;
      if (preOtStatus === 'pending' && pre > 0) pendingOTMins += pre;
      if (postOtStatus === 'pending' && post > 0) pendingOTMins += post;
      lateMinsTotal += late;
      if (!forgiven) appliedLateMins += late;

      const status = !rec
        ? (isOff ? 'OFF' : ds > todayPHStr ? '—' : 'ABSENT')
        : rec.missingClockOut ? 'INCOMPLETE' : isOff ? 'RDOT' : 'PRESENT';

      days.push({
        ds, dn, date: format(day, 'MMM d'), status, isOff, rec,
        paid: reg, reg, pre, post, preOtKey, preOtStatus, postOtKey, postOtStatus,
        late, lateKey, forgiven, appLate: forgiven ? 0 : late, sc: 0,
        multiplier, dayHolidayType, rdotMins, rdotKey, rdotStatus,
      });
    }

    const r = employee.rate || 0;
    const regPay = basicPay + rdotBasicPay + holidayPremium + restDayPremium;
    const otPay = (approvedOTMins / 60) * r * 1.25;
    const lateDed = (appliedLateMins / 60) * r;

    const periodAdj = (employee.adjustments || []).filter(
      a => a.date >= format(monthStart, 'yyyy-MM-dd') && a.date <= format(monthEnd, 'yyyy-MM-dd')
    );
    const adjIncome = periodAdj.filter(a => a.type === 'income').reduce((s, a) => s + a.amount, 0);
    const adjDed = periodAdj.filter(a => a.type === 'deduction').reduce((s, a) => s + a.amount, 0);
    const adjNet = adjIncome - adjDed;

    const payDate = (() => {
      const pay = new Date(monthEnd);
      pay.setMonth(pay.getMonth() + 1, 5);
      return pay.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
    })();
    return {
      emp: employee,
      days, regMinsTotal, otMinsTotal, approvedOTMins, pendingOTMins,
      lateMinsTotal, appliedLateMins, scTotal: 0,
      regPay, otPay, lateDed, adjIncome, adjDed, adjNet, periodAdj,
      holidayPremium, restDayPremium, basicMinsTotal, basicPay, rdotBasicPay,
      leaveDayCount, leavePay,
      netSalary: regPay + otPay + adjNet,
      payDate,
    };
  }, [employee, staffRecords, periodDays, otApprovals, lateForgivenKeys, getWeekSchedule, todayPHStr, monthStart, monthEnd]);

  if (!employee) {
    return (
      <div>
        <div className="page-header"><div><div className="page-title">My Payslips</div></div></div>
        <div className="page-body">
          <div className="card" style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
            No employee data found. Contact the owner.
          </div>
        </div>
      </div>
    );
  }

  const totalHr = Math.floor((ep?.regMinsTotal || 0) / 60);
  const totalMin = (ep?.regMinsTotal || 0) % 60;

  if (loading) return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">My Payslips</div>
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
          <div className="page-title">My Payslips</div>
          <div className="page-subtitle">{getEmployeeDisplayName(employee)} — {employee.role}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-ghost"
            onClick={() => setCurrentMonth(d => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
          >
            <ChevronLeft size={16} />
          </button>
          <span style={{ fontSize: 13, fontWeight: 600, minWidth: 120, textAlign: 'center' }}>
            {periodLabel}
          </span>
          <button className="btn btn-ghost"
            onClick={() => setCurrentMonth(d => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
          >
            <ChevronRight size={16} />
          </button>
          <button className="btn btn-primary" onClick={() => ep && setPayslipModal({ ep, periodLabel })} disabled={!ep}>
            View Payslip
          </button>
        </div>
      </div>

      <div className="page-body">
        {ep && (
          <>
            {/* Summary */}
            <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Total Paid Hours</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)' }}>{totalHr}h {totalMin}m</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Hourly Rate</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)' }}>{peso(employee.rate || 0)}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Estimated Pay</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--green)' }}>{peso(ep.netSalary)}</div>
              </div>
              {ep.appliedLateMins > 0 && (
                <div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Late Deduction</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--red)' }}>-{peso(ep.lateDed)}</div>
                </div>
              )}
            </div>

            {/* Daily Breakdown */}
            <div className="card" style={{ overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 600 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th style={thStyle}>Date</th>
                    <th style={thStyle}>Day</th>
                    <th style={thStyle}>Status</th>
                    <th style={thStyle}>In</th>
                    <th style={thStyle}>Out</th>
                    <th style={thStyle}>Paid</th>
                    <th style={thStyle}>OT</th>
                    <th style={thStyle}>Late</th>
                  </tr>
                </thead>
                <tbody>
                  {ep.days.map(d => (
                    <tr key={d.ds} style={{ borderBottom: '1px solid var(--border)', opacity: d.isOff ? 0.5 : 1 }}>
                      <td style={tdStyle}>{d.date}</td>
                      <td style={{ ...tdStyle, color: 'var(--text-2)' }}>{d.dn}</td>
                      <td style={tdStyle}>
                        <span style={{
                          background: d.status === 'PRESENT' ? 'rgba(52,211,153,0.1)' :
                                      d.status === 'ABSENT' ? 'rgba(248,113,113,0.1)' :
                                      d.status === 'INCOMPLETE' ? 'rgba(251,191,36,0.1)' :
                                      d.status === 'LEAVE' ? 'rgba(91,156,255,0.14)' : 'rgba(255,255,255,0.05)',
                          color: d.status === 'PRESENT' ? 'var(--green)' :
                                  d.status === 'ABSENT' ? 'var(--red)' :
                                  d.status === 'INCOMPLETE' ? 'var(--yellow)' :
                                  d.status === 'LEAVE' ? 'var(--accent)' : 'var(--text-3)',
                          padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700,
                        }}>
                          {d.status}
                        </span>
                      </td>
                      <td style={tdStyle}>{d.rec?.inTime || '—'}</td>
                      <td style={tdStyle}>{d.rec?.outTime || '—'}</td>
                      <td style={tdStyle}>{(d.paid / 60).toFixed(1)}h</td>
                      <td style={{ ...tdStyle, fontSize: 10 }}>
                        {d.pre > 0 ? (
                          <span style={{
                            color: d.preOtStatus === 'approved' ? 'var(--green)' :
                                   d.preOtStatus === 'rejected' ? 'var(--red)' : 'var(--yellow)',
                            fontWeight: 600,
                          }}>
                            Pre: {(d.pre / 60).toFixed(1)}h{d.preOtStatus === 'pending' ? '*' : ''}
                          </span>
                        ) : ''}
                        {d.pre > 0 && d.post > 0 ? <br /> : null}
                        {d.post > 0 ? (
                          <span style={{
                            color: d.postOtStatus === 'approved' ? 'var(--green)' :
                                   d.postOtStatus === 'rejected' ? 'var(--red)' : 'var(--yellow)',
                            fontWeight: 600,
                          }}>
                            Post: {(d.post / 60).toFixed(1)}h{d.postOtStatus === 'pending' ? '*' : ''}
                          </span>
                        ) : ''}
                        {d.pre === 0 && d.post === 0 ? '—' : null}
                      </td>
                      <td style={{ ...tdStyle, color: d.appLate > 0 ? 'var(--red)' : 'var(--text-2)' }}>
                        {d.late > 0 ? `${d.late}m${d.forgiven ? ' ✓' : ''}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {payslipModal && (
        <PayslipModal
          ep={payslipModal.ep}
          periodLabel={payslipModal.periodLabel}
          onClose={() => setPayslipModal(null)}
        />
      )}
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
