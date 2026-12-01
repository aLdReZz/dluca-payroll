import { format, isValid } from 'date-fns';
import { filterTransactionsByDate, parseUTakDate } from './utils.js';

export function filterSales(transactions, lineItems, { start, end, allDates, cashier = 'all', payment = 'all', type = 'all', query = '' }) {
  const q = query.toLowerCase();
  // Search all items without retaining an array of details for every sale.
  const itemMatches = new Set();
  if (q) for (const item of lineItems) {
    if (item.item?.toLowerCase().includes(q)) itemMatches.add(item.txId);
  }
  return filterTransactionsByDate(transactions, start, end, allDates).filter(tx =>
    (cashier === 'all' || tx.cashier === cashier) &&
    (payment === 'all' || tx.paymentType === payment) &&
    (type === 'all' || tx.type === type) &&
    (!q || tx.receiptNo?.toLowerCase().includes(q) || tx.cashier?.toLowerCase().includes(q) || itemMatches.has(tx.id))
  );
}

export function getSalesPage(transactions, requestedPage, pageSize) {
  const size = [25, 50, 100].includes(pageSize) ? pageSize : 50;
  const pageCount = Math.max(1, Math.ceil(transactions.length / size));
  const page = Math.max(1, Math.min(pageCount, Math.floor(requestedPage) || 1));
  const offset = (page - 1) * size;
  return { items: transactions.slice(offset, offset + size), page, pageCount,
    from: transactions.length ? offset + 1 : 0, to: Math.min(offset + size, transactions.length), total: transactions.length };
}

export function getPageLineItems(lineItems, pageTransactions) {
  const ids = new Set(pageTransactions.map(tx => tx.id));
  const map = new Map();
  for (const item of lineItems) {
    if (!ids.has(item.txId)) continue;
    if (!map.has(item.txId)) map.set(item.txId, []);
    map.get(item.txId).push(item);
  }
  return map;
}

export function getUploadedSalesRange(transactions) {
  if (!transactions.length) return null;
  let first = null, last = null;
  // Keep only the endpoints; don't allocate and sort a Date for every sale.
  const seen = new Set();
  for (const tx of transactions) {
    if (seen.has(tx.date)) continue;
    seen.add(tx.date);
    let date;
    try { date = parseUTakDate(tx.date); } catch { continue; }
    if (!date || !isValid(date)) continue;
    if (!first || date < first) first = date;
    if (!last || date > last) last = date;
  }
  return first ? { from: format(first, 'MMM d, yyyy'), to: format(last, 'MMM d, yyyy'), count: transactions.length } : null;
}
