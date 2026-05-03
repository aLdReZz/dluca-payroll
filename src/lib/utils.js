import { parse } from 'date-fns';

// ─── Format currency ─────────────────────────────────────────
export function peso(n) {
  if (n == null || isNaN(n)) return '₱0.00';
  return '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ─── Parse Utak Transactions CSV ─────────────────────────────
// Returns an array of transaction objects (one per unique Transaction ID)
// and an array of line items
export function parseTransactionsCSV(rows) {
  // rows = parsed PapaParse data (array of objects with header keys)
  const txMap = new Map();
  const lineItems = [];

  for (const row of rows) {
    if (!row['Transaction ID']) continue;

    const txId = row['Transaction ID'].toString().trim();
    const date = row['Date']?.trim();
    const time = row['Time']?.trim();
    const receiptNo = row['Receipt No.']?.trim();
    const paymentType = row['Payment Type']?.trim() || '';
    const type = row['Type']?.trim() || '';  // dineIn / takeOut
    const cashier = row['Cashier']?.trim() || '';
    const refunded = row['Refunded']?.toString().trim().toLowerCase() === 'true';

    // Transaction-level totals (only on first row)
    const total = parseFloat(row['Total']) || 0;
    const totalCost = parseFloat(row['Total Cost']) || 0;

    // Service amount (per item, sum per tx later)
    const serviceAmt = parseFloat(row['Service Amount']) || 0;

    if (!txMap.has(txId)) {
      txMap.set(txId, {
        id: txId,
        date,
        time,
        receiptNo,
        paymentType,
        type,
        cashier,
        total,      // Gross Sales contribution
        totalCost,  // COGS
        serviceAmount: serviceAmt,
        refunded,
      });
    } else {
      // Add service amount from subsequent rows
      txMap.get(txId).serviceAmount += serviceAmt;
    }

    // Line item (stored separately — NOT embedded in transaction)
    lineItems.push({
      txId,
      date,
      time,
      category:   row['Category']?.trim() || '',
      item:       row['Item']?.trim() || '',
      option:     row['Option']?.trim() || '',
      quantity:   parseFloat(row['Quantity']) || 0,
      pricePerUnit: parseFloat(row['Price per Unit']) || 0,
      grossPrice:   parseFloat(row['Gross Price']) || 0,
      discountedPrice: parseFloat(row['Discounted Price']) || 0,
      cost:         parseFloat(row['Cost']) || 0,
      refunded,
      cashier,
      type,
      paymentType
    });
  }

  const transactions = Array.from(txMap.values());
  return { transactions, lineItems };
}

// ─── Parse Utak Staff CSV ─────────────────────────────────────
// Normalize any date string Utak might export to 'yyyy-MM-dd'
function normalizeDate(raw) {
  if (!raw) return '';
  const s = raw.trim();
  if (!s) return '';

  // Already ISO: 2026-05-01
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // MM/DD/YYYY or M/D/YYYY  e.g. 05/01/2026 or 5/1/2026
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const [, m, d, y] = mdy;
    return `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  }

  // DD/MM/YYYY  e.g. 01/05/2026
  const dmy = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  }

  // "May 1, 2026" or "May 01, 2026"
  const mname = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s*(\d{4})$/);
  if (mname) {
    const months = { jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12 };
    const mo = months[mname[1].toLowerCase().slice(0,3)];
    if (mo) return `${mname[3]}-${String(mo).padStart(2,'0')}-${mname[2].padStart(2,'0')}`;
  }

  // "1 May 2026"
  const dmname = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmname) {
    const months = { jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12 };
    const mo = months[dmname[2].toLowerCase().slice(0,3)];
    if (mo) return `${dmname[3]}-${String(mo).padStart(2,'0')}-${dmname[1].padStart(2,'0')}`;
  }

  // Fallback: try native Date parse
  const d = new Date(s);
  if (!isNaN(d)) {
    return d.toISOString().slice(0,10);
  }

  return s; // give up, return as-is
}

export function parseStaffCSV(rows) {
  const records = [];

  for (const row of rows) {
    if (!row['Staff']) continue;

    const totalHrs  = parseFloat(row['Total Duration Hours']) || 0;
    const totalMins = parseFloat(row['Total Duration Mins'])  || 0;
    const breakHrs  = parseFloat(row['Total Break Duration Hours']) || 0;
    const breakMins = parseFloat(row['Total Break Duration Mins'])  || 0;

    const paidMinutes = (totalHrs * 60 + totalMins);
    const breakMinutes = (breakHrs * 60 + breakMins);

    const inDate  = normalizeDate(row['In Date']);
    const inTime  = row['In Time']?.trim()  || '';
    const outDate = normalizeDate(row['Out Date']);
    const outTime = row['Out time']?.trim() || '';
    const breakInDate   = normalizeDate(row['Break In Date']);
    const breakInTime   = row['Break In Time']?.trim()  || '';
    const breakOutDate  = normalizeDate(row['Break Out Date']);
    const breakOutTime  = row['Break Out time']?.trim() || '';

    const missingClockOut = inDate && !outDate;

    records.push({
      staff: row['Staff']?.trim(),
      inDate, inTime,
      outDate, outTime,
      breakInDate, breakInTime,
      breakOutDate, breakOutTime,
      paidMinutes,
      breakMinutes,
      missingClockOut
    });
  }
  return records;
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


