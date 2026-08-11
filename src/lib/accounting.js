// ─── Accounting helpers ──────────────────────────────────────────
// Single source of truth for computing account balances and reconciliation.

/**
 * Computes an account's balance as of a date, treating transfers as real
 * money movement (source −, destination +) and skipping excluded entries.
 *
 * balance = startingBalance
 *   + Σ income  (account = accountId, date ≤ asOf, !excluded)
 *   − Σ expense (account = accountId, date ≤ asOf, !excluded)
 *   − Σ transfer (account = accountId, date ≤ asOf, !excluded)  // left
 *   + Σ transfer (toAccount = accountId, date ≤ asOf, !excluded) // arrived
 *
 * @param {Array}  entries         ledgerEntries
 * @param {string} accountId       'rcbc' | 'cash' | 'gcash'
 * @param {string} [asOf]          'yyyy-MM-dd' inclusive cutoff (default: today)
 * @param {number} [startingBalance] opening balance before recorded activity
 * @returns {number}
 */
export function computeAccountBalance(entries, accountId, asOf, startingBalance = 0) {
  let bal = startingBalance || 0;
  for (const e of entries || []) {
    if (e.excluded) continue;
    if (asOf && e.date > asOf) continue;
    if (e.account !== accountId && e.toAccount !== accountId) continue;
    if (e.type === 'income' && e.account === accountId) {
      bal += e.amount;
    } else if (e.type === 'expense' && e.account === accountId) {
      bal -= e.amount;
    } else if (e.type === 'transfer') {
      if (e.account === accountId) bal -= e.amount;
      if (e.toAccount === accountId) bal += e.amount;
    }
  }
  return bal;
}

/** Latest reconcile record for an account, or null. */
export function latestReconcile(reconciliations, accountId) {
  const list = (reconciliations || []).filter(r => r.account === accountId);
  if (!list.length) return null;
  return [...list].sort((a, b) => (b.asOfDate || '').localeCompare(a.asOfDate || ''))[0];
}

/** True when the latest reconciliation variance is within tolerance (₱1). */
export function isReconciled(latest, tolerance = 1) {
  return !!latest && Math.abs((latest.variance || 0)) <= tolerance;
}
