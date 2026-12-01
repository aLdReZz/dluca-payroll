import Papa from 'papaparse';
import { validEntryDate } from './profitLoss.js';

const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
export function parseBankDate(raw) {
  const text = String(raw || '').trim();
  if (validEntryDate(text)) return text;
  let year, month, day;
  const numeric = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  const named = text.match(/^([a-z]+)\.?\s*(\d{1,2})(?:,?\s+)(\d{4})$/i);
  if (numeric) [, month, day, year] = numeric;
  else if (named) {
    month = MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) + 1;
    day = named[2]; year = named[3];
  } else return null;
  if (String(year).length === 2) year = 2000 + Number(year);
  const result = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return validEntryDate(result) ? result : null;
}

function amount(raw) {
  const text = String(raw ?? '').trim();
  if (!text || text === '-') return 0;
  const clean = text.replace(/^[₱$]\s*/, '').replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) throw new Error('amounts must be positive numbers with up to two decimal places');
  const value = Number(clean);
  if (!Number.isSafeInteger(Math.round(value * 100))) throw new Error('amount is too large');
  return value;
}

// No implicit year corrections or guessed revenue categories. A malformed money
// row rejects the file rather than silently dropping part of the statement.
export function parseBankCSV(text) {
  const { data, errors, meta } = Papa.parse(text, { header: true, skipEmptyLines: 'greedy', transformHeader: h => h.trim().toUpperCase() });
  if (errors.length) throw new Error(`CSV format error: ${errors[0].message}`);
  if (!['DATE', 'DEBIT', 'CREDIT'].every(field => meta.fields?.includes(field))) {
    throw new Error('Required columns: DATE, DEBIT, CREDIT. Dates need an explicit year.');
  }
  const out = [];
  for (const [index, row] of data.entries()) {
    try {
      const debit = amount(row.DEBIT), credit = amount(row.CREDIT);
      if (!debit && !credit) continue;
      if (debit && credit) throw new Error('both debit and credit contain amounts');
      const date = parseBankDate(row.DATE);
      if (!date) throw new Error('enter a valid date including the year (YYYY-MM-DD or M/D/YYYY)');
      const remarks = String(row.REMARKS || '').trim();
      out.push({ date, type: credit ? 'income' : 'expense',
        payee: String(row.TRANSACTION || '').trim(),
        description: remarks.toLowerCase() === 'checked' ? '' : remarks,
        category: '', amount: credit || debit, status: 'cleared' });
    } catch (error) { throw new Error(`Row ${index + 2}: ${error.message}`, { cause: error }); }
  }
  return out;
}
