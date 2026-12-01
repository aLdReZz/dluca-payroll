import { affectedReconciliations, validateManualEntry } from './profitLoss.js';

// Keep the stable category ID in sync with its display name on every edit path.
export function ledgerPatch(original, updates, accounts, stamp = {}) {
  const next = { ...original, ...updates, ...stamp, id: original.id };
  if (updates.category !== undefined || next.type === 'transfer') {
    next.categoryId = next.type === 'transfer' ? '' : accounts.find(a => a.name === next.category)?.id || '';
  }
  if (!next.excluded) {
    const error = validateManualEntry(next, accounts);
    if (error) throw new Error(error);
  }
  return next;
}

export function reconciliationInvalidations(changes, reconciliations, now) {
  const affected = new Map();
  const fields = ['date', 'type', 'amount', 'account', 'toAccount', 'status', 'excluded'];
  for (const { before, after } of changes) {
    if (before && after && !fields.some(key => before[key] !== after[key])) continue;
    for (const record of affectedReconciliations(before, after, reconciliations)) {
      affected.set(record.id, { ...record, invalidatedAt: now });
    }
  }
  return [...affected.values()];
}

export function ledgerFingerprint(entry) {
  return JSON.stringify([entry.account, entry.date, entry.type, Math.round(Number(entry.amount) * 100),
    String(entry.payee || '').trim().toLowerCase(), String(entry.description || '').trim().toLowerCase()]);
}
