const { CORE_BACKUP_KEYS, RECORD_BACKUP_KEYS } = require('./dataSchema.cjs');

const STATUS_PATH = 'app_data/dataHealth';
const SAMPLE_LIMIT = 5;

const text = value => String(value ?? '').trim().toLowerCase();
const money = value => Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : '';
const recordId = row => String(row?.id || row?._schedKey || row?.receiptNo || '').slice(0, 120);
const shouldPublish = (currentStartedAt, nextStartedAt) => String(currentStartedAt || '') <= String(nextStartedAt || '');

function duplicateGroups(rows, keyFor) {
  const groups = new Map();
  for (const row of rows || []) {
    const key = keyFor(row);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(recordId(row));
  }
  return [...groups.values()].filter(group => group.length > 1);
}

function issue(code, section, count, message, samples = [], severity = 'review') {
  return { code, section, count, message, severity, samples: samples.slice(0, SAMPLE_LIMIT) };
}

function analyzeDataHealth(data, { priorCounts = {}, staffRoles = [], historicalEmployeeIds = [], historicalEmployeeNames = [], deletedStockItemIds = [], employeeHistoryStartedAt = '' } = {}) {
  const rows = Object.fromEntries([...CORE_BACKUP_KEYS, ...RECORD_BACKUP_KEYS].map(key => [key, Array.isArray(data?.[key]) ? data[key] : []]));
  const counts = Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, value.length]));
  const issues = [];
  const employeeIds = new Set(rows.employees.map(row => String(row.id)));
  const employeeNames = new Set(rows.employees.flatMap(row => [row.attendanceKey, row.nickname, row.firstName, row.name].map(text).filter(Boolean)));
  const knownEmployeeIds = new Set([...employeeIds, ...historicalEmployeeIds.map(String)]);
  const knownEmployeeNames = new Set([...employeeNames, ...historicalEmployeeNames.map(text).filter(Boolean)]);
  const saleIds = new Set(rows.transactions.map(row => String(row.id)));
  const saleIdsWithItems = new Set(rows.lineItems.map(row => String(row.txId)));
  const stockIds = new Set(rows.stockItems.map(row => String(row.id)));
  const knownStockIds = new Set([...stockIds, ...deletedStockItemIds.map(String)]);

  const orphanItems = rows.lineItems.filter(row => !saleIds.has(String(row.txId)));
  if (orphanItems.length) issues.push(issue('orphan-sales-items', 'lineItems', orphanItems.length, 'Sales detail lines refer to receipts that are missing.', orphanItems.map(row => row.txId), 'error'));
  const salesWithoutItems = rows.transactions.filter(row => !saleIdsWithItems.has(String(row.id)));
  if (salesWithoutItems.length) issues.push(issue('sales-without-items', 'transactions', salesWithoutItems.length, 'Receipts are missing item-level detail. Their saved receipt totals and costs remain available.', salesWithoutItems.map(recordId)));

  const unknownSchedules = rows.staffRecords.filter(row => row._isSchedule && !knownEmployeeIds.has(String(row.empId)));
  if (unknownSchedules.length) issues.push(issue('unknown-schedule-employees', 'staffRecords', unknownSchedules.length, 'Schedules refer to employees that are missing.', unknownSchedules.map(recordId), 'error'));
  const unknownAttendance = rows.staffRecords.filter(row => {
    if (row._isSchedule || !row.staff || knownEmployeeNames.has(text(row.staff))) return false;
    const date = row.inDate || row.outDate || row.breakInDate || row.breakOutDate || '';
    return !employeeHistoryStartedAt || !date || date >= employeeHistoryStartedAt;
  });
  if (unknownAttendance.length) issues.push(issue('unknown-attendance-employees', 'staffRecords', unknownAttendance.length, 'Recent attendance rows use staff names that do not match the current roster or employee history.', unknownAttendance.map(row => `${row.staff} ${row.inDate || ''}`.trim())));
  const unknownPayslips = rows.publishedPayslips.filter(row => !employeeIds.has(String(row.employeeId)));
  if (unknownPayslips.length) issues.push(issue('unknown-payslip-employees', 'publishedPayslips', unknownPayslips.length, 'Payslips refer to employees that are missing.', unknownPayslips.map(recordId), 'error'));
  const unknownStockLogs = rows.stockLogs.filter(row => !knownStockIds.has(String(row.stockItemId)));
  if (unknownStockLogs.length) issues.push(issue('unknown-stock-items', 'stockLogs', unknownStockLogs.length, 'Stock history refers to inventory items that are missing.', unknownStockLogs.map(recordId)));
  const unknownStaffAccounts = staffRoles.filter(row => row.role === 'staff' && row.employeeId && !employeeIds.has(String(row.employeeId)));
  if (unknownStaffAccounts.length) issues.push(issue('unknown-staff-account-employees', 'user_roles', unknownStaffAccounts.length, 'Staff logins refer to employees that are missing.', unknownStaffAccounts.map(recordId), 'error'));

  const duplicates = [
    ['duplicate-sales', 'transactions', duplicateGroups(rows.transactions, row => {
      const receipt = text(row.receiptNo);
      return receipt && row.date ? `${text(row.date)}|${receipt}|${money(row.total)}|${text(row.paymentType)}` : '';
    }), 'Receipts have the same date, receipt number, amount and payment method.'],
    ['duplicate-attendance', 'staffRecords', duplicateGroups(rows.staffRecords.filter(row => !row._isSchedule && (row.inTime || row.outTime)), row => `${text(row.staff)}|${row.inDate || ''}|${text(row.inTime)}|${row.outDate || ''}|${text(row.outTime)}`), 'Clock records have identical staff, date and times.'],
    ['duplicate-payslips', 'publishedPayslips', duplicateGroups(rows.publishedPayslips, row => row.employeeId && row.start && row.end ? `${row.employeeId}|${row.start}|${row.end}` : ''), 'More than one payslip exists for the same employee and pay period.'],
    ['duplicate-ledger-entries', 'ledgerEntries', duplicateGroups(rows.ledgerEntries.filter(row => !row.excluded), row => {
      if (row.sourceSpreadsheetId && row.sourceSheet && row.sourceRow != null) return `source|${row.sourceSpreadsheetId}|${row.sourceSheet}|${row.sourceRow}`;
      return row.date && row.type && row.amount != null ? `${row.date}|${row.type}|${text(row.account)}|${text(row.toAccount)}|${money(row.amount)}|${text(row.payee)}|${text(row.description)}|${text(row.category)}` : '';
    }), 'Accounting entries have identical dates, amounts and descriptions. Review before removing anything.'],
  ];
  for (const [code, section, groups, message] of duplicates) if (groups.length) {
    issues.push(issue(code, section, groups.reduce((total, group) => total + group.length, 0), message, groups.map(group => group.join(', '))));
  }

  for (const [section, previous] of Object.entries(priorCounts || {})) {
    if (!Number.isInteger(previous) || !Number.isInteger(counts[section]) || counts[section] >= previous) continue;
    issues.push(issue('record-count-decreased', section, previous - counts[section], `${section} has fewer records than the previous automatic backup. Confirm that the deletion was intentional.`, [`${previous} → ${counts[section]}`]));
  }

  const errorCount = issues.filter(item => item.severity === 'error').reduce((total, item) => total + item.count, 0);
  const reviewCount = issues.filter(item => item.severity !== 'error').reduce((total, item) => total + item.count, 0);
  return { status: issues.length ? 'attention' : 'healthy', counts, issues, errorCount, reviewCount };
}

async function readCurrentData(db) {
  const safety = require('./dataSafety.cjs');
  const data = {};
  for (const key of CORE_BACKUP_KEYS) data[key] = (await safety.readCore(db, key)).items;
  for (const key of RECORD_BACKUP_KEYS) {
    const snapshot = await db.collection(key).get();
    data[key] = snapshot.docs.map(document => ({ ...document.data(), id: document.id }));
  }
  return data;
}

async function readStaffRoles(db) {
  const snapshot = await db.collection('user_roles').get();
  return snapshot.docs.map(document => ({ ...document.data(), id: document.id }));
}

async function readHistoricalReferences(db) {
  const actions = ['employee_edit', 'employee_archive', 'employee_reactivate', 'stock_item_delete'];
  const snapshot = await db.collection('audit_log').where('action', 'in', actions).get();
  const historicalEmployeeIds = new Set();
  const historicalEmployeeNames = new Set();
  const deletedStockItemIds = new Set();
  let employeeHistoryStartedAt = '';
  for (const document of snapshot.docs) {
    const row = document.data();
    const id = row?.details?.id;
    if (row.action === 'stock_item_delete') {
      if (id != null) deletedStockItemIds.add(String(id));
      continue;
    }
    if (id != null) historicalEmployeeIds.add(String(id));
    const auditDate = String(row.timestamp?.toDate?.()?.toISOString?.() || row.timestamp || '').slice(0, 10);
    if (auditDate && (!employeeHistoryStartedAt || auditDate < employeeHistoryStartedAt)) employeeHistoryStartedAt = auditDate;
    const name = String(row.target || '').replace(/\s+Employee$/i, '').trim();
    if (!name) continue;
    historicalEmployeeNames.add(name);
    historicalEmployeeNames.add(name.split(/\s+/)[0]);
  }
  return {
    historicalEmployeeIds: [...historicalEmployeeIds],
    historicalEmployeeNames: [...historicalEmployeeNames],
    deletedStockItemIds: [...deletedStockItemIds],
    employeeHistoryStartedAt,
  };
}

async function previousAutoCounts(db, currentBackupId) {
  const snapshot = await db.collection('backups').where('auto', '==', true).get();
  const indexes = snapshot.docs
    .filter(document => document.id !== currentBackupId && !document.id.includes('__') && document.data().sections)
    .map(document => ({ id: document.id, ...document.data() }))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return Object.fromEntries(Object.entries(indexes[0]?.sections || {}).map(([key, value]) => [key, value.count]));
}

async function statusDocument(db) {
  const snapshot = await db.doc(STATUS_PATH).get();
  return snapshot.exists ? snapshot.data() : null;
}

async function publishHealthStatus(db, report) {
  const ref = db.doc(STATUS_PATH);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : {};
    if (!shouldPublish(current.healthStartedAt, report.healthStartedAt)) return current;
    const next = { ...current, ...report };
    transaction.set(ref, report, { merge: true });
    return next;
  });
}

async function recordBackupSuccess(db, backup, startedAt) {
  const ref = db.doc(STATUS_PATH);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : {};
    if (!shouldPublish(current.backupStartedAt, startedAt)) return current;
    const update = { backup, backupStartedAt: startedAt, lastBackupFailure: null };
    transaction.set(ref, update, { merge: true });
    return { ...current, ...update };
  });
}

async function restoreStatus(db) {
  const snapshot = await db.doc('app_data/maintenance').get();
  if (!snapshot.exists) return null;
  const state = snapshot.data();
  return {
    active: Boolean(state.active),
    status: state.status || (state.active ? 'in progress' : 'idle'),
    startedAt: state.startedAt || null,
    finishedAt: state.finishedAt || null,
    backupId: state.backupId || null,
    safetyBackupId: state.safetyBackupId || null,
  };
}

async function runHealthCheck(db, { backupId = null, mode = 'manual' } = {}) {
  const safety = require('./dataSafety.cjs');
  const healthStartedAt = new Date().toISOString();
  let data;
  let backup = null;
  if (backupId) {
    data = await safety.loadBackup(db, backupId);
    const index = await db.doc(`backups/${backupId}`).get();
    const meta = index.data();
    backup = { id: backupId, createdAt: meta.createdAt, sizeKB: meta.sizeKB, version: meta.version, verified: true, sectionCount: Object.keys(meta.sections || {}).length };
    await recordBackupSuccess(db, backup, healthStartedAt);
  } else data = await readCurrentData(db);
  const [staffRoles, priorCounts, historicalReferences] = await Promise.all([
    readStaffRoles(db),
    backupId ? previousAutoCounts(db, backupId) : Promise.resolve({}),
    readHistoricalReferences(db),
  ]);
  const analysis = analyzeDataHealth(data, { staffRoles, priorCounts, ...historicalReferences });
  const checkedAt = new Date().toISOString();
  const report = {
    ...analysis,
    checkedAt,
    healthStartedAt,
    checkMode: mode,
    lastHealthFailure: null,
    ...(backup ? { backup, backupStartedAt: healthStartedAt, lastBackupFailure: null } : {}),
  };
  const published = await publishHealthStatus(db, report);
  return { ...published, restore: await restoreStatus(db) };
}

async function recordFailure(db, field, startedField, startedAt, error) {
  const ref = db.doc(STATUS_PATH);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : {};
    if (!shouldPublish(current[startedField], startedAt)) return current;
    const update = {
      [startedField]: startedAt,
      [field]: { at: new Date().toISOString(), message: String(error?.message || error || 'Automated check failed').slice(0, 500) },
    };
    transaction.set(ref, update, { merge: true });
    return { ...current, ...update };
  });
}

async function recordBackupFailure(db, error, startedAt = new Date().toISOString()) {
  return recordFailure(db, 'lastBackupFailure', 'backupStartedAt', startedAt, error);
}

async function recordHealthFailure(db, error, startedAt = new Date().toISOString()) {
  return recordFailure(db, 'lastHealthFailure', 'healthStartedAt', startedAt, error);
}

async function recordRestore(db, details) {
  await db.doc(STATUS_PATH).set({
    lastRestore: { ...details, at: new Date().toISOString() },
    restore: await restoreStatus(db),
  }, { merge: true });
}

async function getDataHealthStatus(db) {
  return { report: await statusDocument(db), restore: await restoreStatus(db) };
}

module.exports = { analyzeDataHealth, shouldPublish, readCurrentData, runHealthCheck, recordBackupFailure, recordHealthFailure, recordRestore, getDataHealthStatus };
