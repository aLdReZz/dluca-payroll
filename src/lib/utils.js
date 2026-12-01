import { parse } from 'date-fns';
export { uid, getEmployeeDisplayName, getEmployeeMatchKey } from './identityUtils.js';
import { normalizeDate } from './csvParsers.js';
export { parseTransactionsCSV, parseStaffCSV, parseLegacyAttendanceCSV } from './csvParsers.js';

// ─── Format currency ─────────────────────────────────────────
export function peso(n) {
  if (n == null || isNaN(n)) return '₱0.00';
  return '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ─── Unit conversion for pricelist / costing ──────────────────
const UNIT_CONVERSION = {
  kg:    { label: 'per g',    factor: 1000 },
  L:     { label: 'per ml',   factor: 1000 },
  g:     { label: 'per g',    factor: 1 },
  ml:    { label: 'per ml',   factor: 1 },
  pc:    { label: 'per pc',   factor: 1 },
  pack:  { label: 'per pack', factor: 1 },
  bag:   { label: 'per bag',  factor: 1 },
  box:   { label: 'per box',  factor: 1 },
  dozen: { label: 'per pc',   factor: 12 },
};

const UNIT_OPTIONS = [
  { value: 'kg',    label: 'Kilogram (kg)' },
  { value: 'g',     label: 'Gram (g)' },
  { value: 'L',     label: 'Liter (L)' },
  { value: 'ml',    label: 'Milliliter (ml)' },
  { value: 'pc',    label: 'Piece (pc)' },
  { value: 'pack',  label: 'Pack' },
  { value: 'bag',   label: 'Bag' },
  { value: 'box',   label: 'Box' },
  { value: 'dozen', label: 'Dozen' },
  { value: 'can',   label: 'Can' },
];

export function getPricePerBaseUnit(qty, unit, price) {
  const conv = UNIT_CONVERSION[unit];
  if (!conv) return { price: 0, label: 'per unit' };
  const totalBaseUnits = (qty || 0) * conv.factor;
  if (totalBaseUnits <= 0) return { price: 0, label: conv.label };
  return { price: price / totalBaseUnits, label: conv.label };
}

export function getUnitLabel(unit) {
  return UNIT_CONVERSION[unit]?.label || 'per unit';
}

export { UNIT_CONVERSION, UNIT_OPTIONS };

// ─── Parse SC Manual Minutes CSV ──────────────────────────────
// Columns: Employee Name, Date, Minutes
// Special sentinel "__ghost__" overrides ghost minutes for that date.
export function parseSCManualCSV(parsedRows) {
  const manualMinutes = {};
  const errors = [];

  for (let i = 0; i < parsedRows.length; i++) {
    const row = parsedRows[i];
    const name = (row['Employee Name'] || row['Employee'] || '').trim();
    const dateRaw = (row['Date'] || '').trim();
    const minsRaw = (row['Minutes'] || '').trim();

    if (!name) { errors.push(`Row ${i + 2}: missing employee name`); continue; }
    if (!dateRaw) { errors.push(`Row ${i + 2}: missing date`); continue; }
    if (!minsRaw) { errors.push(`Row ${i + 2}: missing minutes`); continue; }

    const dateStr = normalizeDate(dateRaw);
    if (!dateStr || dateStr === dateRaw) {
      // normalizeDate gave up — check if it returned a valid yyyy-MM-dd
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        errors.push(`Row ${i + 2}: could not parse date "${dateRaw}"`);
        continue;
      }
    }

    const mins = parseFloat(minsRaw);
    if (isNaN(mins) || mins < 0) {
      errors.push(`Row ${i + 2}: invalid minutes "${minsRaw}"`);
      continue;
    }
    if (mins > 1440) {
      errors.push(`Row ${i + 2}: minutes ${mins} exceeds 1440 (capped)`);
    }

    if (!manualMinutes[dateStr]) manualMinutes[dateStr] = {};
    manualMinutes[dateStr][name] = Math.min(mins, 1440);
  }

  return { manualMinutes, errors };
}

// ─── Compute dashboard metrics ────────────────────────────────
export function computeMetrics(transactions) {
  let grossSales   = 0;
  let cogs         = 0;
  let serviceCharge = 0;

  for (const tx of transactions) {
    if (tx.refunded) continue;
    grossSales    += tx.total;
    cogs          += tx.totalCost;
    serviceCharge += tx.serviceAmount;
  }

  const netSales    = grossSales - serviceCharge;
  const grossProfit = netSales - cogs;

  return { grossSales, netSales, cogs, serviceCharge, grossProfit };
}

// ─── Date range helpers ───────────────────────────────────────
import { startOfDay, endOfDay, startOfWeek, endOfWeek,
         startOfMonth, endOfMonth, startOfQuarter, endOfQuarter,
         startOfYear, endOfYear, subWeeks, subMonths, subQuarters,
         isWithinInterval, isValid, subDays } from 'date-fns';

// ─── Philippine Standard Time helpers (UTC+8) ─────────────────
// Forces all date-range calculations to use PST regardless of
// what timezone the user's browser/device is configured for.
const PHT_OFFSET_MS = 8 * 60 * 60 * 1000; // 8 hours in ms

function nowPHT() {
  // Convert current instant to a Date whose getFullYear/getMonth/getDate
  // return the Philippine local values, even in non-PHT browsers.
  const utcMs = Date.now() + new Date().getTimezoneOffset() * 60_000;
  return new Date(utcMs + PHT_OFFSET_MS);
}

// ─── Robust Utak date parser ───────────────────────────────────
// Handles all formats Utak may export: "31 Aug 2025", "Aug 31 2025",
// "8/31/2025", "2025-08-31", "31 08 2025", "08 31 2025", etc.
export function parseUTakDate(dateStr) {
  if (!dateStr) return null;
  const s = dateStr.trim();
  if (!s) return null;

  const FORMATS = [
    'd MMM yyyy',   // 31 Aug 2025  ← primary Utak format
    'MMM d yyyy',   // Aug 31 2025
    'MMM d, yyyy',  // Aug 31, 2025
    'MM/dd/yyyy',   // 08/31/2025
    'M/d/yyyy',     // 8/31/2025
    'yyyy-MM-dd',   // 2025-08-31
    'MM dd yyyy',   // 08 31 2025
    'M d yyyy',     // 8 31 2025
    'dd MM yyyy',   // 31 08 2025
  ];

  for (const fmt of FORMATS) {
    try {
      const d = parse(s, fmt, new Date());
      if (isValid(d)) return d;
    } catch { /* try next */ }
  }
  // Native fallback
  const native = new Date(s);
  return isValid(native) ? native : null;
}

export const DATE_RANGES = [
  { label: 'All Dates',      key: 'all_dates' },
  { label: 'Today',          key: 'today' },
  { label: 'Yesterday',      key: 'yesterday' },
  { label: 'This Week',      key: 'this_week' },
  { label: 'Last Week',      key: 'last_week' },
  { label: 'This Month',     key: 'this_month' },
  { label: 'Last Month',     key: 'last_month' },
  { label: 'This Quarter',   key: 'this_quarter' },
  { label: 'Last Quarter',   key: 'last_quarter' },
  { label: 'This Year',      key: 'this_year' },
  { label: 'Custom Range',   key: 'custom' },
];

export function getDateRange(key, customStart, customEnd) {
  const now = nowPHT(); // ← always Philippine Standard Time
  switch (key) {
    case 'all_dates':   return { start: new Date(0), end: new Date('2999-12-31'), allDates: true };
    case 'today':       return { start: startOfDay(now), end: endOfDay(now) };
    case 'yesterday': { const y = subDays(now,1); return { start: startOfDay(y), end: endOfDay(y) }; }
    case 'this_week':   return { start: startOfWeek(now,{weekStartsOn:1}), end: endOfWeek(now,{weekStartsOn:1}) };
    case 'last_week': { const lw = subWeeks(now,1); return { start: startOfWeek(lw,{weekStartsOn:1}), end: endOfWeek(lw,{weekStartsOn:1}) }; }
    case 'this_month':  return { start: startOfMonth(now), end: endOfMonth(now) };
    case 'last_month': { const lm = subMonths(now,1); return { start: startOfMonth(lm), end: endOfMonth(lm) }; }
    case 'this_quarter': return { start: startOfQuarter(now), end: endOfQuarter(now) };
    case 'last_quarter': { const lq = subQuarters(now,1); return { start: startOfQuarter(lq), end: endOfQuarter(lq) }; }
    case 'this_year':   return { start: startOfYear(now), end: endOfYear(now) };
    case 'custom':
      return {
        start: customStart ? startOfDay(new Date(customStart)) : startOfMonth(now),
        end:   customEnd   ? endOfDay(new Date(customEnd))     : endOfMonth(now),
      };
    default: return { start: startOfMonth(now), end: endOfMonth(now) };
  }
}

export function filterTransactionsByDate(transactions, start, end, allDates) {
  if (allDates) return transactions; // All Dates — skip parsing entirely
  return transactions.filter(tx => {
    if (!tx.date) return false;
    const d = parseUTakDate(tx.date);
    return d && isWithinInterval(d, { start, end });
  });
}

export function filterLineItemsByDate(items, start, end, allDates) {
  if (allDates) return items;
  return items.filter(item => {
    if (!item.date) return false;
    const d = parseUTakDate(item.date);
    return d && isWithinInterval(d, { start, end });
  });
}

// ─── Rate helpers ──────────────────────────────────────────────
/** Returns the hourly rate effective on a given date based on rate history. */
export function getRateForDate(emp, dateStr) {
  const history = emp.rateHistory || [];
  if (history.length === 0) return emp.rate || 0;
  const applicable = history
    .filter(h => h.effectiveDate <= dateStr)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  return applicable.length > 0 ? applicable[0].rate : (emp.rate || 0);
}
