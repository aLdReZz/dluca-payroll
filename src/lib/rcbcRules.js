// Classification uses statement descriptions, never an amount/date coincidence.
// Cash/GCash transfer legs are imported independently; no destination leg is
// synthesized, since it may already exist in the reviewed cash history.
export const RCBC_RULE_VERSION = 'rcbc-2026-10-19-v1';
const path = (root, group, leaf) => [root, group, leaf];
const transfer = path('Other Current Assets', 'Cash transfers', 'Transfers between own accounts');
const ingredients = leaf => path('Cost of Goods Sold', 'Ingredients and beverages', leaf);
const expense = (group, leaf) => path('Expenses', group, leaf);
const unresolvedPayment = path('Other Current Assets', 'Uncategorized', 'Uncategorized payments');

export function classifyRcbcRow({ transaction, remarks, credit }) {
  const tx = transaction.toLowerCase(), memo = remarks.toLowerCase(), text = `${tx} ${memo}`;
  const result = (categoryPath, rule, needsReview = false) => ({ categoryPath, rule, needsReview });
  if (credit) {
    if (/\bghl\b/.test(memo)) return result(path('Other Current Assets', 'Sales clearing', 'Card sales settlements'), 'Net GHL settlement; gross UTAK sales are not added to this cash-basis report.');
    if (/\bgrab\b/.test(memo)) return result(path('Other Current Assets', 'Sales clearing', 'Grab sales settlements'), 'Net Grab settlement; platform deductions are not guessed or charged a second time.');
    if (/interest earned/.test(tx)) return result(path('Other Income', 'Finance income', 'Bank interest'), 'Bank interest credited.');
    if (/from (store )?g.?cash|from (store )?cash box|from cash box|sent from store cash box|received from store g.?cash|recieved from store g.?cash/.test(memo)) return result(transfer, 'Source explicitly identifies restaurant cash/GCash funding.');
    if (/reversal/.test(tx) && /test/.test(memo)) return result(unresolvedPayment, 'Test payment reversal; offsets the matching test debit outside profit.');
    return result(path('Other Current Liabilities', 'Uncategorized', 'Uncategorized receipts'), 'Receipt source is unclear; not presumed to be sales or owner capital.', true);
  }
  if (/^service charge/.test(tx)) return result(expense('Bank and payment fees', 'Bank charges'), 'Bank transaction fee, separate from staff service-charge distributions.');
  if (/withholding tax from interest/.test(tx)) return result(path('Other Current Assets', 'Tax clearing', 'Tax payments pending allocation'), 'Bank withholding retained separately for tax allocation.', true);
  if (/test/.test(memo)) return result(unresolvedPayment, 'Test movement retained outside profit pending matching.');
  if (/store g.?cash|transferred to store g.?cash|transfer to g.?cash|sent to g.?cash/.test(memo)
    || (/fund transfer to g.?cash/.test(tx) && !/bayad sir earl/.test(memo))) return result(transfer, 'Funding the restaurant GCash account; record the eventual purchase or payroll only at the account that paid it.');
  if (/from cash box transferred/.test(memo)) return result(unresolvedPayment, 'Cash-box/Carol rent routing is unclear; match the existing cash rent entry before recognizing another expense.', true);
  if (/\bsc\b|salary sc/.test(memo)) return result(path('Other Current Liabilities', 'Staff amounts payable', 'Service charge payable'), 'Distribution of customer service-charge money, outside restaurant profit.');
  if (/salary debit/.test(tx) || /salary for|last payment of yuri/.test(memo)) return result(path('Other Current Liabilities', 'Staff amounts payable', 'Net salary payments'), 'Net staff pay included once in the cash-basis P&L.');
  if (/microwave/.test(memo)) return result(expense('Restaurant supplies', 'Small equipment'), 'Owner-approved small equipment expense treatment.');
  if (/cofee machine|coffee machine|ice maker|osmosis|machines shopee pay later/.test(memo)) return result(unresolvedPayment, 'Equipment/installment payment: confirm asset cost, principal and interest before allocating; held outside profit.', true);
  if (/meralco.*water|electricity.*water/.test(memo)) return result(expense('Utilities', 'Electricity and water - unallocated'), 'Combined utility payment retained intact; electricity/water split not supplied.', true);
  if (/meralco application/.test(memo)) return result(unresolvedPayment, 'Utility application payment may include a refundable deposit; allocation is unclear.', true);
  if (/meralco|electric bill|electricity/.test(memo)) return result(expense('Utilities', 'Electricity'), 'Identified electricity bill payment.');
  if (/water bill/.test(memo)) return result(expense('Utilities', 'Water utility'), 'Identified water utility payment.');
  if (/rental|rent \(/.test(memo)) return result(expense('Occupancy', 'Rent'), 'Identified store rent payment.');
  if (/utak/.test(text)) return result(expense('Selling and administration', 'Software subscriptions'), 'Identified UTAK software subscription.');
  if (/bfp|permits signature|permit payment/.test(text)) return result(expense('Professional and government fees', 'Licenses and permits'), 'Identified permit/clearance payment.');
  if (/admin.*(dinner|lunch)|dinner admin/.test(memo)) return result(expense('Selling and administration', 'Business meals'), 'Identified admin business meal.');
  if (/chiller technician/.test(memo)) return result(expense('Repairs and maintenance', 'Equipment repairs'), 'Identified chiller repair service.');
  if (/down payment for cups/.test(memo)) return result(path('Cost of Goods Sold', 'Direct purchase costs', 'Takeaway packaging'), 'Owner confirmed disposable takeaway cups; cash-basis purchase payment.');
  if (/delivery fee steak/.test(memo)) return result(path('Cost of Goods Sold', 'Direct purchase costs', 'Freight on ingredients'), 'Freight specifically linked to kitchen ingredients.');
  if (/pistac.*bakery|purchase order.*bakery\)/.test(memo) || /butter.*bakery/.test(memo)) return result(ingredients('Bakery ingredients'), 'Identified bakery ingredients.');
  if (/meat|steak|beef|chicken|pork|ribs|mushroom|aligue|truf.*kitchen|cheese \(kitchen\)/.test(memo)) return result(ingredients('Kitchen ingredients'), 'Identified kitchen food ingredients.');
  if (/beans|matcha|frappe base|barista milk|red wine|alak payment|sauces for bar|bar supplies, sauces/.test(memo)) return result(ingredients('Bar ingredients'), 'Identified beverage/bar ingredients.');
  if (/pistac|cheese & jam/.test(memo)) return result(ingredients('Ingredients - department unassigned'), 'Food ingredients identified; department not established.');
  if (/purchase order.*(bakery.*bar|kitchen.*bar)/.test(memo)) return result(ingredients('Ingredients - department unassigned'), 'Owner confirmed bakery/bar purchase orders are food ingredients; mixed department allocation retained.');
  return result(expense('Uncategorized expenses', 'Uncategorized expense'), 'Insufficient description to determine the expense category; kept Uncategorized per owner instruction.', true);
}
