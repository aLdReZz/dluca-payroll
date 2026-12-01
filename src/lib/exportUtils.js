// ─── D'Luca Payroll Export Utilities ─────────────────────────────────────────
// Provides: individual payslip (HTML → print/PDF), batch print, CSV download.
// Zero external dependencies — uses browser built-ins only.

function empDisplayName(emp) {
  if (!emp) return '';
  const first = emp.firstName || emp.name || '';
  const last  = emp.lastName || '';
  return last ? `${first} ${last}` : first;
}

function fmt(n) {
  return n == null || isNaN(n) ? '0.00'
    : Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function hr(m) {
  if (!m || m <= 0) return '0h 0m';
  const h = Math.floor(m / 60), mn = m % 60;
  return mn === 0 ? `${h}h 0m` : `${h}h ${mn}m`;
}
function minsToHr(m) { return hr(m); }
function formatPHP(n) { return '₱' + fmt(n); }

// Pre/Post OT pay using each day's effective rate (matches the payroll tab),
// not the employee's current base rate — so a mid-period rate change stays
// consistent between the table and the printed payslip.
function otPayBreakdown(ep) {
  let pre = 0, post = 0;
  const rateFor = d => d.dayRate || ep.emp.rate || 0;
  for (const d of ep.days || []) {
    if (d.isOff) continue;
    const r = rateFor(d);
    if (d.preOtStatus === 'approved' && d.pre > 0) pre += (d.pre / 60) * r * 1.25;
    if (d.postOtStatus === 'approved' && d.post > 0) post += (d.post / 60) * r * 1.25;
  }
  return { pre, post };
}

// ─── Shared CSS ──────────────────────────────────────────────────────────────
export const PAYSLIP_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap');

* { box-sizing: border-box; margin: 0; padding: 0;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important; }
body { font-family: 'Montserrat', Arial, sans-serif; background: #fff; color: #222;
       padding: 48px 56px; max-width: 800px; margin: 0 auto; font-size: 12px; font-weight: 400; }

/* Header */
.hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 28px; }
.co-name { font-size: 26px; font-weight: 800; color: #111;
           line-height: 1.1; text-align: right; }
.co-addr { font-size: 10px; color: #777; margin-top: 3px; line-height: 1.6; text-align: right; font-weight: 400; }

/* Title */
.ps-title { text-align: center; font-size: 20px; font-weight: 800; letter-spacing: .14em;
            text-transform: uppercase; color: #111;
            border-top: 2px solid #111; border-bottom: 2px solid #111;
            padding: 11px 0; margin-bottom: 22px; }

/* Employee info */
.ei { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 40px; margin-bottom: 22px; }
.ei-row { display: flex; gap: 6px; align-items: baseline; }
.ei-lbl { font-weight: 700; font-size: 12px; min-width: 115px; }
.ei-val { font-size: 12px; color: #444; font-weight: 500; }

/* Generic bordered box */
.box { border: 1px solid #bbb; margin-bottom: 16px; border-radius: 8px; overflow: hidden; }
.box-hdr { background: #c8c8c8; padding: 6px 12px; font-size: 10px; font-weight: 700;
           letter-spacing: .07em; text-transform: uppercase; color: #111; }

/* Summary 3-col */
.sum-cols { display: grid; grid-template-columns: 1fr 1fr 1fr; }
.sum-col { padding: 14px 12px; text-align: center; border-right: 1px solid #ddd; }
.sum-col:last-child { border-right: none; }
.sum-lbl { font-size: 10px; color: #666; margin-bottom: 4px; font-weight: 500; }
.sum-big { font-size: 30px; font-weight: 800; color: #111; line-height: 1; }
.sum-sub { font-size: 10px; color: #555; margin-top: 4px; font-weight: 400; }

/* Earnings / Deductions side-by-side — align-items:start keeps heights natural */
.ed-wrap { display: grid; grid-template-columns: 1fr 1fr; gap: 16px;
           margin-bottom: 16px; align-items: start; }
.ed-box { border: 1px solid #bbb; border-radius: 8px; overflow: hidden; }
.ed-hdr { background: #c8c8c8; padding: 6px 12px; font-size: 10px; font-weight: 700;
          letter-spacing: .07em; text-transform: uppercase; }
.ed-row { display: flex; justify-content: space-between;
          padding: 6px 12px; border-top: 1px solid #eee; font-size: 11px; font-weight: 400; }
.ed-empty { padding: 6px 12px; font-size: 11px; color: #bbb; }
.ed-tot { display: flex; justify-content: space-between; padding: 7px 12px;
          border-top: 2px solid #bbb; font-weight: 800; font-size: 12px; background: #efefef; }

/* Net salary */
.net-box { display: flex; justify-content: space-between; align-items: center;
           border: 2px solid #111; padding: 13px 18px; margin-bottom: 24px;
           background: #f9f9f9; border-radius: 8px; }
.net-lbl { font-size: 17px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; }
.net-val { font-size: 26px; font-weight: 800; }

.ps-foot { text-align: center; font-size: 10px; color: #aaa; font-style: italic; margin-top: 8px; font-weight: 400; }

@media print { body { padding: 0; } @page { margin: 16mm; } }
`;

// ─── Payslip body (no attendance log) ────────────────────────────────────────
export function buildPayslipBody(ep, periodLabel) {
  const { emp, days, regMinsTotal, approvedOTMins, approvedPreOTMins, approvedPostOTMins, appliedLateMins, lateMinsTotal,
          scTotal, regPay, otPay, lateDed, periodAdj, holidayPremium, restDayPremium,
          basicMinsTotal, basicPay, rdotBasicPay } = ep;
  const leaveDays     = ep.leaveDayCount || 0;
  const leavePay      = ep.leavePay || 0;
  const leaveMins     = days.filter(d => d.status === 'LEAVE').reduce((s, d) => s + (d.reg || 0), 0);

  // Favicon from the live site — onerror hides it gracefully if blocked
  const origin  = (typeof window !== 'undefined' && window.location?.origin)
    ? window.location.origin : 'https://dluca-v2.web.app';
  const logoImg = `<img src="${origin}/APP%20ICON%20v4.png" width="84" height="84"
    style="border-radius:50%;object-fit:cover;border:2px solid #111;"
    alt="DLC" onerror="this.style.display='none'">`;

  const presentDays   = days.filter(d => ['PRESENT','LATE','INCOMPLETE'].includes(d.status)).length;
  const absentDays    = days.filter(d => d.status === 'ABSENT').length;
  const lateDays      = days.filter(d => d.late > 0 && !d.forgiven).length;

  const incAdj        = periodAdj.filter(a => a.type === 'income');
  const dedAdj        = periodAdj.filter(a => a.type === 'deduction');
  const holidayPrem   = holidayPremium || 0;
  const restDayPrem   = restDayPremium || 0;
  const rdotPay       = rdotBasicPay || 0;
  const rdotMins      = Math.max(regMinsTotal - (basicMinsTotal != null ? basicMinsTotal : regMinsTotal), 0);
  const baseRegPay    = basicPay != null ? basicPay : (regPay - holidayPrem - restDayPrem - rdotPay);
  const basicMins     = basicMinsTotal != null ? basicMinsTotal : regMinsTotal;
  const totalEarnings = regPay + otPay + incAdj.reduce((s, a) => s + a.amount, 0) + scTotal;
  const totalDed      = lateDed + dedAdj.reduce((s, a) => s + a.amount, 0);
  const displayNet    = totalEarnings - totalDed; // Earnings − Deductions (SC included)
  const totalOTMins   = (approvedPreOTMins || 0) + (approvedPostOTMins || 0);
  const { pre: preOtPay, post: postOtPay } = otPayBreakdown(ep);

  const payDate = ep.payDate || new Date().toLocaleDateString('en-PH',
    { month: 'short', day: 'numeric', year: 'numeric' });

  return `
  <div class="hdr">
    ${logoImg}
    <div>
      <div class="co-name">D'Luca Bistro X Cafe</div>
      <div class="co-addr">2nd flr. Soho Bldg. Governor's Drive, Brgy.<br>Cabuco, Trece Martires Cavite</div>
    </div>
  </div>

  <div class="ps-title">Employee Payslip</div>

  <div class="ei">
    <div class="ei-row"><span class="ei-lbl">Employee Name</span><span>:</span><span class="ei-val">${empDisplayName(emp)}</span></div>
    <div class="ei-row"><span class="ei-lbl">Pay Coverage</span><span>:</span><span class="ei-val">${periodLabel}</span></div>
    <div class="ei-row"><span class="ei-lbl">Designation</span><span>:</span><span class="ei-val">${emp.role || 'Staff'}</span></div>
    <div class="ei-row"><span class="ei-lbl">Pay Date</span><span>:</span><span class="ei-val">${payDate}</span></div>
    <div class="ei-row"><span class="ei-lbl">Hourly Rate</span><span>:</span><span class="ei-val">₱${fmt(emp.rate || 0)} / hr</span></div>
  </div>

  <div class="box">
    <div class="box-hdr">Summary</div>
    <div class="sum-cols">
      <div class="sum-col">
        <div class="sum-lbl">Present</div>
        <div class="sum-big">${presentDays}</div>
        <div class="sum-sub">₱${fmt(regPay + otPay)} | ${hr(regMinsTotal)}</div>
      </div>
      <div class="sum-col">
        <div class="sum-lbl">Absent</div>
        <div class="sum-big">${absentDays}</div>
        <div class="sum-sub">₱0.00 | 0h 0m</div>
      </div>
      <div class="sum-col">
        <div class="sum-lbl">Late</div>
        <div class="sum-big">${lateDays}</div>
        <div class="sum-sub">₱${fmt(lateDed)} | ${lateMinsTotal}m</div>
      </div>
    </div>
  </div>


  <div class="ed-wrap">
    <div class="ed-box">
      <div class="ed-hdr">Earnings</div>
      <div class="ed-row"><span>Basic Salary (${hr(basicMins - leaveMins)})</span><span>₱${fmt(baseRegPay - leavePay)}</span></div>
      ${leaveDays > 0
        ? `<div class="ed-row"><span>Paid Leave (${leaveDays} day${leaveDays === 1 ? '' : 's'} · ${hr(leaveMins)})</span><span>₱${fmt(leavePay)}</span></div>`
        : ''}
      ${rdotMins > 0
        ? `<div class="ed-row"><span>RDOT Hours Worked (${hr(rdotMins)})</span><span>₱${fmt(rdotPay)}</span></div>`
        : ''}
      ${holidayPrem > 0
        ? `<div class="ed-row"><span>Holiday Premium</span><span>₱${fmt(holidayPrem)}</span></div>`
        : ''}
      ${restDayPrem > 0
        ? `<div class="ed-row"><span>Rest Day Premium (RDOT)</span><span>₱${fmt(restDayPrem)}</span></div>`
        : ''}
      ${approvedPreOTMins > 0
        ? `<div class="ed-row"><span>Pre-Shift OT (${hr(approvedPreOTMins)} × 1.25)</span><span>₱${fmt(preOtPay)}</span></div>`
        : ''}
      ${approvedPostOTMins > 0
        ? `<div class="ed-row"><span>Post-Shift OT (${hr(approvedPostOTMins)} × 1.25)</span><span>₱${fmt(postOtPay)}</span></div>`
        : ''}
      ${incAdj.map(a => `<div class="ed-row"><span>${a.label}</span><span>₱${fmt(a.amount)}</span></div>`).join('')}
      ${scTotal > 0
        ? `<div class="ed-row"><span>Service Charge Share</span><span>₱${fmt(scTotal)}</span></div>`
        : ''}
      <div class="ed-tot"><span>Total Earnings</span><span>₱${fmt(totalEarnings)}</span></div>
    </div>
    <div class="ed-box">
      <div class="ed-hdr">Deductions</div>
      ${lateDed > 0
        ? `<div class="ed-row"><span>Late Deduction (${appliedLateMins}m)</span><span>₱${fmt(lateDed)}</span></div>`
        : ''}
      ${dedAdj.map(a => `<div class="ed-row"><span>${a.label}</span><span>₱${fmt(a.amount)}</span></div>`).join('')}
      ${lateDed === 0 && dedAdj.length === 0
        ? `<div class="ed-empty">No deductions this period</div>`
        : ''}
      <div class="ed-tot"><span>Total Deductions</span><span>₱${fmt(totalDed)}</span></div>
    </div>
  </div>

  <div class="net-box">
    <div class="net-lbl">Net Salary</div>
    <div class="net-val">₱${fmt(displayNet)}</div>
  </div>
  <p class="ps-foot">This is a computer-generated payslip and does not require a signature.</p>
  `;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Build a complete HTML document for a single payslip (used for email + print). */
export function buildPayslipFullHtml(ep, periodLabel) {
  return `<!DOCTYPE html><html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payslip – ${empDisplayName(ep.emp)} – ${periodLabel}</title>
<style>${PAYSLIP_CSS}</style></head>
<body>${buildPayslipBody(ep, periodLabel)}</body></html>`;
}

/** Open a single employee payslip in a new tab (auto-prints). */
export function openPayslip(ep, periodLabel) {
  const html = `<!DOCTYPE html><html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payslip – ${empDisplayName(ep.emp)} – ${periodLabel}</title>
<style>${PAYSLIP_CSS}</style></head>
<body>${buildPayslipBody(ep, periodLabel)}
<script>window.onload=()=>window.print();</script>
</body></html>`;
  const win = window.open('', '_blank');
  if (win) { win.document.write(html); win.document.close(); }
}

/** Open all active employees' payslips — one print job, page-breaks between. */
export function openAllPayslips(empPayroll, periodLabel) {
  const active = empPayroll.filter(ep => ep.regMinsTotal > 0 || ep.scTotal > 0);
  const pages  = active.map((ep, i) =>
    `<div class="ps-page"${i === active.length - 1 ? ' style="page-break-after:avoid"' : ''}>
      ${buildPayslipBody(ep, periodLabel)}
    </div>`
  ).join('');
  const html = `<!DOCTYPE html><html lang="en">
<head><meta charset="UTF-8"><title>All Payslips – ${periodLabel}</title>
<style>${PAYSLIP_CSS}
.ps-page { max-width: 800px; margin: 0 auto; padding: 48px 56px; page-break-after: always; }
</style></head>
<body>${pages}
<script>window.onload=()=>window.print();</script>
</body></html>`;
  const win = window.open('', '_blank');
  if (win) { win.document.write(html); win.document.close(); }
}

/** Download payroll summary as CSV (Excel/Sheets friendly). */
export function downloadPayrollCSV(empPayroll, periodLabel) {
  const headers = [
    'Employee', 'Role', 'Rate (₱/hr)', 'Period',
    'Regular Hrs', 'Pre-OT Hrs', 'Post-OT Hrs', 'Late (mins)',
    'Reg Pay (₱)', 'Pre-OT Pay (₱)', 'Post-OT Pay (₱)', 'Late Deduction (₱)',
    'SC Share (₱)', 'Income Adj (₱)', 'Deduction Adj (₱)', 'Net Salary (₱)',
  ];
  const rows = empPayroll.map(ep => {
    const { pre: preOtPay, post: postOtPay } = otPayBreakdown(ep);
    return [
    empDisplayName(ep.emp), ep.emp.role || 'Staff', (ep.emp.rate || 0).toFixed(2), periodLabel,
    (ep.regMinsTotal / 60).toFixed(2), ((ep.approvedPreOTMins || 0) / 60).toFixed(2), ((ep.approvedPostOTMins || 0) / 60).toFixed(2), ep.appliedLateMins,
    ep.regPay.toFixed(2), preOtPay.toFixed(2), postOtPay.toFixed(2), ep.lateDed.toFixed(2),
    ep.scTotal.toFixed(2), ep.adjIncome.toFixed(2), ep.adjDed.toFixed(2), ep.netSalary.toFixed(2),
  ];
  });
  rows.push([
    'TOTAL', '', '', periodLabel, '', '', '', '',
    empPayroll.reduce((s, ep) => s + ep.regPay,    0).toFixed(2),
    empPayroll.reduce((s, ep) => s + ep.otPay,     0).toFixed(2),
    '',
    empPayroll.reduce((s, ep) => s + ep.lateDed,   0).toFixed(2),
    empPayroll.reduce((s, ep) => s + ep.scTotal,   0).toFixed(2),
    empPayroll.reduce((s, ep) => s + ep.adjIncome, 0).toFixed(2),
    empPayroll.reduce((s, ep) => s + ep.adjDed,    0).toFixed(2),
    empPayroll.reduce((s, ep) => s + ep.netSalary, 0).toFixed(2),
  ]);
  const csv  = [headers, ...rows]
    .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `dluca-payroll-${periodLabel.replace(/[^a-z0-9]/gi, '-').replace(/-+/g, '-')}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
