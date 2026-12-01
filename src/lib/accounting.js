// ─── Accounting helpers ──────────────────────────────────────────
// Single source of truth for computing account balances and reconciliation.

/** Money movement for this account. Excluded entries have no financial effect. */
export function accountMovement(entry, accountId) {
  if (entry.excluded) return { moneyIn: 0, moneyOut: 0 };
  const raw = Number(entry.amount);
  const amount = Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
  const moneyIn = (entry.type === 'income' && entry.account === accountId)
    || (entry.type === 'transfer' && entry.toAccount === accountId) ? amount : 0;
  const moneyOut = (entry.type === 'expense' && entry.account === accountId)
    || (entry.type === 'transfer' && entry.account === accountId) ? amount : 0;
  return { moneyIn, moneyOut };
}

/** Build balances from the entire ledger BEFORE applying display filters. */
export function buildAccountRegister(entries, accountId, startingBalance = 0) {
  const ordered = (entries || [])
    .filter(e => e.account === accountId || (e.type === 'transfer' && e.toAccount === accountId))
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || '')
      || (a.createdAt || '').localeCompare(b.createdAt || '')
      || String(a.id || '').localeCompare(String(b.id || '')));
  let runningBalance = Number(startingBalance) || 0;
  return ordered.map(entry => {
    const movement = accountMovement(entry, accountId);
    runningBalance = Math.round((runningBalance + movement.moneyIn - movement.moneyOut) * 100) / 100;
    return { ...entry, ...movement, runningBalance };
  }).reverse();
}

export function filterAccountRegister(entries, { type = '', status = '', start = '', end = '', search = '' } = {}) {
  const query = search.trim().toLowerCase();
  return entries.filter(e => (!type || e.type === type)
    && (!status || e.status === status)
    && (!start || e.date >= start)
    && (!end || e.date <= end)
    && (!query || [e.payee, e.description, e.category].some(value => String(value || '').toLowerCase().includes(query))));
}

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
  let bal = Number(startingBalance) || 0;
  for (const e of entries || []) {
    if (asOf && e.date > asOf) continue;
    const { moneyIn, moneyOut } = accountMovement(e, accountId);
    bal = Math.round((bal + moneyIn - moneyOut) * 100) / 100;
  }
  return bal;
}

/** Latest reconcile record for an account, or null. */
export function latestReconcile(reconciliations, accountId) {
  const list = (reconciliations || []).filter(r => r.account === accountId);
  if (!list.length) return null;
  return [...list].sort((a, b) => (b.asOfDate || '').localeCompare(a.asOfDate || '')
    || (b.createdAt || '').localeCompare(a.createdAt || '')
    || String(b.id || '').localeCompare(String(a.id || '')))[0];
}

/** True when the latest reconciliation variance is within tolerance (₱1). */
export function isReconciled(latest, tolerance = 1) {
  return !!latest && !latest.invalidatedAt && latest.variance != null
    && latest.variance !== '' && Number.isFinite(Number(latest.variance)) && Math.abs(Number(latest.variance)) <= tolerance;
}
