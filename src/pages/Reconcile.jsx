import { useState, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import ListPagination from '../components/ListPagination';
import { getListPage } from '../lib/listPagination';
import { Check, History } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { format, parseISO } from 'date-fns';
import { validEntryDate } from '../lib/profitLoss';
import { computeAccountBalance, latestReconcile, isReconciled } from '../lib/accounting';
import './MobileUsability.css';

const ACCOUNTS = [
  { value: 'rcbc',  label: 'RCBC',  color: '#60a5fa', sub: 'Main Bank Account' },
  { value: 'cash',  label: 'Cash',  color: '#fbbf24', sub: 'Physical Cash Box' },
  { value: 'gcash', label: 'GCash', color: '#34d399', sub: 'GCash Wallet' },
];

const displayDate = value => validEntryDate(value) ? format(parseISO(value), 'MMM d, yyyy') : 'Choose a valid date';

function peso(n) {
  return '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function TypeBadge({ type }) {
  const cfg = {
    income:   { l: 'In',  c: '#34d399', bg: 'rgba(52,211,153,0.12)' },
    expense:  { l: 'Out', c: '#f87171', bg: 'rgba(248,113,113,0.12)' },
    transfer: { l: 'Xfr', c: '#a78bfa', bg: 'rgba(167,139,250,0.12)' },
  }[type] || { l: '?', c: 'var(--text-3)', bg: 'rgba(255,255,255,0.06)' };
  return (
    <span style={{ display: 'inline-block', background: cfg.bg, color: cfg.c, padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 700 }}>{cfg.l}</span>
  );
}

export default function Reconcile() {
  const { ledgerEntries, accountSettings, saveAccountSettings, reconciliations, addReconciliation, updateLedgerEntry, loading, accountingLoading, accountingError } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [accountId, setAccountId] = useState(() => ACCOUNTS.some(a => a.value === searchParams.get('account')) ? searchParams.get('account') : 'rcbc');
  const acct = ACCOUNTS.find(a => a.value === accountId) || ACCOUNTS[0];

  // Default as-of date = last weekday (GHL settles Mon–Fri)
  const lastWeekday = (() => {
    const d = new Date();
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return format(d, 'yyyy-MM-dd');
  })();
  const [recDate, setRecDate] = useState(() => validEntryDate(searchParams.get('date')) ? searchParams.get('date') : lastWeekday);
  const [recActual, setRecActual] = useState('');
  const recNote = '';
  const [savedKey, setSavedKey] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const setRecSaved = () => setSavedKey(null);
  const [showHist, setShowHist] = useState(false);
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const listRef = useRef(null);
  function changePage(next) { setPage(next); listRef.current?.scrollTo({ top: 0 }); }
  const [openingDraft, setOpeningDraft] = useState(null);
  function updateWindow(nextAccount, nextDate) {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('account', nextAccount);
      next.set('date', nextDate);
      return next;
    }, { replace: true });
  }

  const acctSettings = (accountSettings || []).find(s => s.account === accountId);
  const startingBalance = acctSettings?.startingBalance ?? 0;

  // An untouched form follows the saved settings; a draft belongs to one account.
  const draft = openingDraft?.accountId === accountId ? openingDraft : {
    accountId, amount: String(startingBalance), date: acctSettings?.startingBalanceDate || '',
  };
  const { amount: startBal, date: startDate } = draft;

  const accountEntries = useMemo(() => {
    return (ledgerEntries || [])
      .filter(e => !e.excluded && (e.account === accountId || (e.type === 'transfer' && e.toAccount === accountId)) && e.date <= recDate)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt?.localeCompare(a.createdAt || '') || 0);
  }, [ledgerEntries, accountId, recDate]);

  const computedBalance = useMemo(() =>
    computeAccountBalance(ledgerEntries, accountId, recDate, startingBalance),
    [ledgerEntries, accountId, recDate, startingBalance]
  );

  // "Cleared" = marked cleared on the statement. Sum only those for cleared balance.
  const clearedEntries = useMemo(() => accountEntries.filter(e => e.status === 'cleared'), [accountEntries]);
  const clearedBalance = useMemo(() => computeAccountBalance(clearedEntries, accountId, recDate, startingBalance), [clearedEntries, accountId, recDate, startingBalance]);

  const validStatement = validEntryDate(recDate) && recActual.trim() !== '' && Number.isFinite(Number(recActual))
    && Math.abs(Number(recActual) * 100 - Math.round(Number(recActual) * 100)) < 0.000001;
  const variance = Math.round((clearedBalance - Number(recActual || 0)) * 100) / 100;
  const reconciled = validStatement && Math.abs(variance) <= 1;
  const entriesKey = useMemo(() => JSON.stringify(accountEntries.map(e => [e.id, e.updatedAt, e.status])), [accountEntries]);
  const currentKey = useMemo(() => ({ accountId, recDate, recActual, clearedBalance, entriesKey }), [accountId, recDate, recActual, clearedBalance, entriesKey]);
  const recSaved = savedKey === currentKey;

  const accountRecs = useMemo(() =>
    (reconciliations || []).filter(r => r.account === accountId).sort((a, b) => (b.asOfDate || '').localeCompare(a.asOfDate || '') || (b.createdAt || '').localeCompare(a.createdAt || '')),
    [reconciliations, accountId]
  );
  const latest = useMemo(() => latestReconcile(reconciliations, accountId), [reconciliations, accountId]);
  const pagination = getListPage(accountEntries, page);
  const historyPagination = getListPage(accountRecs, historyPage);

  async function save(action, success) {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      if (await action() === false) throw new Error('Changes were not saved. Check your connection and retry.');
      setMessage(success);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  if (accountingError) return <div className="page-body" role="alert">{accountingError}</div>;
  if (loading || accountingLoading) return (
    <div>
      <div className="page-header"><div><div className="page-title">Reconcile</div><div className="page-subtitle">Loading…</div></div></div>
      <div className="page-body">{/* skeleton */}</div>
    </div>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">Reconcile</div>
          <div className="page-subtitle">Verify your records against the bank statement</div>
        </div>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {message && <div role="status">{message}</div>}

        {/* Account picker */}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {ACCOUNTS.map(a => (
            <button key={a.value} className="mobile-tap-target" disabled={busy} onClick={() => { setMessage(''); setAccountId(a.value); updateWindow(a.value, recDate); changePage(1); setHistoryPage(1); setOpeningDraft(null); setRecActual(''); setRecSaved(false); }}
              style={{
                background: accountId === a.value ? 'var(--surface-2)' : 'var(--surface)',
                border: `1px solid ${accountId === a.value ? a.color : 'var(--border)'}`,
                borderRadius: 'var(--radius-lg)', padding: '14px 18px', flex: 1, minWidth: 160,
                cursor: 'pointer', textAlign: 'left',
              }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: a.color, flexShrink: 0 }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>{a.label}</span>
                {accountId === a.value && <span style={{ marginLeft: 'auto', fontSize: 10, color: a.color, background: 'var(--surface-3)', padding: '1px 6px', borderRadius: 4, fontWeight: 600 }}>Active</span>}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>{a.sub}</div>
            </button>
          ))}
        </div>

        {/* Statement header */}
        <div style={{ background: 'var(--surface)', border: `1px solid ${reconciled ? 'rgba(52,211,153,0.35)' : 'var(--border)'}`, borderRadius: 'var(--radius-lg)', padding: '16px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-1)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Statement</span>
            {reconciled && <span style={{ background: 'rgba(52,211,153,0.15)', color: '#34d399', padding: '3px 10px', borderRadius: 99, fontSize: 11, fontWeight: 700 }}>✓ Reconciled</span>}
            {!reconciled && recActual !== '' && <span style={{ background: 'rgba(248,113,113,0.12)', color: '#f87171', padding: '3px 10px', borderRadius: 99, fontSize: 11, fontWeight: 700 }}>△ Diff {peso(variance)}</span>}
            <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-3)' }}>
              {latest ? `Last: ${displayDate(latest.asOfDate)} · ${latest.invalidatedAt ? 'Needs recheck after edits' : isReconciled(latest) ? '✓' : '△ ' + peso(latest.variance)}` : 'Never reconciled'}
            </span>
          </div>

          {(() => {
            const dow = new Date(recDate + 'T00:00:00').getDay();
            return accountId === 'rcbc' && (dow === 0 || dow === 6) ? (
              <div style={{ background: 'rgba(251,191,36,0.07)', border: '1px solid rgba(251,191,36,0.2)', borderRadius: 8, padding: '8px 12px', fontSize: 11, color: '#fbbf24', marginBottom: 12 }}>
                ℹ️ {recDate} is a weekend. GHL settles Mon–Fri, so weekend sales land next weekday — the computed balance may look low. Pick the last weekday (default) or factor in in-transit payouts.
              </div>
            ) : null;
          })()}

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Ending date</div>
              <input className="mobile-form-control" type="date" aria-label="Statement ending date" disabled={busy} value={recDate} onChange={e => { setRecDate(e.target.value); if (validEntryDate(e.target.value)) updateWindow(accountId, e.target.value); changePage(1); setRecSaved(false); }} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none' }} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Ending balance (statement)</div>
              <input className="mobile-form-control" type="number" aria-label="Statement ending balance" disabled={busy} step="0.01" value={recActual} onChange={e => setRecActual(e.target.value)} placeholder="0.00" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: 130 }} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Computed balance</div>
              <div style={{ background: 'var(--surface-3)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', fontSize: 12, fontWeight: 700, color: 'var(--text-1)', minWidth: 110, fontVariantNumeric: 'tabular-nums' }}>{peso(computedBalance)}</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Cleared balance</div>
              <div style={{ background: 'var(--surface-3)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', fontSize: 12, fontWeight: 700, color: 'var(--text-1)', minWidth: 110, fontVariantNumeric: 'tabular-nums' }}>{peso(clearedBalance)}</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Variance</div>
              <div style={{ background: 'var(--surface-3)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', fontSize: 12, fontWeight: 800, color: variance === 0 ? '#34d399' : Math.abs(variance) <= 1 ? '#fbbf24' : '#f87171', minWidth: 110, fontVariantNumeric: 'tabular-nums' }}>{peso(variance)}</div>
            </div>
            <button disabled={busy || !validStatement || recSaved} onClick={() => save(async () => {
              const result = await addReconciliation({ account: accountId, asOfDate: recDate, actualBalance: recActual, computedBalance: clearedBalance, note: recNote });
              if (result !== false) setSavedKey(currentKey);
              return result;
            }, 'Reconciliation saved.')} style={{ background: variance === 0 ? 'var(--accent)' : 'var(--surface-2)', color: 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 18px', fontSize: 12, cursor: 'pointer' }}>{busy ? 'Saving…' : recSaved ? 'Saved ✓' : 'Save'}</button>
            <button onClick={() => setShowHist(v => !v)} style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 12px', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}><History size={13} /> {showHist ? 'Hide' : 'History'}</button>
          </div>

          {recActual !== '' && Math.abs(variance) > 1 && (
            <div style={{ marginTop: 12, background: 'rgba(96,165,250,0.07)', border: '1px solid rgba(96,165,250,0.18)', borderRadius: 8, padding: '10px 12px', fontSize: 11, color: '#60a5fa', lineHeight: 1.6 }}>
              Check uncleared, missing or duplicate transactions, the statement date and the opening balance. Compare each entry with the actual statement.
              <br />Imported deposits already reflect deducted fees. Only record another fee when the statement shows a separate charge that is missing from your ledger.
            </div>
          )}

          {/* History */}
          {showHist && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              {accountRecs.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-3)' }}>No reconciliations saved yet.</div> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {historyPagination.rows.map(r => (
                    <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, padding: '6px 8px', borderRadius: 8, background: 'var(--surface-2)' }}>
                      <span style={{ fontWeight: 700, color: 'var(--text-1)' }}>{displayDate(r.asOfDate)}</span>
                      <span style={{ color: 'var(--text-2)' }}>Actual {peso(r.actualBalance)}</span>
                      <span style={{ color: 'var(--text-2)' }}>Computed {peso(r.computedBalance)}</span>
                      <span style={{ marginLeft: 'auto', fontWeight: 800, color: isReconciled(r) ? '#34d399' : '#f87171' }}>{r.invalidatedAt ? 'Needs recheck after edits' : isReconciled(r) ? '✓ Reconciled' : `△ ${peso(r.variance)}`}</span>
                    </div>
                  ))}
                  <ListPagination pagination={historyPagination} onPageChange={setHistoryPage} label="Reconciliation history" disabled={busy} />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Transaction list — check off what's on the statement */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>Transactions to {displayDate(recDate)}</span>
            <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{clearedEntries.length}/{accountEntries.length} cleared</span>
          </div>

          {accountEntries.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: 32, marginBottom: 12 }}>📒</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)', marginBottom: 4 }}>No transactions on this date</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Add or import transactions for {acct.label}, then reconcile.</div>
            </div>
          ) : (
            <>
            <div className="mobile-scroll-hint" style={{ margin: '8px 16px 0' }}>Swipe to see category and amount</div>
            <div ref={listRef} className="mobile-scroll-region" role="region" aria-label="Statement transactions. Swipe horizontally to see category and amount." tabIndex={0} style={{ maxHeight: 420, overflow: 'auto' }}>
              <div style={{ display: 'grid', minWidth: 680, gridTemplateColumns: '40px 95px 55px minmax(180px, 1fr) 120px 110px', padding: '8px 16px', borderBottom: '1px solid var(--border)', gap: 8, fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                <div>Cleared</div><div>Date</div><div>Type</div><div>Payee / Memo</div><div>Category</div><div style={{ textAlign: 'right' }}>Amount</div>
              </div>
              {pagination.rows.map(entry => (
                <div key={entry.id} style={{ display: 'grid', minWidth: 680, gridTemplateColumns: '40px 95px 55px minmax(180px, 1fr) 120px 110px', padding: '9px 16px', borderBottom: '1px solid var(--border)', gap: 8, alignItems: 'center', background: entry.excluded ? 'rgba(255,255,255,0.02)' : undefined, opacity: entry.excluded ? 0.5 : 1 }}>
                  <div>
                    <button className="mobile-check-target" disabled={busy} onClick={() => save(() => updateLedgerEntry(entry.id, { status: entry.status === 'cleared' ? 'uncleared' : 'cleared' }), 'Cleared status saved.')}
                      aria-label={(entry.status === 'cleared' ? 'Mark uncleared: ' : 'Mark cleared: ') + (entry.payee || entry.id)}
                      title={entry.status === 'cleared' ? 'Mark uncleared' : 'Mark cleared'}
                      style={{ width: 22, height: 22, borderRadius: 5, border: '1px solid', borderColor: entry.status === 'cleared' ? '#34d399' : 'var(--border)', background: entry.status === 'cleared' ? 'rgba(52,211,153,0.15)' : 'transparent', color: entry.status === 'cleared' ? '#34d399' : 'var(--text-3)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {entry.status === 'cleared' && <Check size={12} />}
                    </button>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>{displayDate(entry.date)}</div>
                  <div><TypeBadge type={entry.type} /></div>
                  <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13, color: 'var(--text-1)' }}>{entry.payee || <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>No payee</span>}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.category || <span style={{ fontStyle: 'italic' }}>Uncategorized</span>}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, textAlign: 'right', color: entry.type === 'income' ? '#34d399' : entry.type === 'expense' ? '#f87171' : 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                    {entry.type === 'income' ? '+' : entry.type === 'expense' ? '−' : ''}{peso(entry.amount)}
                  </div>
                </div>
              ))}
            </div>
            </>
          )}
          <ListPagination pagination={pagination} onPageChange={changePage} label="Statement transactions" disabled={busy} />
        </div>

        {/* Starting balance */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '14px 18px', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ fontSize: 11, color: 'var(--text-3)', maxWidth: 280, lineHeight: 1.5 }}>
            <strong style={{ color: 'var(--text-2)' }}>Starting balance:</strong> what {acct.label} held before your first recorded transaction. Use a verified statement balance, dated before your first recorded transaction. Do not use it to hide unexplained differences.
          </div>
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Amount</div>
            <input type="number" disabled={busy} step="0.01" aria-label="Starting balance amount" value={startBal} onChange={e => setOpeningDraft({ ...draft, amount: e.target.value })} placeholder="0.00" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: 110 }} />
          </div>
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>As of date</div>
            <input type="date" disabled={busy} aria-label="Starting balance date" value={startDate} onChange={e => setOpeningDraft({ ...draft, date: e.target.value })} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none' }} />
          </div>
          <button disabled={busy} onClick={() => save(() => saveAccountSettings(accountId, startBal, startDate), 'Starting balance saved; earlier reconciliations need rechecking.')} style={{ background: 'var(--surface-2)', color: 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Save Starting Balance</button>
        </div>

      </div>
    </div>
  );
}
