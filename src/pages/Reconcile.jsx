import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, History } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { format, parseISO } from 'date-fns';
import { computeAccountBalance, latestReconcile, isReconciled } from '../lib/accounting';

const ACCOUNTS = [
  { value: 'rcbc',  label: 'RCBC',  color: '#60a5fa', sub: 'Main Bank Account' },
  { value: 'cash',  label: 'Cash',  color: '#fbbf24', sub: 'Physical Cash Box' },
  { value: 'gcash', label: 'GCash', color: '#34d399', sub: 'GCash Wallet' },
];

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
  const { ledgerEntries, accountSettings, saveAccountSettings, reconciliations, addReconciliation, updateLedgerEntry, loading } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [accountId, setAccountId] = useState(searchParams.get('account') || 'rcbc');
  const acct = ACCOUNTS.find(a => a.value === accountId) || ACCOUNTS[0];

  // Default as-of date = last weekday (GHL settles Mon–Fri)
  const lastWeekday = (() => {
    const d = new Date();
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return format(d, 'yyyy-MM-dd');
  })();
  const [recDate, setRecDate] = useState(lastWeekday);
  const [recActual, setRecActual] = useState('');
  const [recNote, setRecNote] = useState('');
  const [recSaved, setRecSaved] = useState(false);
  const [showHist, setShowHist] = useState(false);
  const [startBal, setStartBal] = useState('');
  const [startDate, setStartDate] = useState('');
  const [savedBal, setSavedBal] = useState(0);

  const acctSettings = (accountSettings || []).find(s => s.account === accountId);
  const startingBalance = acctSettings?.startingBalance ?? 0;

  useEffect(() => {
    if (acctSettings && savedBal === 0) {
      setStartBal(String(acctSettings.startingBalance ?? ''));
      setStartDate(acctSettings.startingBalanceDate || '');
      setSavedBal(1);
    }
  }, [acctSettings]);

  // Transactions for this account up to the as-of date (exclude excluded entries from balance but keep in list)
  const accountEntries = useMemo(() => {
    return (ledgerEntries || [])
      .filter(e => (e.account === accountId || e.toAccount === accountId) && e.date <= recDate)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt?.localeCompare(a.createdAt || '') || 0);
  }, [ledgerEntries, accountId, recDate]);

  const computedBalance = useMemo(() =>
    computeAccountBalance(ledgerEntries, accountId, recDate, startingBalance),
    [ledgerEntries, accountId, recDate, startingBalance]
  );

  // "Cleared" = marked cleared on the statement. Sum only those for cleared balance.
  const clearedEntries = accountEntries.filter(e => e.status === 'cleared' && !e.excluded);
  const clearedBalance = useMemo(() => {
    let bal = startingBalance;
    for (const e of clearedEntries) {
      if (e.account !== accountId && e.toAccount !== accountId) continue;
      if (e.type === 'income' && e.account === accountId) bal += e.amount;
      else if (e.type === 'expense' && e.account === accountId) bal -= e.amount;
      else if (e.type === 'transfer') {
        if (e.account === accountId) bal -= e.amount;
        if (e.toAccount === accountId) bal += e.amount;
      }
    }
    return bal;
  }, [clearedEntries, accountId, startingBalance]);

  const variance = Number(clearedBalance || 0) - Number(recActual || 0);
  const reconciled = Math.abs(variance) <= 1 && recActual !== '';

  const accountRecs = useMemo(() =>
    (reconciliations || []).filter(r => r.account === accountId).sort((a, b) => (b.asOfDate || '').localeCompare(a.asOfDate || '')),
    [reconciliations, accountId]
  );
  const latest = latestReconcile(reconciliations, accountId);

  if (loading) return (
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

        {/* Account picker */}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {ACCOUNTS.map(a => (
            <button key={a.value} onClick={() => { setAccountId(a.value); setRecActual(''); setRecSaved(false); }}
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
              {latest ? `Last: ${format(parseISO(latest.asOfDate), 'MMM d, yyyy')} · ${latest.variance === 0 ? '✓' : '△ ' + peso(latest.variance)}` : 'Never reconciled'}
            </span>
          </div>

          {(() => {
            const dow = new Date(recDate + 'T00:00:00').getDay();
            return dow === 0 || dow === 6 ? (
              <div style={{ background: 'rgba(251,191,36,0.07)', border: '1px solid rgba(251,191,36,0.2)', borderRadius: 8, padding: '8px 12px', fontSize: 11, color: '#fbbf24', marginBottom: 12 }}>
                ℹ️ {recDate} is a weekend. GHL settles Mon–Fri, so weekend sales land next weekday — the computed balance may look low. Pick the last weekday (default) or factor in in-transit payouts.
              </div>
            ) : null;
          })()}

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Ending date</div>
              <input type="date" value={recDate} onChange={e => { setRecDate(e.target.value); setRecSaved(false); }} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none' }} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Ending balance (statement)</div>
              <input type="number" step="0.01" value={recActual} onChange={e => setRecActual(e.target.value)} placeholder="0.00" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: 130 }} />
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
            <button onClick={() => { if (recActual === '') return; addReconciliation({ account: accountId, asOfDate: recDate, actualBalance: recActual, computedBalance: clearedBalance, note: recNote }); setRecSaved(true); }} style={{ background: variance === 0 ? 'var(--accent)' : 'var(--surface-2)', color: variance === 0 ? '#fff' : 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 18px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{recSaved ? 'Saved ✓' : 'Save'}</button>
            <button onClick={() => setShowHist(v => !v)} style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 12px', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}><History size={13} /> {showHist ? 'Hide' : 'History'}</button>
          </div>

          {recActual !== '' && Math.abs(variance) > 1 && (
            <div style={{ marginTop: 12, background: 'rgba(96,165,250,0.07)', border: '1px solid rgba(96,165,250,0.18)', borderRadius: 8, padding: '10px 12px', fontSize: 11, color: '#60a5fa', lineHeight: 1.6 }}>
              💡 The difference is likely <strong>platform fees</strong> — Grab/GHL deduct commission (MSF) + withholding tax from payouts, so your bank deposits are net of fees while Utak sales are gross.
              <br />To close the gap: check your Grab/GHL settlement files and log the fee total as a <strong>Platform Fees</strong> expense for the period.
            </div>
          )}

          {/* History */}
          {showHist && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              {accountRecs.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-3)' }}>No reconciliations saved yet.</div> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {accountRecs.map(r => (
                    <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, padding: '6px 8px', borderRadius: 8, background: 'var(--surface-2)' }}>
                      <span style={{ fontWeight: 700, color: 'var(--text-1)' }}>{format(parseISO(r.asOfDate), 'MMM d, yyyy')}</span>
                      <span style={{ color: 'var(--text-2)' }}>Actual {peso(r.actualBalance)}</span>
                      <span style={{ color: 'var(--text-2)' }}>Computed {peso(r.computedBalance)}</span>
                      <span style={{ marginLeft: 'auto', fontWeight: 800, color: r.variance === 0 ? '#34d399' : '#f87171' }}>{r.variance === 0 ? '✓ Reconciled' : `△ ${peso(r.variance)}`}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Transaction list — check off what's on the statement */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>Transactions to {format(parseISO(recDate), 'MMM d, yyyy')}</span>
            <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{clearedEntries.length}/{accountEntries.length} cleared</span>
          </div>

          {accountEntries.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: 32, marginBottom: 12 }}>📒</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)', marginBottom: 4 }}>No transactions on this date</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Add or import transactions for {acct.label}, then reconcile.</div>
            </div>
          ) : (
            <div style={{ maxHeight: 420, overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '40px 95px 55px 1fr 120px 110px', padding: '8px 16px', borderBottom: '1px solid var(--border)', gap: 8, fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                <div>Cleared</div><div>Date</div><div>Type</div><div>Payee / Memo</div><div>Category</div><div style={{ textAlign: 'right' }}>Amount</div>
              </div>
              {accountEntries.map(entry => (
                <div key={entry.id} style={{ display: 'grid', gridTemplateColumns: '40px 95px 55px 1fr 120px 110px', padding: '9px 16px', borderBottom: '1px solid var(--border)', gap: 8, alignItems: 'center', background: entry.excluded ? 'rgba(255,255,255,0.02)' : undefined, opacity: entry.excluded ? 0.5 : 1 }}>
                  <div>
                    <button onClick={() => updateLedgerEntry(entry.id, { status: entry.status === 'cleared' ? 'uncleared' : 'cleared' })}
                      title={entry.status === 'cleared' ? 'Mark uncleared' : 'Mark cleared'}
                      style={{ width: 22, height: 22, borderRadius: 5, border: '1px solid', borderColor: entry.status === 'cleared' ? '#34d399' : 'var(--border)', background: entry.status === 'cleared' ? 'rgba(52,211,153,0.15)' : 'transparent', color: entry.status === 'cleared' ? '#34d399' : 'var(--text-3)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {entry.status === 'cleared' && <Check size={12} />}
                    </button>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>{format(parseISO(entry.date), 'MMM d, yyyy')}</div>
                  <div><TypeBadge type={entry.type} /></div>
                  <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13, color: 'var(--text-1)' }}>{entry.payee || <span style={{ color: 'var(--text-3)', fontStyle: 'italic' }}>No payee</span>}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.category || <span style={{ fontStyle: 'italic' }}>Uncategorized</span>}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, textAlign: 'right', color: entry.type === 'income' ? '#34d399' : entry.type === 'expense' ? '#f87171' : 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                    {entry.type === 'income' ? '+' : entry.type === 'expense' ? '−' : ''}{peso(entry.amount)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Starting balance */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '14px 18px', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ fontSize: 11, color: 'var(--text-3)', maxWidth: 280, lineHeight: 1.5 }}>
            <strong style={{ color: 'var(--text-2)' }}>Starting balance:</strong> what {acct.label} held before your first recorded transaction. If the variance is the same on every reconciliation, adjust this.
          </div>
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Amount</div>
            <input type="number" step="0.01" value={startBal} onChange={e => setStartBal(e.target.value)} placeholder="0.00" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none', width: 110 }} />
          </div>
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>As of date</div>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', color: 'var(--text-1)', fontSize: 12, outline: 'none' }} />
          </div>
          <button onClick={() => { saveAccountSettings(accountId, startBal, startDate); setSavedBal(1); }} style={{ background: 'var(--surface-2)', color: 'var(--text-1)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Save Starting Balance</button>
        </div>

      </div>
    </div>
  );
}
