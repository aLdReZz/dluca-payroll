import * as XLSX from 'xlsx';
import { buildProfitLoss, validEntryDate, toCentavos } from './profitLoss.js';
import { classifyRcbcRow, RCBC_RULE_VERSION } from './rcbcRules.js';
import { restaurantSalesName } from './salesCategories.js';

export const HISTORY_SOURCE_ID = '1RUsEB8qaD4fvu2KxAkEb4dEzSt9ybbMwtS_C5lMtbcQ';
export const RCBC_SOURCE_ID = '1YGBfvvyyotuKJbWm_lHcWPyMfnQ41BlR';
const trim = value => String(value ?? '').trim();
const normalize = value => trim(value).toLowerCase().replace(/\s+/g, ' ');
const typeMap = {
  Income: 'Revenue', 'Cost of Goods Sold': 'Cost of Goods Sold', Expenses: 'Operating Expense',
  'Other Income': 'Other Income', 'Other Expense': 'Other Expense',
  'Other Current Assets': 'Asset', 'Fixed Assets': 'Asset', 'Other Current Liabilities': 'Liability', Equity: 'Equity',
  'Review required': 'Asset',
};
const collectionLeaves = ['Cash sales collections', 'GCash sales collections', 'Card sales settlements', 'Grab sales settlements'];
// Two independent 64-bit hashes, deterministic in Node and browser. Identical
// source records get occurrence suffixes so legitimate repeated payments survive.
export function historyHash(text) {
  const mask = (1n << 64n) - 1n;
  let a = 14695981039346656037n, b = 7809847782465536322n;
  for (const character of text) {
    const code = BigInt(character.codePointAt(0));
    a = ((a ^ code) * 1099511628211n) & mask;
    b = ((b ^ code) * 14029467366897019727n) & mask;
  }
  return a.toString(16).padStart(16, '0') + b.toString(16).padStart(16, '0');
}
export const historyCategoryName = path => path.map(trim).filter(Boolean).join(' › ');
export const historyFingerprint = entry => JSON.stringify([entry.account, entry.date, entry.type, toCentavos(entry.amount), normalize(entry.payee)]);
function dateISO(value) {
  if (typeof value === 'number') {
    const date = new Date((Math.floor(value) - 25569) * 86400000);
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0,10) : '';
  }
  if (value instanceof Date) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  const text = trim(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}` : '';
}
function categoryDefinition(path, description = '', sourceReport = '', sourceId = HISTORY_SOURCE_ID) {
  path = restaurantSalesName(historyCategoryName(path)).split(' › ');
  const type = typeMap[path[0]];
  if (!type) throw new Error(`Unrecognized reviewed account type: ${path[0] || '(blank)'}`);
  const salesCollection = path[0] === 'Other Current Assets' && path[1] === 'Sales clearing' && collectionLeaves.includes(path[2]);
  const netSalary = path[0] === 'Other Current Liabilities' && path[1] === 'Staff amounts payable' && path[2] === 'Net salary payments';
  const reportTreatment = salesCollection ? 'cash-sales-collection' : netSalary ? 'cash-payroll-payment' : 'standard';
  return {
    id: `sheet-account-${historyHash(JSON.stringify([sourceId,...path]))}`, name: historyCategoryName(path), type,
    categoryPath: path, sourceSpreadsheetId: sourceId, sourceReport,
    reportTreatment, needsAllocation: path[0] === 'Review required', archived: false,
    description: (type === 'Revenue' && path[1] === 'Restaurant sales' ? 'Enter the full amount received, including service charge. Salary payments include employees’ service-charge shares; no separate deduction is made from sales.' : description) + (salesCollection ? ' Cash-basis P&L: included as sales collected once; UTAK sales are not added.' : netSalary ? ' Cash-basis P&L: included once as salary payments; gross payroll remains subject to reconciliation.' : ''),
  };
}

export function parseReviewedHistory(buffer, sourceId = HISTORY_SOURCE_ID) {
  const workbook = XLSX.read(buffer, { type: 'array' });
  if (workbook.Workbook?.WBProps?.date1904) throw new Error('This import expects 1900-system spreadsheet dates. Export the reviewed Google workbook as XLSX.');
  const entries = [], categories = new Map(), errors = [], occurrence = new Map();
  const chartName = workbook.SheetNames.find(name => normalize(name) === 'chart of accounts');
  if (!chartName && workbook.SheetNames.some(name => normalize(name) === 'rcbc')) return parseRcbcHistory(workbook);
  if (!chartName) throw new Error('Use the reviewed workbook with its Chart of Accounts, Cash and G-Cash tabs.');
  const chartRows = XLSX.utils.sheet_to_json(workbook.Sheets[chartName], { header: 1, defval: '' });
  for (const row of chartRows.slice(1)) {
    if (!trim(row[0])) continue;
    const path = row.slice(0,3).map(trim);
    if (!path[1] || !path[2]) throw new Error(`Incomplete chart category: ${path.join(' / ')}`);
    const category = categoryDefinition(path, trim(row[4]), trim(row[3]), sourceId);
    categories.set(category.name,category);
  }
  for (const [expectedName, account] of [['cash','cash'], ['g-cash','gcash']]) {
    const sheetName = workbook.SheetNames.find(name => normalize(name) === expectedName);
    if (!sheetName) throw new Error(`Missing ${expectedName} tab.`);
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '' });
    const header = rows[0].map(normalize);
    const index = name => header.indexOf(normalize(name));
    const required = ['Date','Category','Sub Category','Sub-Sub Category','Type','Description','Amount','Department','Bank','Classification note'];
    for (const key of required) if (index(key) < 0) throw new Error(`${sheetName}: missing reviewed column ${key}. Legacy workbooks must be reviewed first.`);
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const value = key => row[index(key)] ?? '';
      const rawAmount = value('Amount');
      if (rawAmount === '' || rawAmount == null) continue; // dates without amounts are not transactions
      const amount = typeof rawAmount === 'number' ? rawAmount : Number(trim(rawAmount).replace(/,/g,''));
      const date = dateISO(value('Date'));
      const type = normalize(value('Type'));
      if (!validEntryDate(date) || !Number.isFinite(amount) || amount < 0 || !['income','expense'].includes(type)) {
        errors.push(`${sheetName} row ${i+1}: invalid date, amount or direction.`); continue;
      }
      if (Math.abs(amount * 100 - toCentavos(amount)) > 0.000001) { errors.push(`${sheetName} row ${i+1}: amount has more than two decimal places.`); continue; }
      const sourcePath = ['Category','Sub Category','Sub-Sub Category'].map(key => trim(value(key)));
      const path = restaurantSalesName(historyCategoryName(sourcePath)).split(' › ');
      if (!sourcePath.every(Boolean)) { errors.push(`${sheetName} row ${i+1}: incomplete reviewed category.`); continue; }
      const category = historyCategoryName(path);
      if (!categories.has(category)) categories.set(category,categoryDefinition(path, 'Preserved from the reviewed source transaction.', '', sourceId));
      const base = { account, date, type, amount: toCentavos(amount) / 100, payee: trim(value('Description')) };
      const fingerprint = historyFingerprint(base);
      const ordinal = (occurrence.get(fingerprint) || 0) + 1; occurrence.set(fingerprint,ordinal);
      const id = `sheet-history-${historyHash(JSON.stringify([sourceId,fingerprint,ordinal]))}`;
      const balanceIndex = header.findIndex(h => h.includes('balance (row order)'));
      const rawBalance = row[balanceIndex];
      entries.push({ ...base, id, category, categoryId: categories.get(category).id, toAccount: '', status: 'uncleared', excluded: amount === 0,
        exclusionReason: amount === 0 ? 'Zero-amount source row retained for traceability.' : '',
        description: '', department: trim(value('Department')), classificationNote: trim(value('Classification note')),
        sourceSpreadsheetId: sourceId, sourceSheet: sheetName.trim(), sourceRow: i+1,
        sourceFingerprint: fingerprint, sourceOccurrence: ordinal, sourceCategoryPath: sourcePath,
        sourceOriginalCategoryPath: ['Original Category','Original Sub Category','Original Sub-Sub Category'].map(key => trim(value(key))),
        sourceDirection: trim(value('Type')), sourceBank: trim(value('Bank')),
        sourceRowBalance: typeof rawBalance === 'number' ? rawBalance : null,
      });
    }
  }
  if (errors.length) throw new Error(`Import stopped; source data needs checking:\n${errors.slice(0,10).join('\n')}${errors.length > 10 ? `\n…and ${errors.length-10} more.` : ''}`);
  if (!entries.length) throw new Error('No completed transactions were found.');
  const accounts = [...categories.values()];
  const dates = entries.map(e=>e.date).sort();
  const totals = { cash: 0, gcash: 0 };
  for (const entry of entries) totals[entry.account] += toCentavos(entry.amount) * (entry.type === 'income' ? 1 : -1);
  const report = buildProfitLoss(entries,accounts);
  return { sourceId, entries, categories: accounts, stats: {
    count: entries.length, cashCount: entries.filter(e=>e.account==='cash').length, gcashCount: entries.filter(e=>e.account==='gcash').length,
    zeroRows: entries.filter(e=>e.amount===0).length, start: dates[0], end: dates.at(-1), cashCents: totals.cash, gcashCents: totals.gcash,
    revenueCents: report.revenue, cogsCents: report.cogs, expenseCents: report.operatingExpenses, profitCents: report.profit,
  } };
}

// These eight corrections were explicitly confirmed by the owner on 19 Oct
// 2026. Match the original values as well as the source row; never infer years
// by month or change a new December transaction merely because it is December.
const approvedDates = new Map([
  [53, ['2026-12-29', 'PESONET', 0, 266.25]],
  [54, ['2026-12-29', 'PESONET', 0, 1965]],
  [55, ['2026-12-29', 'PESONET', 0, 1492.50]],
  [56, ['2026-12-29', 'FUND TRANSFER/RCBC', 0, 3480.87]],
  [57, ['2026-12-31', 'Withholding Tax From Interest Earned', 0.68, 0]],
  [58, ['2026-12-31', 'Interest Earned', 0, 3.38]],
  [59, ['2026-12-31', 'Fund Transfer - Instapay 177522', 20000, 0]],
  [60, ['2026-12-31', 'Service Charge - Instapay', 10, 0]],
]);

export function historyAccountTotals(entries) {
  const accountCents = {}, monthAccountCents = {};
  const add = (account, date, cents) => {
    accountCents[account] = (accountCents[account] || 0) + cents;
    const key = `${date.slice(0, 7)}:${account}`;
    monthAccountCents[key] = (monthAccountCents[key] || 0) + cents;
  };
  for (const entry of entries) {
    if (entry.excluded) continue;
    const cents = toCentavos(entry.amount);
    add(entry.account, entry.date, entry.type === 'income' ? cents : -cents);
    if (entry.type === 'transfer') add(entry.toAccount, entry.date, cents);
  }
  return { accountCents, monthAccountCents };
}

export function parseRcbcHistory(workbook) {
  if (workbook.Workbook?.WBProps?.date1904) throw new Error('RCBC requires 1900-system spreadsheet dates.');
  const name = workbook.SheetNames.find(sheet => normalize(sheet) === 'rcbc');
  if (!name) throw new Error('Missing RCBC tab.');
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '' });
  const headers = rows[0]?.map(normalize) || [];
  if (['date','transaction','debit','credit','balance','remarks'].some((key, i) => headers[i] !== key)) throw new Error('RCBC must have Date, Transaction, Debit, Credit, Balance and Remarks in columns A–F.');
  const entries = [], categories = new Map(), occurrences = new Map();
  let balanceCents = 0, correctedDates = 0;
  const money = (value, row) => {
    if (value === '' || value == null) return 0;
    const number = typeof value === 'number' ? value : Number(trim(value).replace(/,/g, ''));
    if (!Number.isFinite(number) || number < 0 || !Number.isSafeInteger(toCentavos(number)) || Math.abs(number * 100 - toCentavos(number)) > 0.000001) throw new Error(`RCBC row ${row}: invalid amount.`);
    return number;
  };
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i], sourceRow = i + 1;
    const debit = money(row[2], sourceRow), credit = money(row[3], sourceRow);
    if (!debit && !credit) continue;
    if (debit && credit) throw new Error(`RCBC row ${sourceRow}: both debit and credit are populated.`);
    const originalDate = dateISO(row[0]), transaction = trim(row[1]), remarks = trim(row[5]);
    if (!validEntryDate(originalDate) || !transaction) throw new Error(`RCBC row ${sourceRow}: missing or invalid date/transaction.`);
    let date = originalDate;
    const approved = approvedDates.get(sourceRow);
    if (approved && originalDate === approved[0] && normalize(transaction) === normalize(approved[1]) && debit === approved[2] && credit === approved[3]) {
      date = originalDate.replace(/^2026/, '2025'); correctedDates++;
    }
    balanceCents += toCentavos(credit) - toCentavos(debit);
    const rawBalance = row[4];
    const sourceBalance = typeof rawBalance === 'number' ? rawBalance : Number(trim(rawBalance).replace(/,/g, ''));
    if (rawBalance === '' || rawBalance == null || !Number.isFinite(sourceBalance) || Math.abs(sourceBalance * 100 - toCentavos(sourceBalance)) > 0.000001 || toCentavos(sourceBalance) !== balanceCents) throw new Error(`RCBC row ${sourceRow}: running balance does not match credits minus debits. Check the source before importing.`);
    const classification = classifyRcbcRow({ transaction, remarks, debit, credit });
    const category = restaurantSalesName(historyCategoryName(classification.categoryPath));
    if (!categories.has(category)) categories.set(category, categoryDefinition(classification.categoryPath, 'RCBC description-based classification. Review source notes before allocation.', '', RCBC_SOURCE_ID));
    const base = { account: 'rcbc', date, type: credit ? 'income' : 'expense', amount: credit || debit, payee: remarks ? `${transaction} · ${remarks}` : transaction };
    const fingerprint = historyFingerprint(base), ordinal = (occurrences.get(fingerprint) || 0) + 1;
    occurrences.set(fingerprint, ordinal);
    entries.push({ ...base, id: `sheet-history-${historyHash(JSON.stringify([RCBC_SOURCE_ID, fingerprint, ordinal]))}`,
      category, categoryId: categories.get(category).id, toAccount: '', status: 'uncleared', excluded: false, description: '',
      department: '', classificationNote: classification.rule + (date !== originalDate ? ' Owner confirmed year corrected from December 2026 to December 2025.' : ''),
      reviewRequired: classification.needsReview, classificationRuleVersion: RCBC_RULE_VERSION,
      sourceSpreadsheetId: RCBC_SOURCE_ID, sourceSheet: name, sourceRow, sourceFingerprint: fingerprint, sourceOccurrence: ordinal,
      sourceCategoryPath: classification.categoryPath, sourceOriginalCategoryPath: [], sourceOriginalDate: originalDate,
      sourceTransaction: transaction, sourceRemarks: remarks, sourceNote: trim(row[6]), sourceDebit: debit, sourceCredit: credit,
      sourceBank: 'RCBC', sourceRowBalance: sourceBalance,
    });
  }
  if (!entries.length) throw new Error('No RCBC monetary transactions found.');
  const dates = entries.map(entry => entry.date).sort(), accounts = [...categories.values()];
  const report = buildProfitLoss(entries, accounts);
  const totals = historyAccountTotals(entries);
  return { sourceId: RCBC_SOURCE_ID, sourceLabel: 'RCBC', entries, categories: accounts, stats: {
    count: entries.length, cashCount: 0, gcashCount: 0, rcbcCount: entries.length, zeroRows: 0,
    start: dates[0], end: dates.at(-1), cashCents: 0, gcashCents: 0, rcbcCents: balanceCents,
    ...totals, correctedDates, reviewCount: entries.filter(entry => entry.reviewRequired).length,
    revenueCents: report.revenue, cogsCents: report.cogs, expenseCents: report.operatingExpenses, profitCents: report.profit,
    netSettlements: true,
  } };
}

export function parseRcbcPaste(text) {
  if (!trim(text)) throw new Error('Paste the RCBC header and transaction rows from columns A–G.');
  const workbook = XLSX.read(text, { type: 'string', raw: true, FS: '\t' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return parseRcbcHistory({ SheetNames: ['RCBC'], Sheets: { RCBC: sheet } });
}

export function planReviewedHistoryImport(parsed, existingEntries = [], existingAccounts = [], archiveUnused = true) {
  const existingById = new Map(existingEntries.map(e=>[e.id,e]));
  const existingNames = new Map(existingAccounts.map(a=>[a.name,a]));
  const accountsToCreate = [], conflicts = [];
  for (const account of parsed.categories) {
    const existing = existingNames.get(account.name) || existingAccounts.find(a=>a.id===account.id);
    if (!existing) accountsToCreate.push(account);
    else if (existing.type !== account.type || (existing.reportTreatment || 'standard') !== account.reportTreatment) conflicts.push(`Category settings differ: ${account.name}`);
  }
  const foreignFingerprints = new Set(existingEntries.filter(e=>e.sourceSpreadsheetId !== parsed.sourceId).map(historyFingerprint));
  const entriesToCreate = parsed.entries.filter(e=>!existingById.has(e.id)).map(entry => ({ ...entry,
    categoryId: existingNames.get(entry.category)?.id || entry.categoryId,
  }));
  const possibleDuplicates = entriesToCreate.filter(e=>foreignFingerprints.has(historyFingerprint(e)));
  const usedNames = new Set(existingEntries.map(e=>e.category));
  const sourceNames = new Set(parsed.categories.map(a=>a.name));
  const accountsToArchive = archiveUnused ? existingAccounts.filter(a=>!a.archived && !a.sourceSpreadsheetId && !usedNames.has(a.name) && !sourceNames.has(a.name)) : [];
  return { entriesToCreate, accountsToCreate, accountsToArchive, conflicts, possibleDuplicates, alreadyImported: parsed.entries.length - entriesToCreate.length };
}
