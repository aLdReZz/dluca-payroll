// Cash-basis reporting from the accounting ledger only. POS data is deliberately
// kept out: a recorded collection must never become a second sale in this report.
export const PNL_TYPES = ['Revenue', 'Cost of Goods Sold', 'Operating Expense', 'Other Income', 'Other Expense'];
export const MONEY_ACCOUNTS = [
  { value: 'cash', label: 'Cash' },
  { value: 'gcash', label: 'GCash' },
  { value: 'rcbc', label: 'RCBC' },
];
const balanceTypes = ['Asset', 'Liability', 'Equity'];
export const toCentavos = value => Math.round(Number(value) * 100);

export function validEntryDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function validateManualEntry(entry, accounts) {
  if (!validEntryDate(entry.date)) return 'Enter a valid transaction date.';
  if (!['income', 'expense', 'transfer'].includes(entry.type)) return 'Choose money in, money out or transfer.';
  if (!MONEY_ACCOUNTS.some(a => a.value === entry.account)) return 'Choose a payment account.';
  const amount = Number(entry.amount);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(toCentavos(amount))
    || Math.abs(amount * 100 - toCentavos(amount)) > 0.000001) return 'Enter a positive amount with up to two decimal places.';
  if (entry.type === 'transfer') {
    if (!MONEY_ACCOUNTS.some(a => a.value === entry.toAccount)) return 'Choose the destination account.';
    if (entry.toAccount === entry.account) return 'Transfer accounts must be different.';
  } else if (entry.category && !(accounts || []).some(a => a.name === entry.category)) {
    return 'Choose an existing category, or leave it for review.';
  }
  return '';
}

export function affectedReconciliations(original, next, reconciliations = []) {
  return reconciliations.filter(r => [original, next].some(entry => entry && entry.date <= r.asOfDate
    && (r.account === entry.account || (entry.type === 'transfer' && r.account === entry.toAccount))));
}

export function buildProfitLoss(entries = [], accounts = [], { start = '', end = '' } = {}) {
  const definitions = new Map(accounts.map(a => [a.name, a]));
  const definitionsById = new Map(accounts.map(a => [a.id, a]));
  const lines = [];
  const review = [];
  const nonPnl = [];
  const invalid = [];
  for (const entry of entries) {
    if (entry.excluded) continue;
    // Invalid dates must remain visible in the review count, even when a period is selected.
    if (!validEntryDate(entry.date)) { invalid.push(entry); continue; }
    if ((start && entry.date < start) || (end && entry.date > end)) continue;
    if (!Number.isFinite(Number(entry.amount)) || Number(entry.amount) <= 0
      || !['income', 'expense', 'transfer'].includes(entry.type)) { invalid.push(entry); continue; }
    if (entry.reviewRequired) review.push(entry);
    if (entry.type === 'transfer') { nonPnl.push(entry); continue; }
    const definition = (entry.categoryId && definitionsById.get(entry.categoryId)) || definitions.get(entry.category);
    // These explicit cash-basis treatments preserve the reviewed spreadsheet's
    // collection/payment view without changing the original balance-sheet type.
    const accountType = definition?.reportTreatment === 'cash-sales-collection' ? 'Revenue'
      : definition?.reportTreatment === 'cash-payroll-payment' ? 'Operating Expense' : definition?.type;
    if (balanceTypes.includes(accountType)) { nonPnl.push(entry); continue; }
    const unresolved = !PNL_TYPES.includes(accountType);
    if (unresolved && !entry.reviewRequired) review.push(entry);
    // Unidentified receipts are not presumed to be sales. Unidentified payments
    // are displayed explicitly as provisional expenses until reviewed.
    if (unresolved && entry.type === 'income') continue;
    const type = unresolved ? 'Operating Expense' : accountType;
    const category = unresolved ? 'Uncategorized expenses' : definition.name;
    const incomeType = type === 'Revenue' || type === 'Other Income';
    const sign = (entry.type === 'income') === incomeType ? 1 : -1;
    // Owner's management report uses full collections and actual payments.
    // Salary payments already include employee service charge. Payroll's live
    // calculation is not another expense, nor a deduction from sales.
    lines.push({ entry, type, category, cents: sign * toCentavos(entry.amount) });
  }
  const groups = PNL_TYPES.map(type => {
    const grouped = new Map();
    for (const line of lines.filter(l => l.type === type)) {
      if (!grouped.has(line.category)) grouped.set(line.category, { category: line.category, cents: 0, lines: [] });
      const category = grouped.get(line.category);
      category.cents += line.cents;
      category.lines.push(line);
    }
    const categories = [...grouped.values()].sort((a, b) => a.category.localeCompare(b.category));
    return { type, categories, cents: categories.reduce((sum, c) => sum + c.cents, 0) };
  });
  const sum = type => groups.find(g => g.type === type).cents;
  const revenue = sum('Revenue');
  const cogs = sum('Cost of Goods Sold');
  const operatingExpenses = sum('Operating Expense');
  const grossProfit = revenue - cogs;
  const operatingProfit = grossProfit - operatingExpenses;
  const profit = operatingProfit + sum('Other Income') - sum('Other Expense');
  return { groups, lines, review, nonPnl, invalid, revenue, cogs, operatingExpenses, grossProfit, operatingProfit, profit };
}

// Presentation hierarchy only: each report category contributes once to each
// ancestor. Original category names remain the drill-down keys.
export function buildProfitLossHierarchy(group) {
  const roots = new Set(['Income', 'Revenue', 'Expenses', 'Operating Expense', 'Cost of Goods Sold', 'Other Income', 'Other Expense', 'Other Current Assets', 'Fixed Assets', 'Other Current Liabilities', 'Equity', 'Review required']);
  const tree = [];
  for (const category of group.categories) {
    const parts = category.category.split('›').map(part => part.trim()).filter(Boolean);
    if (parts.length > 1 && roots.has(parts[0])) parts.shift();
    if (!parts.length) parts.push(category.category);
    let siblings = tree;
    for (let index = 0; index < parts.length; index++) {
      const label = parts[index];
      let node = siblings.find(item => item.label === label);
      if (!node) {
        node = { key: JSON.stringify([group.type, ...parts.slice(0, index + 1)]), label, path: parts.slice(0, index + 1), children: [], categories: [], ownCategories: [], cents: 0, ownCents: 0 };
        siblings.push(node);
      }
      node.cents += category.cents;
      node.categories.push(category.category);
      if (index === parts.length - 1) {
        node.ownCategories.push(category.category);
        node.ownCents += category.cents;
      }
      siblings = node.children;
    }
  }
  function sort(nodes) {
    nodes.sort((a, b) => a.label.localeCompare(b.label));
    nodes.forEach(node => sort(node.children));
  }
  sort(tree);
  return tree;
}
