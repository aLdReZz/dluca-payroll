// ─── Excel Import — historical Profit & Loss.xlsx ───────────────
// Parses Carl's Profit & Loss workbook into ledger entries.
//   Cash sheet   → account 'cash'
//   G-Cash sheet → account 'gcash'
// Rules:
//   - Rows with a Category map via CATEGORY_MAP to COA accounts
//   - Blank-category expense rows get auto-categorized from the description
//     (AUTO_RULES — first match wins); uncertain ones stay uncategorized
//   - Sales rows are imported as income but EXCLUDED (Utak is the sales source)
//   - Owner's Pay / Capital rows are EXCLUDED (owner equity, not income)
//   - Cash-in / transfer rows route to type 'transfer'
import * as XLSX from 'xlsx';

// Excel top-level category → COA account name
const CATEGORY_MAP = {
  'Sales':            'Sales - Cash',
  'Cost of Goods Sold': null, // resolved by sub-category below (Kitchen/Bar/Bakery)
  'Payroll Expense':  'Payroll - Salaries',
  'Operating Expense': null,  // resolved by description auto-rules
  'Operating Expenses': null,
  'Office Expense':   'Office & Admin Supplies',
  'Cleaning & Sanitation': 'Cleaning & Sanitation',
  'Delivery & Logistics': 'Delivery Fee',
  'Government Fees':  'Licenses, Permits & Professional Fees',
  'Fixed Assets':     'Equipment & Tools',
  'Miscellaneous':    'Miscellaneous',
  'Uncategorized':    null,
  "Owner's Pay":      null,  // excluded (capital)
  'Cash-in':          null,  // transfer
  'c':                null,
};

// Description keyword → COA account (first match wins). Ordered by specificity.
const AUTO_RULES = [
  // COGS — Bakery
  ['kataifi', 'COGS - Bakery'], ['pistachio', 'COGS - Bakery'],
  ['chocolate chip', 'COGS - Bakery'], ['chocolate', 'COGS - Bakery'],
  ['almonds', 'COGS - Bakery'], ['hazelnut', 'COGS - Bakery'],
  ['gelatin', 'COGS - Bakery'], ['vanilla', 'COGS - Bakery'],
  ['whipping', 'COGS - Bakery'], ['pastry', 'COGS - Bakery'],
  ['flour', 'COGS - Bakery'], ['butter', 'COGS - Bakery'],
  ['croissant', 'COGS - Bakery'], ['scone', 'COGS - Bakery'],
  ['cake', 'COGS - Bakery'], ['matcha', 'COGS - Bakery'],
  ['ube', 'COGS - Bakery'], ['strawberry', 'COGS - Bakery'],
  ['blueberry', 'COGS - Bakery'], ['bread', 'COGS - Bakery'],
  ['baking', 'COGS - Bakery'],
  // COGS — Bar
  ['syrup', 'COGS - Bar'], ['coffee', 'COGS - Bar'],
  ['ice', 'COGS - Bar'], ['mineral water', 'COGS - Bar'],
  ['espresso', 'COGS - Bar'], ['mango', 'COGS - Bar'],
  ['milk tea', 'COGS - Bar'], ['pearl', 'COGS - Bar'],
  ['coke', 'COGS - Bar'], ['soda', 'COGS - Bar'],
  ['sprite', 'COGS - Bar'], ['beverage', 'COGS - Bar'],
  ['bar supplies', 'COGS - Bar'],
  // Service Charge — must come before generic payroll
  ['staff sc', 'Service Charge Distribution'],
  // COGS — Kitchen
  ['pork', 'COGS - Kitchen'], ['beef', 'COGS - Kitchen'],
  ['chicken', 'COGS - Kitchen'], ['leg quarter', 'COGS - Kitchen'],
  ['garlic', 'COGS - Kitchen'], ['cheese', 'COGS - Kitchen'],
  ['onion', 'COGS - Kitchen'], ['meat', 'COGS - Kitchen'],
  ['quarter leg', 'COGS - Kitchen'], ['pork belly', 'COGS - Kitchen'],
  ['chicken skin', 'COGS - Kitchen'], ['ribs', 'COGS - Kitchen'],
  ['cream cheese', 'COGS - Kitchen'], ['milk', 'COGS - Kitchen'],
  ['eggs', 'COGS - Kitchen'], ['egg', 'COGS - Kitchen'],
  ['cream', 'COGS - Kitchen'], ['ginger', 'COGS - Kitchen'],
  ['soy sauce', 'COGS - Kitchen'], ['tomato', 'COGS - Kitchen'],
  ['pasta', 'COGS - Kitchen'], ['rice', 'COGS - Kitchen'],
  ['corned', 'COGS - Kitchen'], ['sardines', 'COGS - Kitchen'],
  ['spam', 'COGS - Kitchen'], ['sugar', 'COGS - Kitchen'],
  ['vegetable oil', 'COGS - Kitchen'], ['oil', 'COGS - Kitchen'],
  ['carrots', 'COGS - Kitchen'], ['lettuce', 'COGS - Kitchen'],
  ['bagoong', 'COGS - Kitchen'], ['pineapple', 'COGS - Kitchen'],
  ['siling', 'COGS - Kitchen'], ['coco mama', 'COGS - Kitchen'],
  ['ulong', 'COGS - Kitchen'], ['uling', 'COGS - Kitchen'],
  ['charcoal', 'COGS - Kitchen'], ['skewers', 'COGS - Kitchen'],
  ['grocery', 'COGS - Kitchen'], ['supermarket', 'COGS - Kitchen'],
  ['snr', 'COGS - Kitchen'],
  // Purchase orders — ambiguous; kitchen/bakery/bar resolved by keyword above
  ['purchase order', 'COGS - Kitchen'],
  // Delivery / freight
  ['delivery fee', 'Delivery Fee'], ['lalamove', 'Delivery Fee'],
  ['delivery', 'Delivery Fee'], ['parcel', 'Delivery Fee'],
  ['shopee', 'Delivery Fee'], ['lazada', 'Delivery Fee'],
  ['shipping', 'Delivery Fee'],
  // Payroll
  ['salary', 'Payroll - Salaries'], ['payroll', 'Payroll - Salaries'],
  ['wages', 'Payroll - Salaries'],
  ['sc for', 'Service Charge Distribution'], ['sc carol', 'Service Charge Distribution'],
  ['sc cj', 'Service Charge Distribution'], ['sc paola', 'Service Charge Distribution'],
  ['sc dylan', 'Service Charge Distribution'], ['sc paul', 'Service Charge Distribution'],
  ['staff sc', 'Service Charge Distribution'], ['service charge', 'Service Charge Distribution'],
  ['tip', 'Service Charge Distribution'], ['sc ', 'Service Charge Distribution'],
  ['staff meal', 'Staff Meals & Welfare'], ['staff', 'Staff Meals & Welfare'],
  // Utilities
  ['meralco', 'Utilities - Electricity (Meralco)'], ['electric', 'Utilities - Electricity (Meralco)'],
  ['water', 'Utilities - Water & Internet'], ['internet', 'Utilities - Water & Internet'],
  ['wifi', 'Utilities - Water & Internet'],
  // Gas / fuel
  ['gasul', 'Transportation & Fuel'], ['lpg', 'Transportation & Fuel'],
  ['gas', 'Transportation & Fuel'], ['fuel', 'Transportation & Fuel'],
  ['petrol', 'Transportation & Fuel'], ['parking', 'Transportation & Fuel'],
  // Cleaning
  ['clean', 'Cleaning & Sanitation'], ['detergent', 'Cleaning & Sanitation'],
  ['janitor', 'Cleaning & Sanitation'], ['tide', 'Cleaning & Sanitation'],
  ['sanitizer', 'Cleaning & Sanitation'], ['dishwashing', 'Cleaning & Sanitation'],
  ['bleach', 'Cleaning & Sanitation'], ['baygon', 'Cleaning & Sanitation'],
  ['insecticide', 'Cleaning & Sanitation'], ['insect spray', 'Cleaning & Sanitation'],
  ['air freshner', 'Cleaning & Sanitation'], ['dust pan', 'Cleaning & Sanitation'],
  ['floor mop', 'Cleaning & Sanitation'], ['mop liquid', 'Cleaning & Sanitation'],
  ['ariel', 'Cleaning & Sanitation'],
  // Kitchen equipment / smallwares
  ['kalan', 'Kitchen Supplies & Smallwares'], ['pan', 'Kitchen Supplies & Smallwares'],
  ['kawali', 'Kitchen Supplies & Smallwares'], ['faucet', 'Kitchen Supplies & Smallwares'],
  ['tubero', 'Kitchen Supplies & Smallwares'],
  // Bakery supplies (ambiguous → COGS bakery)
  ['bakery supplies', 'COGS - Bakery'], ['white pos', 'COGS - Bakery'],
  // Butane — kitchen fuel for cooking
  ['butane', 'Kitchen Supplies & Smallwares'],
  // Software
  ['canva', 'Software & Subscriptions'], ['spotify', 'Software & Subscriptions'],
  ['subscription', 'Software & Subscriptions'],
  // Packaging & takeout
  ['packaging', 'Packaging & Takeout'], ['paper bag', 'Packaging & Takeout'],
  ['cup', 'Packaging & Takeout'], ['takeout', 'Packaging & Takeout'],
  ['container', 'Packaging & Takeout'], ['box', 'Packaging & Takeout'],
  ['labo', 'Packaging & Takeout'], ['plastic', 'Packaging & Takeout'],
  ['doormat', 'Packaging & Takeout'], ['napkin', 'Packaging & Takeout'],
  ['straw', 'Packaging & Takeout'], ['disposable', 'Packaging & Takeout'],
  ['wrapper', 'Packaging & Takeout'], ['hanging tissue', 'Packaging & Takeout'],
  ['ketsup bottle', 'Packaging & Takeout'], ['apron', 'Packaging & Takeout'],
  // Equipment & tools
  ['brush', 'Equipment & Tools'], ['equipment', 'Equipment & Tools'],
  ['appliance', 'Equipment & Tools'], ['microwave', 'Equipment & Tools'],
  ['silicon', 'Equipment & Tools'], ['stamper', 'Equipment & Tools'],
  ['oven', 'Equipment & Tools'], ['flame gun', 'Equipment & Tools'],
  ['extension', 'Equipment & Tools'], ['battery', 'Equipment & Tools'],
  ['lighter', 'Equipment & Tools'], ['stapler', 'Equipment & Tools'],
  ['laminate', 'Equipment & Tools'], ['acrylic', 'Equipment & Tools'],
  // Repairs & maintenance
  ['repair', 'Repairs & Maintenance'], ['tubero', 'Repairs & Maintenance'],
  ['plumber', 'Repairs & Maintenance'], ['labor', 'Repairs & Maintenance'],
  ['maintenance', 'Repairs & Maintenance'], ['wrench', 'Repairs & Maintenance'],
  ['bolts', 'Repairs & Maintenance'],
  // Permits
  ['permit', 'Licenses, Permits & Professional Fees'], ['barangay', 'Licenses, Permits & Professional Fees'],
  ['munisipy', 'Licenses, Permits & Professional Fees'], ['gov', 'Licenses, Permits & Professional Fees'],
  ['bir', 'Licenses, Permits & Professional Fees'], ['clearance', 'Licenses, Permits & Professional Fees'],
  // Marketing
  ['marketing', 'Marketing & Promotions'], ['ads', 'Marketing & Promotions'],
  ['facebook', 'Marketing & Promotions'], ['photoshoot', 'Marketing & Promotions'],
  ['flyer', 'Marketing & Promotions'], ['poster', 'Marketing & Promotions'],
  ['promo', 'Marketing & Promotions'], ['flower', 'Marketing & Promotions'],
  ['logo print', 'Marketing & Promotions'],
  // Office & admin
  ['office', 'Office & Admin Supplies'], ['paper', 'Office & Admin Supplies'],
  ['tape', 'Office & Admin Supplies'], ['sticker', 'Office & Admin Supplies'],
  ['printer', 'Office & Admin Supplies'], ['ink', 'Office & Admin Supplies'],
  ['folder', 'Office & Admin Supplies'], ['garter', 'Office & Admin Supplies'],
  // Rent
  ['rent', 'Rent'],
  // Other clear ones
  ['notary', 'Licenses, Permits & Professional Fees'],
  ['tarp', 'Marketing & Promotions'], ['tarpaulin', 'Marketing & Promotions'],
  ['calling card', 'Marketing & Promotions'], ['printing', 'Office & Admin Supplies'],
  ['markers', 'Office & Admin Supplies'], ['planggana', 'Kitchen Supplies & Smallwares'],
  ['utensil', 'Kitchen Supplies & Smallwares'], ['rubber lifter', 'Kitchen Supplies & Smallwares'],
  ['kitchen supplies', 'Kitchen Supplies & Smallwares'], ['walis', 'Cleaning & Sanitation'],
  ['mop', 'Cleaning & Sanitation'], ['air freshener', 'Cleaning & Sanitation'],
  ['biogesic', 'Staff Meals & Welfare'], ['sinigang', 'COGS - Kitchen'],
  ['truffle', 'COGS - Kitchen'], ['lemon', 'COGS - Kitchen'],
  // Gloves — kitchen supplies
  ['gloves', 'Kitchen Supplies & Smallwares'],
];

// Transfer detection — descriptions that mean moving money between own accounts.
// Exact-ish matches to avoid catching "Cash in Pao" (a supplier) or
// "Cash in From Cash Sales" (a transfer but keep it distinguishable).
const TRANSFER_PATTERNS = [
  'transfer to', 'transfer from', 'to gcash', 'to g-cash', 'cash deposit to rcbc',
  'deposit to rcbc', 'transfer to g-cash', 'sent to maam', 'sent to paola',
  'cash-in (from rcbc)', 'cash-in from rcbc', 'cash-in from cash sales',
  'cash-in fee', 'cash-in paola',
];

// A row is a transfer when the Excel category is 'Cash-in' or the description
// is a cash-in/transfer between own accounts.
function isTransferDesc(excelCat, desc) {
  if (excelCat === 'Cash-in') return true;
  const d = (desc || '').toLowerCase();
  // Pure "Cash-in" = money moved into own GCash from cash/RCBC → transfer
  if (d === 'cash-in' || d === 'cash in') return true;
  return TRANSFER_PATTERNS.some(p => d.includes(p));
}

// Owner capital rows — money Carl personally put in
const OWNER_PATTERNS = ["owner's pay", 'owner pay', 'capital'];

function normalize(s) { return String(s == null ? '' : s).trim(); }

function toISODate(v) {
  // Excel serial dates are numbers (days since 1899-12-30)
  if (typeof v === 'number' && v > 20000) {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
  }
  // Already a Date
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  // String 'M/D/YYYY' or 'YYYY-MM-DD'
  const s = normalize(v);
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const [, mm, dd, yy] = m;
    const year = yy.length === 2 ? 2000 + parseInt(yy, 10) : parseInt(yy, 10);
    return `${year}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return s.slice(0, 10);
  return '';
}

function toAmount(v) {
  if (typeof v === 'number') return v;
  const n = parseFloat(normalize(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

// Resolve the COA account for a row given its Excel category + description.
function resolveCategory(excelCat, subCat, description, type) {
  const desc = (description || '').toLowerCase();
  // Transfers
  if (TRANSFER_PATTERNS.some(p => desc.includes(p))) return null; // caller routes as transfer
  // Owner capital
  if (excelCat && OWNER_PATTERNS.includes(excelCat.toLowerCase())) return null; // excluded
  if (desc.includes('salary') && desc.includes('refund')) return 'Payroll - Salaries';

  // If Excel gave a category, map it
  if (excelCat) {
    const cat = normalize(excelCat).toLowerCase();
    // COGS sub-category resolution
    if (cat === 'cost of goods sold') {
      const sub = normalize(subCat).toLowerCase();
      if (sub.includes('bar')) return 'COGS - Bar';
      if (sub.includes('bakery')) return 'COGS - Bakery';
      if (sub.includes('kitchen')) return 'COGS - Kitchen';
      // fall through to auto rules
    }
    if (cat === 'operating expense' || cat === 'operating expenses') {
      const auto = autoCategorize(desc);
      if (auto) return auto;
      return 'Miscellaneous';
    }
    const mapped = CATEGORY_MAP[normalize(excelCat)];
    if (mapped && typeof mapped === 'string') return mapped;
    // 'Sales' maps to Sales - Cash (but excluded, handled by caller)
    if (cat === 'sales') return 'Sales - Cash';
  }

  // Blank category → auto-categorize from description
  if (type === 'expense') {
    const auto = autoCategorize(desc);
    if (auto) return auto;
  }
  return ''; // uncategorized
}

function autoCategorize(desc) {
  const d = (desc || '').toLowerCase();
  for (const [pat, account] of AUTO_RULES) {
    if (d.includes(pat)) return account;
  }
  return null;
}

function isOwnerRow(excelCat) {
  return excelCat && OWNER_PATTERNS.includes(normalize(excelCat).toLowerCase());
}

function isSalesRow(excelCat, type, desc) {
  if (excelCat && normalize(excelCat).toLowerCase() === 'sales') return true;
  if (type === 'income' && normalize(desc).toLowerCase() === 'sales') return true;
  return false;
}

/**
 * Parse the workbook into ledger entries + stats.
 * @param {ArrayBuffer} buffer — xlsx file bytes
 * @returns {{ entries: Array, stats: Object }}
 */
export function parseExcelWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: 'array' });
  const entries = [];
  const stats = { income: 0, expense: 0, transfer: 0, excluded: 0, uncategorized: 0, total: 0 };

  const SHEETS = [['Cash', 'cash'], ['G-Cash', 'gcash']];
  for (const [sheetName, account] of SHEETS) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    // header row: Date, Category, SubCategory, Sub, Type, Description, Amount, ...
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length < 7) continue;
      const date = toISODate(r[0]);
      const excelCat = normalize(r[1]);
      const subCat = normalize(r[2]);
      const typeRaw = normalize(r[4]).toLowerCase();
      const description = normalize(r[5]);
      const amount = Math.abs(toAmount(r[6]));
      if (!date || amount <= 0) continue;

      const isTransfer = isTransferDesc(excelCat, description);
      const isOwner = isOwnerRow(excelCat) && typeRaw === 'income';
      const isSales = isSalesRow(excelCat, typeRaw, description);

      // Route
      if (isTransfer) {
        entries.push({ date, type: 'transfer', account, toAccount: account === 'cash' ? 'gcash' : 'cash', payee: description, description: '', category: '', amount, status: 'cleared' });
        stats.transfer++;
        stats.total++;
        continue;
      }
      if (isOwner) {
        // Owner capital — exclude from P&L
        entries.push({ date, type: 'income', account, payee: description, description: '', category: 'Miscellaneous', amount, status: 'cleared', excluded: true });
        stats.excluded++;
        stats.total++;
        continue;
      }
      if (isSales) {
        // Sales from Excel — excluded so Utak CSV is the sales source
        entries.push({ date, type: 'income', account, payee: description, description: '', category: 'Sales - Cash', amount, status: 'cleared', excluded: true });
        stats.excluded++;
        stats.total++;
        continue;
      }

      const type = typeRaw === 'income' ? 'income' : 'expense';
      const category = resolveCategory(excelCat, subCat, description, type);
      if (!category) {
        stats.uncategorized++;
      } else {
        if (type === 'income') stats.income++;
        else stats.expense++;
      }
      entries.push({ date, type, account, payee: description, description: '', category, amount, status: 'cleared' });
      stats.total++;
    }
  }

  return { entries, stats };
}
