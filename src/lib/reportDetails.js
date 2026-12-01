const expenseTypes = new Set(['Cost of Goods Sold', 'Operating Expense', 'Other Expense']);
const EMPTY = Object.freeze([]);
export function selectReportLines(report, selection) {
  if (!selection) return EMPTY;
  if (selection.kind === 'review') return [...report.review, ...report.invalid].map(entry => ({ entry, category: entry.category,
    cents: entry.type === 'transfer' ? 0 : Math.round(Number(entry.amount || 0) * 100) * (entry.type === 'income' ? 1 : -1) }));
  const categories = selection.categories && new Set(selection.categories);
  return report.lines.filter(line => (!selection.types || selection.types.includes(line.type))
    && (!selection.category || line.category === selection.category) && (!categories || categories.has(line.category)))
    .map(line => ({ ...line, cents: selection.profit && expenseTypes.has(line.type) ? -line.cents : line.cents }));
}
export function filterReportLines(lines, search = '') {
  const query = search.trim().toLowerCase();
  return lines.filter(({ entry, category }) => !query || [entry.payee, entry.description, category].some(text => String(text || '').toLowerCase().includes(query)))
    .sort((a, b) => String(b.entry.date || '').localeCompare(String(a.entry.date || '')) || String(a.entry.id).localeCompare(String(b.entry.id)));
}
export const sumReportCents = lines => lines.reduce((total, line) => total + (Number.isFinite(line.cents) ? line.cents : 0), 0);
