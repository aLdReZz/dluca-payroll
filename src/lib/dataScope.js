// Each active area receives the complete dataset needed for its current report
// window. Inactive and out-of-window histories are released instead of cached.
// Current stock items remain live for the sidebar's low-stock badge; movement
// history and valuation/costing dependencies are still section-scoped.
const EMPTY = Object.freeze([]);
const defineScope = (key, records = EMPTY, sales = false, attendance = false, payslips = false) => Object.freeze({ key, records: Object.freeze(records), sales, attendance, payslips });
const NONE = defineScope('none');
const STAFF = defineScope('staff');
const STAFF_PAYSLIPS = defineScope('staff-payslips', EMPTY, false, false, true);
const OWNER = Object.freeze({
  shell: defineScope('shell', ['stockItems']),
  sales: defineScope('sales', ['stockItems'], true),
  // OT approvals and late forgiveness are approved from the employee profile
  // opened on this page, so they must be live here too.
  attendance: defineScope('attendance', ['stockItems', 'holidays', 'otApprovals', 'lateForgivenKeys'], false, true),
  payroll: defineScope('payroll', ['stockItems', 'holidays', 'otApprovals', 'lateForgivenKeys', 'scManualMinutes'], true, true),
  accounting: defineScope('accounting', ['stockItems', 'expenses', 'incomeEntries', 'ledgerEntries', 'accountSettings', 'reconciliations', 'chartOfAccounts']),
  accountingPnl: defineScope('accounting-pnl', ['ledgerEntries', 'reconciliations', 'chartOfAccounts']),
  accountingReconcile: defineScope('accounting-reconcile', ['ledgerEntries', 'accountSettings', 'reconciliations', 'chartOfAccounts']),
  stock: defineScope('stock', ['stockItems', 'stockLogs', 'pricelist']),
  prices: defineScope('prices', ['stockItems', 'pricelist']),
  costing: defineScope('costing', ['stockItems', 'pricelist', 'recipes']),
});
export function routeDataScope(role, pathname = '/') {
  if (role === 'staff') return pathname === '/my-payslips' ? STAFF_PAYSLIPS : STAFF;
  if (role !== 'owner') return NONE;
  if (pathname === '/' || pathname === '/sales') return OWNER.sales;
  if (pathname === '/attendance') return OWNER.attendance;
  if (pathname === '/payroll') return OWNER.payroll;
  if (pathname === '/accounting/pnl') return OWNER.accountingPnl;
  if (pathname === '/accounting/reconcile') return OWNER.accountingReconcile;
  if (pathname.startsWith('/accounting/')) return OWNER.accounting;
  if (pathname === '/inventory/stock') return OWNER.stock;
  if (pathname === '/inventory/pricelist') return OWNER.prices;
  if (pathname === '/costing') return OWNER.costing;
  return OWNER.shell;
}
export function requiredRecordsReady(read, uid, scope, windowKey = '') {
  return !scope.records.length || (read.uid === uid && read.scope === scope.key && read.window === windowKey && scope.records.every(key => read.ready.includes(key)));
}
