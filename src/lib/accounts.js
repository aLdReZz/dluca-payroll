// ─── Chart of Accounts — single source of truth ──────────────────
// Account types follow standard accounting structure (QuickBooks-style).
// Transaction categories and P&L sections both derive from these accounts.

export const ACCOUNT_TYPES = [
  { value: 'Revenue',            text: '#34d399', bg: 'rgba(52,211,153,0.1)'  },
  { value: 'Cost of Goods Sold', text: '#fbbf24', bg: 'rgba(251,191,36,0.1)'  },
  { value: 'Operating Expense',  text: '#f87171', bg: 'rgba(248,113,113,0.1)' },
  { value: 'Other Income',       text: '#60a5fa', bg: 'rgba(96,165,250,0.1)'  },
  { value: 'Other Expense',      text: '#a78bfa', bg: 'rgba(167,139,250,0.1)' },
  { value: 'Asset',              text: '#e87c3a', bg: 'rgba(232,124,58,0.12)' },
  { value: 'Liability',          text: 'var(--text-2)', bg: 'rgba(255,255,255,0.07)' },
];

export const typeStyle = (type) =>
  ACCOUNT_TYPES.find(t => t.value === type) || ACCOUNT_TYPES[6];

// Display order for P&L and Chart of Accounts grouping
export const ACCOUNT_TYPE_ORDER = ACCOUNT_TYPES.map(t => t.value);

// ─── Which account types apply to each transaction type ───────────
export const TX_TYPE_ACCOUNT_TYPES = {
  income:  ['Revenue', 'Other Income'],
  expense: ['Cost of Goods Sold', 'Operating Expense', 'Other Expense'],
  transfer: [], // transfers don't use a P&L category
};

// Returns account NAMES valid for a given transaction type, in account-type order
export function categoriesForTxType(accounts, txType) {
  const allowed = TX_TYPE_ACCOUNT_TYPES[txType] || [];
  return (accounts || [])
    .filter(a => allowed.includes(a.type))
    .sort((a, b) => {
      const oa = ACCOUNT_TYPE_ORDER.indexOf(a.type);
      const ob = ACCOUNT_TYPE_ORDER.indexOf(b.type);
      return oa - ob || a.name.localeCompare(b.name);
    })
    .map(a => a.name);
}

// Look up an account's type by its name (for P&L grouping)
export function accountTypeForName(accounts, name) {
  const acc = (accounts || []).find(a => a.name === name);
  return acc?.type || 'Operating Expense';
}

// ─── Default accounts — seeded on first load ──────────────────────
// Cash-basis Chart of Accounts for D'Luca Bistro & Cafe.
// Everything is Revenue / COGS / Operating Expense so all money flow
// shows directly in the P&L (no assets/depreciation to track).
export const DEFAULT_ACCOUNTS = [
  // ── Revenue ──
  { id: 'acc-cash-sales',  name: 'Cash Sales',                 type: 'Revenue', description: 'Walk-in / register sales', isDefault: true },
  { id: 'acc-grab',        name: 'Online Sales — GrabFood',    type: 'Revenue', description: 'Grab payouts (PESONET)', isDefault: true },
  { id: 'acc-ghl',         name: 'Online Sales — GHL',         type: 'Revenue', description: 'GHL fund transfers', isDefault: true },
  { id: 'acc-maya',        name: 'Online Sales — Maya',        type: 'Revenue', description: 'Maya Bank transfers', isDefault: true },
  { id: 'acc-events',      name: 'Catering & Events',          type: 'Revenue', description: 'Weddings, events, bookings', isDefault: true },

  // ── Other Income ──
  { id: 'acc-interest',    name: 'Interest Income',            type: 'Other Income', description: 'Bank interest earned', isDefault: true },
  { id: 'acc-refunds',     name: 'Refunds & Credit Memo',      type: 'Other Income', description: 'Credit memos, sukli, reimbursements', isDefault: true },

  // ── Cost of Goods Sold ──
  { id: 'acc-cogs-meat',   name: 'COGS — Kitchen / Meats',     type: 'Cost of Goods Sold', description: 'Chicken, pork, ribs, beef, fish', isDefault: true },
  { id: 'acc-cogs-bakery', name: 'COGS — Bakery',              type: 'Cost of Goods Sold', description: 'Pistachio, gelatin, baking goods', isDefault: true },
  { id: 'acc-cogs-bar',    name: 'COGS — Bar / Beverage',      type: 'Cost of Goods Sold', description: 'Coffee beans, wine, syrups, sauces', isDefault: true },
  { id: 'acc-cogs-dairy',  name: 'COGS — Dairy & Cheese',      type: 'Cost of Goods Sold', description: 'Mozzarella, kesong puti, evap', isDefault: true },
  { id: 'acc-cogs-dry',    name: 'COGS — Groceries / Dry Goods', type: 'Cost of Goods Sold', description: 'Rice, SnR / SM grocery runs', isDefault: true },
  { id: 'acc-freight',     name: 'Delivery / Freight In',      type: 'Cost of Goods Sold', description: 'Lalamove, delivery fees on goods', isDefault: true },

  // ── Operating Expenses ──
  { id: 'acc-payroll',     name: 'Payroll — Salaries',         type: 'Operating Expense', description: 'Staff wages (RCBC salary)', isDefault: true },
  { id: 'acc-sc-disburse', name: 'Service Charge Distribution', type: 'Operating Expense', description: 'SC paid to staff / admins (CJ, Paola, Carol)', isDefault: true },
  { id: 'acc-staff-meal',  name: 'Staff Meals & Welfare',      type: 'Operating Expense', description: 'Staff food and benefits', isDefault: true },
  { id: 'acc-rent',        name: 'Rent',                       type: 'Operating Expense', description: 'Monthly space rental', isDefault: true },
  { id: 'acc-electricity', name: 'Utilities — Electricity (Meralco)', type: 'Operating Expense', description: 'Meralco bills', isDefault: true },
  { id: 'acc-util-other',  name: 'Utilities — Water & Internet', type: 'Operating Expense', description: 'Water, internet, telco', isDefault: true },
  { id: 'acc-kitchen-sup', name: 'Kitchen Supplies & Smallwares', type: 'Operating Expense', description: 'Utensils, rice cups, faucet, aprons', isDefault: true },
  { id: 'acc-packaging',   name: 'Packaging & Takeout',        type: 'Operating Expense', description: 'Takeout boxes, cups, bags, napkins', isDefault: true },
  { id: 'acc-cleaning',    name: 'Cleaning & Sanitation',      type: 'Operating Expense', description: 'Tide, mop liquid, sanitizers', isDefault: true },
  { id: 'acc-equipment',   name: 'Equipment & Tools',          type: 'Operating Expense', description: 'Microwave, oven toaster, exhaust fan, chiller, appliances', isDefault: true },
  { id: 'acc-repairs',     name: 'Repairs & Maintenance',      type: 'Operating Expense', description: 'Technician labor, AC cleaning, plumbing', isDefault: true },
  { id: 'acc-marketing',   name: 'Marketing & Promotions',     type: 'Operating Expense', description: 'Ads, photoshoots, props', isDefault: true },
  { id: 'acc-bank-fees',   name: 'Bank Charges & Fees',        type: 'Operating Expense', description: 'Instapay / transfer service charges', isDefault: true },
  { id: 'acc-software',    name: 'Software & Subscriptions',   type: 'Operating Expense', description: 'UTAK.IO and other apps', isDefault: true },
  { id: 'acc-dues',        name: 'Dues & Memberships',         type: 'Operating Expense', description: 'PCCI and other memberships', isDefault: true },
  { id: 'acc-permits',     name: 'Licenses, Permits & Professional Fees', type: 'Operating Expense', description: 'Permits, notary, brgy clearance, contractors', isDefault: true },
  { id: 'acc-transpo',     name: 'Transportation & Fuel',      type: 'Operating Expense', description: 'Gas, parking, fares', isDefault: true },
  { id: 'acc-office',      name: 'Office & Admin Supplies',    type: 'Operating Expense', description: 'BIR ledger, tape, photo paper, stickers', isDefault: true },
  { id: 'acc-misc',        name: 'Miscellaneous',              type: 'Operating Expense', description: 'Other operating costs', isDefault: true },
];
