# Manual accounting and P&L

Run `npm test` for account balance, transfer, refund, period, category and centavo calculation checks.
Run `npm run qa:accounting` for a browser preview at http://127.0.0.1:5178 with in-memory sample records. Its mock context is selected only by the dedicated test Vite config. It does not connect to Firebase or persist records. `/mobile.html` embeds the same preview at 390px.

Browser checks:
- Add Money in and Money out from P&L or New Transaction from Transactions without selecting an account first.
- Click a category label or amount; the detail total and signed rows must agree.
- Edit an amount and then move a transaction to another category. The open detail view must refresh, and the original category must lose the moved transaction.
- A supplier refund reduces its expense. Transfers change both cash accounts and stay out of P&L.
- Use Simulate failed save before opening the editor: saving keeps the values and editor visible with an error.
- An entry within an existing reconciliation requires acknowledgement. Balance edits mark that reconciliation Needs recheck; a new reconciliation replaces it as the current check.
- Verify current/previous month presets, empty categories, review entries, keyboard Escape, and the phone-sized preview.

Report scope:
- Accounting ledger only; UTAK sales and estimated recipe costs are not added.
- Transfers and saved Asset/Liability/Equity categories stay outside profit. Existing account definitions and excluded historical entries are not migrated automatically.
- Unknown payments appear as explicit provisional Uncategorized expenses. Unknown receipts and invalid entries remain visible for review outside profit.
- Purchases paid are used for ingredient costs. This is a cash-basis management P&L, not inventory-based accrual statements.
- Existing saved categories can be managed in Chart of Accounts. New installations include owner-capital and customer-deposit accounts and treat service-charge distributions as a liability movement.

## Reviewed history import

Import history reads the reviewed Cash / G-Cash workbook with its Chart of Accounts. It preserves the three category levels, source row, department, original labels and classification note. Re-imports use stable IDs; identical repeated payments keep separate occurrence IDs. Existing imported records and later owner edits are never overwritten by a retry. Legacy/manual possible duplicates and conflicting category settings block the import.

The stored import manifest in app_data records created IDs and the prior unused categories. Unused old categories can be archived and restored. Source zero-amount rows are retained as excluded records; date-only rows are skipped. Sales-clearing collections and net salary payments have explicit category-level cash-basis report treatments so they match the source P&L once. Unmatched own-account transfer rows retain their original incoming/outgoing direction and stay in clearing.

The import preflight reads ledgerEntries, chartOfAccounts and reconciliations before any writes. Owner access to accountSettings and reconciliations must be deployed using the project's owner-only Firestore rules. Do not bypass a denied read or use administrative writes to evade these rules. The importer verifies saved row count, both source account movements and P&L profit after persistence.

## RCBC statement history

Import history also accepts the sales/expense workbook's RCBC tab (A–G: date, transaction, debit, credit, balance, remarks, note). It imports only RCBC. Every monetary row must have a valid date, one positive debit/credit, and a running balance matching all preceding rows from zero. Other tabs are ignored. The eight original December 2026 dates at source rows 53–60 were confirmed as December 2025 by the owner on 19 October 2026; corrections match the original row values and preserve the original date in metadata. New December dates are never inferred by month.

Description-based rules preserve net Grab/GHL settlement amounts. This cash-basis report does not combine gross POS sales with those net collections, invent unknown fees, or synthesize the other leg of a bank transfer. Bank service charges are expenses; customer service-charge distributions are liability movements. Unclear payments are explicitly Uncategorized; unclear receipts and unresolved equipment/installment allocations stay outside profit. The Needs review filter and P&L review dialog expose flagged records; an owner can edit an entry and uncheck Keep marked for review after resolving it.

RCBC imports default to retaining unused categories. Existing matching category IDs are reused. The create-only import verifies all saved RCBC rows, source net movement, all monthly account movements, and P&L contribution. Re-imports preserve subsequent owner edits and skip existing IDs. Existing reconciliation records affected by added bank history are invalidated for rechecking; imported records start uncleared.

## Simplified sales and staff service charge

Restaurant sales now uses Cash sales, RCBC sales, Grab sales and GCash sales. Food and beverage sales and Cash sales collections merge into Cash sales. The old collection category is archived with a merge target; existing records retain their original spreadsheet labels and previous category metadata. Category IDs are reused and imported source aliases use the canonical names for future records. Sales adjustments remain separate.

The owner confirmed salary payments already include employees’ service-charge shares. This management P&L therefore reports full sales collections and actual salary payments once. Manual sales entry uses one amount; there is no service-charge deduction field or historical allocation tool. Legacy allocation metadata is retained on saved entries but has no effect on totals or review flags. Refunds reverse the full original collection amount. The payroll calculation is not an accounting posting and is never added to expenses automatically.

Standalone service-charge payable movements remain outside profit until matched to salary payments and their recipient/purpose confirmed; they are not automatically converted to expenses or deleted. Historical receipt amounts, payouts and account balances remain unchanged. This is a management collections-and-payments view; revenue recognition for statutory reporting requires separate reconciliation.
