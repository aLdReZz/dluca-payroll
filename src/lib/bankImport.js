import Papa from 'papaparse';

// Month name → 0-based index
const MONTHS = {
  jan: 0, feb: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5,
  jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

// Parse a bank date → yyyy-MM-dd. Handles two formats:
//  1. Numeric  "M/D/YYYY" or "MM/DD/YY"  (e.g. 12/4/2025, 1/2/2026)
//  2. Month-name "Dec 04", "Dec9", "March 02", "April 1"
//     (year inferred: Nov/Dec = 2025, else 2026)
function parseBankDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();

  // Format 1 — numeric M/D/Y
  const num = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (num) {
    let [, mm, dd] = num;
    let month = parseInt(mm, 10), day = parseInt(dd, 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    // This statement spans Nov 2025 – May 2026. Infer the year from the month
    // (the source file has typos like 12/29/2026 that should be 2025).
    const year = month >= 11 ? 2025 : 2026;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // Format 2 — month name + day
  const m = s.match(/([A-Za-z]+)\.?\s*0*(\d{1,2})/);
  if (!m) return null;
  const key = m[1].toLowerCase();
  const mon = MONTHS[key] ?? MONTHS[key.slice(0, 3)];
  if (mon === undefined) return null;
  const day = parseInt(m[2], 10);
  if (!day || day > 31) return null;
  const year = mon >= 10 ? 2025 : 2026; // Nov(10), Dec(11) → 2025
  return `${year}-${String(mon + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function num(raw) {
  if (raw == null) return 0;
  const n = parseFloat(String(raw).replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
}

// Parse an RCBC-style bank statement CSV.
// Columns: DATE, TRANSACTION, DEBIT, CREDIT, BALANCE, REMARKS, NOTE
// Returns ledger entries WITHOUT category (left blank) and WITHOUT account
// (the caller assigns the active account).
export function parseBankCSV(text) {
  const { data } = Papa.parse(text, { header: true, skipEmptyLines: true });
  const out = [];

  for (const row of data) {
    // Header keys may have trailing spaces ("DEBIT ")
    const getField = (name) => {
      const key = Object.keys(row).find(k => k.trim().toUpperCase() === name);
      return key ? row[key] : '';
    };

    const date   = parseBankDate(getField('DATE'));
    const debit  = num(getField('DEBIT'));
    const credit = num(getField('CREDIT'));
    if (!date) continue;                 // skip header/blank/balance-only rows
    if (debit === 0 && credit === 0) continue;

    const txn     = String(getField('TRANSACTION') || '').trim();
    const remarks = String(getField('REMARKS') || '').trim();

    const combined = (txn + ' ' + remarks).toUpperCase();
    // Grab/GHL payouts — money in but NET of fees. Flag so the UI can suggest
    // logging the fee, and pre-categorize by platform.
    const isGrab = combined.includes('GRAB') || (combined.includes('PESONET'));
    const isGHL  = combined.includes('GHL');
    const platformPayout = (isGrab || isGHL) && credit > 0;

    out.push({
      date,
      type: credit > 0 ? 'income' : 'expense',
      payee: txn,
      description: remarks && remarks.toLowerCase() !== 'checked' ? remarks : '',
      category: platformPayout ? (isGHL ? 'Sales - GHL' : 'Sales - GrabFood') : '',
      amount: credit > 0 ? credit : debit,
      status: 'cleared',                 // bank export is already reconciled
      ...(platformPayout ? { platformPayout: true } : {}),
    });
  }

  return out;
}
