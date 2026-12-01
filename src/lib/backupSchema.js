// Keep this schema in sync with functions/dataSchema.cjs (tested).
const CORE_BACKUP_KEYS = ['employees', 'staffRecords', 'transactions', 'lineItems'];
const RECORD_BACKUP_KEYS = ['expenses', 'incomeEntries', 'otApprovals', 'lateForgivenKeys', 'pricelist', 'stockItems', 'stockLogs', 'recipes', 'holidays', 'ledgerEntries', 'chartOfAccounts', 'accountSettings', 'reconciliations', 'scManualMinutes', 'publishedPayslips'];
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const validSalesDate = value => {
  if (validDate(value)) return true;
  const match = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(value || '');
  if (!match) return false;
  const month = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(match[2]);
  return month >= 0 && validDate(`${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1].padStart(2, '0')}`);
};
function validateBackupSections(version, data) {
  if (version !== 3 && version !== 4) throw new Error('Older backups use legacy storage and require a reviewed migration before restore. Current data has not been changed.');
  if (!data || typeof data !== 'object' || !Object.keys(data).length) throw new Error('Backup contains no sections.');
  for (const [key, rows] of Object.entries(data)) {
    if (![...CORE_BACKUP_KEYS, ...RECORD_BACKUP_KEYS].includes(key)) throw new Error(`Unknown backup section: ${key}`);
    if (!Array.isArray(rows)) throw new Error(`Invalid backup section: ${key}`);
    const ids = new Set();
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`Invalid record in ${key}`);
      const needsId = RECORD_BACKUP_KEYS.includes(key) || ['employees', 'transactions'].includes(key);
      if (needsId && (typeof row.id !== 'string' || !row.id || row.id.includes('/') || ids.has(row.id))) throw new Error(`Invalid or duplicate document ID in ${key}`);
      ids.add(row.id);
      for (const [field, value] of Object.entries(row)) {
        if (value === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new Error(`Invalid ${key}.${field}`);
      }
      const moneyFields = { ledgerEntries: ['amount'], expenses: ['amount'], incomeEntries: ['amount'], transactions: ['total'], stockLogs: ['quantity'], stockItems: ['currentStock'], accountSettings: ['startingBalance'] };
      for (const field of moneyFields[key] || []) if (typeof row[field] !== 'number' || !Number.isFinite(row[field])) throw new Error(`Invalid money/quantity in ${key}.${field}`);
      if (key === 'transactions' && !validSalesDate(row.date)) throw new Error('Invalid sales date.');
      if (['ledgerEntries', 'expenses', 'incomeEntries', 'holidays'].includes(key) && !validDate(row.date) && !(key === 'ledgerEntries' && row.excluded && row.reviewRequired)) throw new Error(`Invalid date in ${key}`);
      if (key === 'ledgerEntries' && (!['income', 'expense', 'transfer'].includes(row.type) || !['cash', 'gcash', 'rcbc'].includes(row.account))) throw new Error('Invalid accounting transaction type or account.');
      if (key === 'employees' && (!(row.firstName || row.name) || (row.rate != null && (typeof row.rate !== 'number' || row.rate < 0)))) throw new Error('Invalid employee record.');
      if (key === 'staffRecords' && !(row._isSchedule ? row._schedKey && row.empId && validDate(row.weekStart) : row.staff && (validDate(row.inDate) || (row.inDate === '' && !row.inTime && !row.outTime && !row.outDate && row.paidMinutes === 0)))) throw new Error('Invalid attendance record.');
      if (key === 'lineItems' && (!row.txId || typeof row.quantity !== 'number' || !Number.isFinite(row.quantity))) throw new Error('Invalid sales line item.');
      if (key === 'chartOfAccounts' && (!row.name || !['Revenue', 'Expense', 'COGS', 'Operating Expense', 'Cost of Goods Sold', 'Asset', 'Liability', 'Equity', 'Other Income', 'Other Expense'].includes(row.type))) throw new Error('Invalid chart-of-accounts record.');
      if (key === 'stockLogs' && (!row.stockItemId || !['in', 'out', 'adjust'].includes(row.type) || row.quantity < 0)) throw new Error('Invalid stock log.');
      if (key === 'stockItems' && (!row.name || row.currentStock < 0)) throw new Error('Invalid stock item.');
      if (key === 'scManualMinutes' && (!validDate(row.date) || !row.minutes || typeof row.minutes !== 'object' || Object.values(row.minutes).some(n => !Number.isFinite(n) || n < 0 || n > 1440))) throw new Error('Invalid SC minutes.');
      if (key === 'publishedPayslips' && (!row.employeeId || !validDate(row.start) || !validDate(row.end) || !row.ep || !Number.isFinite(row.ep.netSalary) || row.ep.emp?.id !== row.employeeId)) throw new Error('Invalid published payslip.');
    }
  }
  if (data.transactions && data.lineItems) {
    const sales = new Set(data.transactions.map(row => row.id));
    if (data.lineItems.some(row => !sales.has(row.txId))) throw new Error('A sales line item refers to a missing transaction. Restore sales and line items together.');
  }
  // Historical stock logs can already be orphaned by older releases. Keep
  // these read-only audit records; stock mutations reject missing items.

}
function chunkBackupItems(items, maxBytes = 250000) {
  const chunks = []; let current = [], bytes = 2;
  for (const item of items) {
    const size = new TextEncoder().encode(JSON.stringify(item)).length + 1;
    if (size > maxBytes) throw new Error('A backup record is too large to save safely.');
    if (current.length && bytes + size > maxBytes) { chunks.push(current); current = []; bytes = 2; }
    current.push(item); bytes += size;
  }
  if (current.length) chunks.push(current);
  return chunks;
}
export { CORE_BACKUP_KEYS, RECORD_BACKUP_KEYS, validateBackupSections, chunkBackupItems };
