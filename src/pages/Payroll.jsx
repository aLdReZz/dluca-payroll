import React, { useState, useMemo } from 'react';
import { format, parse, differenceInMinutes, eachDayOfInterval, getDaysInMonth, startOfWeek } from 'date-fns';
import { ChevronDown, ChevronRight, Check, X, AlertCircle, Clock, DollarSign, Users, TrendingUp, Shield } from 'lucide-react';
import { useApp } from '../context/AppContext';
import DateRangePicker from '../components/DateRangePicker';
import { peso } from '../lib/utils';
import { parseTime as parseT2, LATE_THRESHOLD_MINUTES, getEffectivePaidMins } from '../lib/attendanceUtils';
import { openPayslip, openAllPayslips, downloadPayrollCSV } from '../lib/exportUtils';


function minsToHr(m) {
  if (!m || m <= 0) return '0h';
  const h = Math.floor(m / 60), min = m % 60;
  return min === 0 ? `${h}h` : `${h}h ${min}m`;
}

function calcLate(record, daySched) {
  if (!record?.inTime) return 0;
  if (!daySched || daySched.isOff || !daySched.in) return 0;
  const si = parseT2(daySched.in), ai = parseT2(record.inTime);
  if (!si || !ai) return 0;
  const diff = differenceInMinutes(ai, si);
  return diff >= LATE_THRESHOLD_MINUTES ? diff : 0;
}

function getDailySC(transactions, dateStr) {
  let pool = 0;
  for (const tx of transactions) {
    if (tx.refunded || !tx.date) continue;
    try {
      if (format(parse(tx.date, 'd MMM yyyy', new Date()), 'yyyy-MM-dd') === dateStr)
        pool += tx.serviceAmount || 0;
    } catch {}
  }
  return pool;
}

function StatusBadge({ status }) {
  const cfg = { PRESENT: ['var(--green)', 'rgba(52,211,153,0.1)'], ABSENT: ['var(--red)', 'rgba(248,113,113,0.1)'], OFF: ['var(--text-3)', 'rgba(255,255,255,0.05)'], INCOMPLETE: ['var(--yellow)', 'rgba(251,191,36,0.1)'] };
  const [c, bg] = cfg[status] || cfg.OFF;
  return <span style={{ background: bg, color: c, padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700 }}>{status}</span>;
}

export default function Payroll() {
  const { employees, staffRecords, transactions, otApprovals, lateForgivenKeys, approveOT, rejectOT, forgiveLate, unforgiveLate, getWeekSchedule } = useApp();
  // Default to current semi-monthly period
  const _now = new Date();
  const _d = _now.getDate();
  const _y = _now.getFullYear();
  const _m = _now.getMonth();
  const _defaultFrom = _d <= 15
    ? format(new Date(_y, _m, 1),  'yyyy-MM-dd')
    : format(new Date(_y, _m, 16), 'yyyy-MM-dd');
  const _defaultTo = _d <= 15
    ? format(new Date(_y, _m, 15), 'yyyy-MM-dd')
    : format(new Date(_y, _m, getDaysInMonth(new Date(_y, _m))), 'yyyy-MM-dd');

  const [customStart, setCustomStart] = useState(_defaultFrom);
  const [customEnd, setCustomEnd]     = useState(_defaultTo);
  const [expandedEmp, setExpandedEmp] = useState(null);

  const periodDays = useMemo(() => {
    if (!customStart || !customEnd) return [];
    try {
      const s = new Date(customStart + 'T00:00:00');
      const e = new Date(customEnd   + 'T00:00:00');
      return s <= e ? eachDayOfInterval({ start: s, end: e }) : [];
    } catch { return []; }
  }, [customStart, customEnd]);

  const periodLabel = customStart && customEnd
    ? `${format(new Date(customStart + 'T00:00:00'), 'MMM d')} – ${format(new Date(customEnd + 'T00:00:00'), 'MMM d, yyyy')}`
    : 'Select a date range';

  const scByDay = useMemo(() => {
    const map = {};
    for (const day of periodDays) {
      const ds = format(day, 'yyyy-MM-dd');
      map[ds] = getDailySC(transactions, ds);
    }
    return map;
  }, [periodDays, transactions]);

  // O(1) lookup maps
  const recordMap = useMemo(() => { const m = new Map(); for (const r of staffRecords) m.set(`${r.staff}_${r.inDate}`, r); return m; }, [staffRecords]);
  const recordsByDate = useMemo(() => { const m = new Map(); for (const r of staffRecords) { if (!m.has(r.inDate)) m.set(r.inDate, []); m.get(r.inDate).push(r); } return m; }, [staffRecords]);

  const empPayroll = useMemo(() => employees.map(emp => {
    let regMinsTotal = 0, otMinsTotal = 0, approvedOTMins = 0, pendingOTMins = 0;
    let lateMinsTotal = 0, appliedLateMins = 0, scTotal = 0;
    const days = [];
    for (const day of periodDays) {
      const ds = format(day, 'yyyy-MM-dd');
      const dn = format(day, 'EEE');
      const weekStartStr = format(startOfWeek(day, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const daySched = getWeekSchedule(emp, weekStartStr)?.[dn];
      const isOff = !daySched || daySched.isOff || !daySched.in;
      const rec = recordMap.get(`${emp.name}_${ds}`);
      const effectivePaid = getEffectivePaidMins(rec, daySched);
      let schedMins = 0;
      if (!isOff && daySched?.in && daySched?.out) {
        const si = parseT2(daySched.in), so = parseT2(daySched.out);
        if (si && so) { let d = differenceInMinutes(so, si); if (d < 0) d += 1440; if (d >= 300) d -= 60; schedMins = d; }
      }
      const reg = Math.min(effectivePaid, schedMins > 0 ? schedMins : effectivePaid);
      const ot  = Math.max(effectivePaid - (schedMins > 0 ? schedMins : effectivePaid), 0);
      const otKey = `${emp.name}_${ds}`;
      const otStatus = ot > 0 ? (otApprovals[otKey] || 'pending') : null;
      const late = calcLate(rec, daySched);
      const lateKey = `${emp.name}_${ds}`;
      const forgiven = lateForgivenKeys.includes(lateKey);
      const pool = scByDay[ds] || 0;
      let sc = 0;
      if (pool > 0 && rec && effectivePaid > 0 && !rec.missingClockOut) {
        const dayRecs = (recordsByDate.get(ds) || []).filter(r => (r.paidMinutes || 0) > 0 && !r.missingClockOut);
        const totalMins = dayRecs.reduce((s, r) => s + getEffectivePaidMins(r, (() => { const ws = format(startOfWeek(day,{weekStartsOn:1}),'yyyy-MM-dd'); return getWeekSchedule(employees.find(e=>e.name===r.staff)||{},ws)?.[dn]; })()), 0);
        if (totalMins > 0) sc = (effectivePaid / totalMins) * pool;
      }
      regMinsTotal += reg; otMinsTotal += ot;
      if (otStatus === 'approved') approvedOTMins += ot;
      if (otStatus === 'pending' && ot > 0) pendingOTMins += ot;
      lateMinsTotal += late;
      if (!forgiven) appliedLateMins += late;
      scTotal += sc;
      const status = !rec ? (isOff ? 'OFF' : 'ABSENT') : rec.missingClockOut ? 'INCOMPLETE' : 'PRESENT';
      days.push({ ds, dn, date: format(day,'MMM d'), status, isOff, rec, paid: effectivePaid, reg, ot, otKey, otStatus, late, lateKey, forgiven, appLate: forgiven ? 0 : late, sc });
    }
    const r = emp.rate || 0;
    const regPay = (regMinsTotal / 60) * r;
    const otPay  = (approvedOTMins / 60) * r * 1.25;
    const lateDed = (appliedLateMins / 60) * r;
    const periodAdj = (emp.adjustments || []).filter(a => a.date >= customStart && a.date <= customEnd);
    const adjIncome = periodAdj.filter(a => a.type === 'income').reduce((s,a) => s+a.amount, 0);
    const adjDed    = periodAdj.filter(a => a.type === 'deduction').reduce((s,a) => s+a.amount, 0);
    const adjNet    = adjIncome - adjDed;
    return { emp, days, regMinsTotal, otMinsTotal, approvedOTMins, pendingOTMins, lateMinsTotal, appliedLateMins, scTotal, regPay, otPay, lateDed, adjIncome, adjDed, adjNet, periodAdj, netSalary: regPay + otPay - lateDed + adjNet };
  }), [employees, staffRecords, recordMap, recordsByDate, periodDays, otApprovals, lateForgivenKeys, scByDay, customStart, customEnd]);

  const totals = useMemo(() => empPayroll.reduce((acc, ep) => ({
    regPay: acc.regPay + ep.regPay, otPay: acc.otPay + ep.otPay,
    lateDed: acc.lateDed + ep.lateDed, netSalary: acc.netSalary + ep.netSalary,
    scTotal: acc.scTotal + ep.scTotal, adjIncome: acc.adjIncome + ep.adjIncome,
    adjDed: acc.adjDed + ep.adjDed, pendingOT: acc.pendingOT + ep.pendingOTMins,
  }), { regPay: 0, otPay: 0, lateDed: 0, netSalary: 0, scTotal: 0, adjIncome: 0, adjDed: 0, pendingOT: 0 }), [empPayroll]);



  return (
    <div className="fade-in">
      <div className="page-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="page-title">Payroll</div>
          <div className="page-subtitle">{periodLabel}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
          <button className="btn btn-ghost btn-sm" onClick={() => openAllPayslips(empPayroll, periodLabel)} title="Print all payslips">
            🖨️ <span className="desktop-only">Print All</span>
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => downloadPayrollCSV(empPayroll, periodLabel)} title="Download CSV">
            📊 <span className="desktop-only">Export CSV</span>
          </button>
          <DateRangePicker value="custom" customOnly={true} customStart={customStart} customEnd={customEnd}
            onChange={(key, cs, ce) => { if (cs) setCustomStart(cs); if (ce) setCustomEnd(ce); }} />
        </div>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Summary cards */}
        <div className="metric-grid">
          {[
            { label: 'Regular Pay', val: peso(totals.regPay), icon: DollarSign, c: 'var(--accent)', cl: 'var(--accent-light)' },
            { label: 'OT Pay', val: peso(totals.otPay), icon: TrendingUp, c: 'var(--green)', cl: 'rgba(52,211,153,0.1)', sub: totals.pendingOT > 0 ? `+${minsToHr(totals.pendingOT)} pending` : null },
            { label: 'Late Deductions', val: `−${peso(totals.lateDed)}`, icon: Clock, c: 'var(--red)', cl: 'rgba(248,113,113,0.1)' },
            { label: 'SC Pool', val: peso(totals.scTotal), icon: Users, c: 'var(--green)', cl: 'rgba(52,211,153,0.1)', sub: 'Proportional' },
            { label: 'Total Net Salary', val: peso(totals.netSalary), icon: Shield, c: 'var(--accent)', cl: 'var(--accent-light)', sub: 'Excl. SC' },
          ].map(({ label, val, icon: Icon, c, cl, sub }) => (
            <div key={label} className="metric-card fade-in">
              <div className="metric-header"><span className="metric-label">{label}</span><div className="metric-icon" style={{ background: cl, color: c }}><Icon size={15} /></div></div>
              <div className="metric-value" style={{ color: c }}>{val}</div>
              {sub && <div className="metric-sub" style={{ color: c === 'var(--red)' ? 'var(--red)' : 'var(--text-3)' }}>{sub}</div>}
            </div>
          ))}
        </div>

        {/* Payroll Table */}
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {/* Desktop header */}
          <div className="desktop-only" style={{ display: 'grid', gridTemplateColumns: '200px 70px 80px 90px 80px 90px 90px 80px 100px 110px', gap: 0, padding: '10px 16px', background: 'var(--surface-2)', borderBottom: '1px solid var(--glass-border)' }}>
            {['Employee', 'Rate', 'Reg Hrs', 'OT Hrs', 'Late', 'Reg Pay', 'OT Pay', 'Late Ded', 'SC Share', 'Net Salary'].map(h => (
              <div key={h} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</div>
            ))}
          </div>

          {empPayroll.map(ep => (
            <div key={ep.emp.id} style={{ borderBottom: '1px solid var(--glass-border)' }}>
              {/* Summary row — aligned to desktop header grid */}
              <div
                onClick={() => setExpandedEmp(expandedEmp === ep.emp.id ? null : ep.emp.id)}
                className="desktop-only"
                style={{ cursor: 'pointer', padding: '12px 16px', display: 'grid', gridTemplateColumns: '200px 70px 80px 90px 80px 90px 90px 80px 100px 110px', alignItems: 'center', transition: 'background 0.15s' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: 'var(--text-3)', flexShrink: 0 }}>{expandedEmp === ep.emp.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
                  <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--surface-3)', border: '2px solid var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 800, color: 'var(--accent)', flexShrink: 0 }}>{ep.emp.name[0]}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{ep.emp.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{ep.emp.role} · ₱{ep.emp.rate}/hr</div>
                  </div>
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>₱{ep.emp.rate}/hr</span>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{minsToHr(ep.regMinsTotal)}</span>
                <span style={{ fontSize: 12 }}>
                  {ep.otMinsTotal > 0
                    ? <span style={{ color: ep.approvedOTMins > 0 ? 'var(--green)' : ep.pendingOTMins > 0 ? 'var(--yellow)' : 'var(--red)' }}>
                        {minsToHr(ep.otMinsTotal)} {ep.pendingOTMins > 0 && '⏳'}
                      </span>
                    : <span style={{ color: 'var(--text-3)' }}>—</span>}
                </span>
                <span style={{ fontSize: 12, color: ep.lateMinsTotal > 0 ? 'var(--red)' : 'var(--text-3)' }}>{ep.lateMinsTotal > 0 ? `${ep.lateMinsTotal}m` : '—'}</span>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{peso(ep.regPay)}</span>
                <span style={{ fontSize: 12, color: 'var(--green)' }}>{ep.otPay > 0 ? peso(ep.otPay) : '—'}</span>
                <span style={{ fontSize: 12, color: 'var(--red)' }}>{ep.lateDed > 0 ? `−${peso(ep.lateDed)}` : '—'}</span>
                <span style={{ fontSize: 12, color: 'var(--green)' }}>{ep.scTotal > 0 ? peso(ep.scTotal) : '—'}</span>
                <span style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 14 }}>{peso(ep.netSalary)}</span>
              </div>
              {/* Mobile summary row */}
              <div
                onClick={() => setExpandedEmp(expandedEmp === ep.emp.id ? null : ep.emp.id)}
                className="mobile-only"
                style={{ cursor: 'pointer', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10, transition: 'background 0.15s' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <div style={{ flexShrink: 0, color: 'var(--text-3)' }}>
                  {expandedEmp === ep.emp.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </div>
                <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--surface-3)', border: '2px solid var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 800, color: 'var(--accent)', flexShrink: 0 }}>{ep.emp.name[0]}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{ep.emp.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{ep.emp.role} · ₱{ep.emp.rate}/hr</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 14 }}>{peso(ep.netSalary)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)' }}>+ {peso(ep.scTotal)} SC</div>
                </div>
              </div>

              {/* Expanded day-by-day */}
              {expandedEmp === ep.emp.id && (
                <div style={{ background: 'var(--bg-2)', borderTop: '1px solid var(--glass-border)', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {/* Day column headers — align with desktop header grid */}
                  <div className="desktop-only" style={{ display: 'grid', gridTemplateColumns: '200px 70px 80px 90px 80px 90px 90px 80px 100px 110px', padding: '6px 10px', fontSize: 9, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--glass-border)' }}>
                    <span>Date</span><span>Status</span><span>Paid</span><span>OT</span><span>Late</span><span>Reg Pay</span><span>OT Pay</span><span>Late Ded</span><span>SC Share</span><span style={{ textAlign: 'right' }}>Total</span>
                  </div>
                  {ep.days.map(d => {
                    const regPay = (d.reg / 60) * (ep.emp.rate || 0);
                    const otPay = d.otStatus === 'approved' ? (d.ot / 60) * (ep.emp.rate || 0) * 1.25 : 0;
                    const lateDed = !d.forgiven ? (d.appLate / 60) * (ep.emp.rate || 0) : 0;
                    const total = regPay + otPay;
                    return (
                    <div key={d.ds} style={{ display: 'grid', gridTemplateColumns: '200px 70px 80px 90px 80px 90px 90px 80px 100px 110px', padding: '8px 10px', borderBottom: '1px solid rgba(255,255,255,0.03)', fontSize: 11, alignItems: 'center' }}>
                      <span style={{ fontWeight: 700, color: 'var(--text-1)' }}>{d.date} <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 10 }}>{d.dn}</span></span>
                      <span><StatusBadge status={d.status} /></span>
                      <span style={{ color: 'var(--text-2)' }}>{d.paid > 0 ? minsToHr(d.paid) : '—'}</span>
                      <span>
                        {d.ot > 0 ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: 'rgba(251,191,36,0.08)', borderRadius: 4, color: 'var(--yellow)', fontWeight: 600, fontSize: 10, flexWrap: 'wrap' }}>
                            <Clock size={10} />{minsToHr(d.ot)}
                            {d.otStatus !== 'approved' && d.otStatus !== 'rejected' && (
                              <><button onClick={() => approveOT(d.otKey)} style={{ padding: '1px 4px', background: 'rgba(52,211,153,0.1)', border: '1px solid rgba(52,211,153,0.3)', borderRadius: 3, color: 'var(--green)', fontSize: 9, fontWeight: 700, cursor: 'pointer' }}><Check size={9} /></button>
                              <button onClick={() => rejectOT(d.otKey)} style={{ padding: '1px 4px', background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.3)', borderRadius: 3, color: 'var(--red)', fontSize: 9, fontWeight: 700, cursor: 'pointer' }}><X size={9} /></button></>
                            )}
                          </span>
                        ) : <span style={{ color: 'var(--text-3)' }}>—</span>}
                      </span>
                      <span>
                        {d.late > 0 ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 5px', background: d.forgiven ? 'rgba(255,255,255,0.03)' : 'rgba(248,113,113,0.06)', borderRadius: 4, color: d.forgiven ? 'var(--text-3)' : 'var(--red)', fontWeight: 600, fontSize: 10, flexWrap: 'wrap', textDecoration: d.forgiven ? 'line-through' : 'none' }}>
                            {d.late}m
                            {!d.forgiven
                              ? <button onClick={() => forgiveLate(d.lateKey)} style={{ padding: '1px 4px', background: 'rgba(52,211,153,0.1)', border: '1px solid rgba(52,211,153,0.3)', borderRadius: 3, color: 'var(--green)', fontSize: 9, fontWeight: 700, cursor: 'pointer' }}>Forgive</button>
                              : <button onClick={() => unforgiveLate(d.lateKey)} style={{ padding: '1px 4px', background: 'var(--surface-3)', border: '1px solid var(--glass-border)', borderRadius: 3, color: 'var(--text-3)', fontSize: 9, cursor: 'pointer' }}>Undo</button>
                            }
                          </span>
                        ) : <span style={{ color: 'var(--text-3)' }}>—</span>}
                      </span>
                      <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>{d.paid > 0 ? peso(regPay) : '—'}</span>
                      <span style={{ fontWeight: 600, color: otPay > 0 ? 'var(--green)' : 'var(--text-3)' }}>{otPay > 0 ? peso(otPay) : '—'}</span>
                      <span style={{ fontWeight: 600, color: lateDed > 0 ? 'var(--red)' : 'var(--text-3)' }}>{lateDed > 0 ? `−${peso(lateDed)}` : '—'}</span>
                      <span style={{ fontWeight: 600, color: d.sc > 0 ? 'var(--green)' : 'var(--text-3)' }}>{d.sc > 0 ? peso(d.sc) : '—'}</span>
                      <span style={{ fontWeight: 700, color: 'var(--accent)', textAlign: 'right' }}>{peso(total)}</span>
                    </div>
                    );
                  })}

                  {/* Employee totals */}
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 10, borderTop: '1px solid var(--glass-border)', marginTop: 4, alignItems: 'center' }}>
                    {[['Reg Pay', peso(ep.regPay), 'var(--text-1)'], ['OT Pay', peso(ep.otPay), 'var(--green)'], ['Late Ded', `−${peso(ep.lateDed)}`, 'var(--red)'],
                      ...(ep.adjIncome > 0 ? [['+Income', peso(ep.adjIncome), 'var(--green)']] : []),
                      ...(ep.adjDed > 0 ? [['−Deduct', `−${peso(ep.adjDed)}`, 'var(--red)']] : []),
                      ['SC Share', peso(ep.scTotal), 'var(--green)'], ['Net Salary', peso(ep.netSalary), 'var(--accent)']].map(([l, v, c]) => (
                      <div key={l} style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: 9, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{l}</div>
                        <div style={{ fontSize: 14, fontWeight: 800, color: c }}>{v}</div>
                      </div>
                    ))}
                    <button onClick={e => { e.stopPropagation(); openPayslip(ep, periodLabel); }}
                      style={{ marginLeft: 'auto', padding: '7px 16px', background: 'var(--accent)', border: 'none', borderRadius: 8, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      🧾 Payslip
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Grand total row */}
          <div style={{ padding: '14px 16px', background: 'var(--surface)', borderTop: '2px solid var(--glass-border)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)', flex: 1 }}>Grand Total</span>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              {[['Regular', peso(totals.regPay), 'var(--text-1)'], ['OT', peso(totals.otPay), 'var(--green)'], ['Deductions', `−${peso(totals.lateDed)}`, 'var(--red)'], ['SC Pool', peso(totals.scTotal), 'var(--green)'], ['Total Net', peso(totals.netSalary), 'var(--accent)']].map(([l, v, c]) => (
                <div key={l} style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 9, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase' }}>{l}</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: c }}>{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* No data hint */}
        {empPayroll.every(ep => ep.regMinsTotal === 0) && (
          <div className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>📋</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>No attendance data for this period</div>
            <div style={{ fontSize: 13, color: 'var(--text-2)' }}>Upload a Staff CSV on the Attendance page to populate payroll.</div>
          </div>
        )}
      </div>
    </div>
  );
}
