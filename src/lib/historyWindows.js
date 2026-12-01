const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validHistoryDate(value) {
  if (!ISO_DATE.test(String(value || ''))) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const isoFromParts = (year, month, day) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

export function localIsoDate(value = new Date()) {
  return isoFromParts(value.getFullYear(), value.getMonth() + 1, value.getDate());
}

function shiftIso(value, days) {
  if (!validHistoryDate(value)) return '';
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return isoFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function mondayOf(value) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const offset = (date.getUTCDay() + 6) % 7;
  return shiftIso(value, -offset);
}

export function defaultAttendanceWindow(now = new Date()) {
  const start = mondayOf(localIsoDate(now));
  return { start, end: shiftIso(start, 6) };
}

export function defaultPayrollWindow(now = new Date()) {
  const year = now.getFullYear(), month = now.getMonth() + 1, day = now.getDate();
  const startDay = day <= 15 ? 1 : 16;
  const endDay = day <= 15 ? 15 : new Date(year, month, 0).getDate();
  return { start: isoFromParts(year, month, startDay), end: isoFromParts(year, month, endDay) };
}

export function defaultPnlWindow(search = '', now = new Date()) {
  const params = new URLSearchParams(search);
  if (params.get('all') === '1') return { start: '', end: '' };
  const start = params.get('start') || '';
  const end = params.get('end') || '';
  if (validHistoryDate(start) && validHistoryDate(end) && start <= end) return { start, end };
  const year = now.getFullYear(), month = now.getMonth() + 1;
  return { start: isoFromParts(year, month, 1), end: isoFromParts(year, month, new Date(year, month, 0).getDate()) };
}

export function defaultReconcileWindow(search = '', settings = [], now = new Date()) {
  const params = new URLSearchParams(search);
  const account = ['rcbc', 'cash', 'gcash'].includes(params.get('account')) ? params.get('account') : 'rcbc';
  const requestedEnd = params.get('date');
  const end = validHistoryDate(requestedEnd) ? requestedEnd : localIsoDate(now);
  const savedStart = settings.find(row => row.account === account)?.startingBalanceDate || '';
  return { start: validHistoryDate(savedStart) && savedStart <= end ? savedStart : '', end, account };
}

export function attendanceRecordDate(record) {
  return record?._isSchedule || record?._schedKey ? record.weekStart || String(record._schedKey || '').split('__').pop() : record?.inDate || '';
}

export function attendanceRecordWindow(record) {
  const start = attendanceRecordDate(record);
  return validHistoryDate(start) ? { start, end: record?._isSchedule || record?._schedKey ? shiftIso(start, 6) : start } : null;
}

export function attendanceInWindow(record, window) {
  const { start = '', end = '' } = window || {};
  const recordWindow = attendanceRecordWindow(record);
  if (!recordWindow) return false;
  return (!end || recordWindow.start <= end) && (!start || recordWindow.end >= start);
}

export function filterAttendanceWindow(rows, window) {
  return (rows || []).filter(row => attendanceInWindow(row, window));
}

const MONTHS = Object.freeze({ jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 });

export function transactionIsoDate(value) {
  if (validHistoryDate(value)) return value;
  const match = String(value || '').trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (!match) return '';
  const month = MONTHS[match[2].toLowerCase()];
  if (!month) return '';
  const iso = isoFromParts(Number(match[3]), month, Number(match[1]));
  return validHistoryDate(iso) ? iso : '';
}

export function filterTransactionsWindow(rows, window) {
  const { start = '', end = '' } = window || {};
  return (rows || []).filter(row => {
    const date = transactionIsoDate(row?.date);
    return !!date && (!start || date >= start) && (!end || date <= end);
  });
}

export function historyWindowKey(window) {
  return `${window?.start || ''}:${window?.end || ''}`;
}
