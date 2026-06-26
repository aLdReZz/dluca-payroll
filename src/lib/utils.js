import { parse, format } from 'date-fns';

// ─── Collision-proof unique ID ───────────────────────────────
// Date.now() alone collides when two records are created in the same
// millisecond (or on two devices at once) — they'd share an id and silently
// overwrite each other. Appending random base36 makes collisions effectively
// impossible while staying roughly time-sortable.
export function uid(prefix = '') {
  const core = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  return prefix ? `${prefix}-${core}` : core;
}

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

// ─── Employee name helpers ─────────────────────────────────────
/** Returns a display-friendly full name: "firstName lastName" */
export function getEmployeeDisplayName(emp) {
  if (!emp) return '';
  const first = emp.firstName || emp.name || '';
  const last  = emp.lastName || '';
  return last ? `${first} ${last}` : first;
}

/** Returns the key used for matching against staff records: nickname || firstName */
export function getEmployeeMatchKey(emp) {
  if (!emp) return '';
  return emp.nickname || emp.firstName || emp.name || '';
}

// ─── Parse Utak Transactions CSV ─────────────────────────────
// Returns an array of transaction objects (one per unique Transaction ID)
// and an array of line items

// Strip commas, spaces, and currency symbols before parsing
function parseNumber(raw) {
  if (raw == null) return 0;
  const cleaned = String(raw).replace(/[,\s₱$€£]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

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
    const total = parseNumber(row['Total']);
    const totalCost = parseNumber(row['Total Cost']);

    // Service amount (per item, sum per tx later)
    const serviceAmt = parseNumber(row['Service Amount']);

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
      quantity:   parseNumber(row['Quantity']),
      pricePerUnit: parseNumber(row['Price per Unit']),
      grossPrice:   parseNumber(row['Gross Price']),
      discountedPrice: parseNumber(row['Discounted Price']),
      cost:         parseNumber(row['Cost']),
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

// ─── Parse Legacy Attendance CSV (old app format) ─────────────
// Columns: Staff, Date, Scheduled In, Scheduled Out, Actual In, Actual Out
// Returns both staff attendance records AND schedule entries grouped by week

// Normalize any time string ("10:49 AM", "08:29", "18:06") to 12h format: "9:00 AM"
function to12h(t) {
  if (!t) return '';
  t = t.trim();
  // Already 12h?
  const m12 = t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m12) {
    return `${parseInt(m12[1])}:${m12[2]} ${m12[3].toUpperCase()}`;
  }
  // 24h → 12h
  const m24 = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m24) return t;
  let h = parseInt(m24[1]);
  const period = h >= 12 ? 'PM' : 'AM';
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${m24[2]} ${period}`;
}

// Convert to 24h for minute calculations only
function to24h(t) {
  if (!t) return '';
  t = t.trim();
  if (/^\d{2}:\d{2}$/.test(t) && !/am|pm/i.test(t)) return t;
  const m = t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return t;
  let h = parseInt(m[1]);
  if (m[3].toUpperCase() === 'PM' && h !== 12) h += 12;
  if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

function parseMinutes(t) {
  if (!t) return 0;
  const p = t.split(':');
  return parseInt(p[0]) * 60 + parseInt(p[1]);
}

export function parseLegacyAttendanceCSV(rows) {
  const staffRecords = [];
  const schedMap = new Map(); // "empName_weekStart" → { empName, weekStart, schedule }

  for (const row of rows) {
    const name = (row['Staff'] || '').trim();
    const date = (row['Date'] || '').trim();
    const schedIn  = to12h(row['Scheduled In']);
    const schedOut = to12h(row['Scheduled Out']);
    const actualIn  = (row['Actual In'] || '').trim();
    const actualOut = (row['Actual Out'] || '').trim();
    if (!name || !date) continue;

    // ── Schedule ──
    if (schedIn || schedOut) {
      const d = new Date(date + 'T00:00:00');
      const dayIdx = (d.getDay() + 6) % 7; // Mon=0
      const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dayIdx];
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - dayIdx);
      const ws = format(weekStart, 'yyyy-MM-dd');
      const key = `${name}_${ws}`;
      if (!schedMap.has(key)) {
        schedMap.set(key, {
          empName: name,
          weekStart: ws,
          schedule: {
            Mon: { isOff: true, in: '', out: '' },
            Tue: { isOff: true, in: '', out: '' },
            Wed: { isOff: true, in: '', out: '' },
            Thu: { isOff: true, in: '', out: '' },
            Fri: { isOff: true, in: '', out: '' },
            Sat: { isOff: true, in: '', out: '' },
            Sun: { isOff: true, in: '', out: '' },
          },
        });
      }
      schedMap.get(key).schedule[dow] = { isOff: false, in: schedIn, out: schedOut };
    }

    // ── Attendance record ──
    if (actualIn || actualOut) {
      const in12  = to12h(actualIn);
      const out12 = to12h(actualOut);
      const in24  = to24h(actualIn);
      const out24 = to24h(actualOut);
      let paidMins = 0;
      if (in24 && out24) {
        let diff = parseMinutes(out24) - parseMinutes(in24);
        if (diff < 0) diff += 1440;
        paidMins = Math.max(0, diff);

        // If employee completed the full scheduled shift, cap at scheduled hours
        const schedInStr  = (row['Scheduled In']  || '').trim();
        const schedOutStr = (row['Scheduled Out'] || '').trim();
        if (schedInStr && schedOutStr) {
          const si = parseMinutes(to24h(schedInStr));
          const so = parseMinutes(to24h(schedOutStr));
          let schedDur = so - si;
          if (schedDur < 0) schedDur += 1440;

          const onTime   = parseMinutes(in24) <= si;
          // "Minutes from scheduled-in" handles midnight wrap-around
          let actualFromSi = parseMinutes(out24) - si;
          if (actualFromSi < 0) actualFromSi += 1440;
          const completed = onTime && actualFromSi >= schedDur;

          if (completed) paidMins = schedDur;
        }
      }
      staffRecords.push({
        staff: name,
        inDate: date,
        inTime: in12,
        outDate: date,
        outTime: out12,
        breakInDate: '',
        breakInTime: '',
        breakOutDate: '',
        breakOutTime: '',
        paidMinutes: paidMins,
        breakMinutes: 0,
        missingClockOut: !!actualIn && !actualOut,
      });
    }
  }

  return { staffRecords, scheduleEntries: Array.from(schedMap.values()) };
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