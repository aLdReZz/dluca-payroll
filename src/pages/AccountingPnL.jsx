import React, { useState, useMemo } from 'react';
import { TrendingUp, TrendingDown, DollarSign, ChevronDown, ChevronRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import DateRangePicker from '../components/DateRangePicker';
import { format, parseISO, startOfMonth, endOfMonth } from 'date-fns';

function peso(n) {
  return '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pctStr(part, total) {
  if (!total) return '';
  return `(${(part / total * 100).toFixed(1)}%)`;
}

// ─── P&L line row ─────────────────────────────────────────────────
function Row({ label, value, indent = 0, bold = false, topBorder = false, bottomBorder = false, valueColor, sub, expandable, expanded, onToggle, children }) {
  const color = valueColor || 'var(--text-1)';
  return (
    <>
      <div
        onClick={expandable ? onToggle : undefined}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: `${bold ? 14 : 11}px 24px`,
          paddingLeft: 24 + indent * 18,
          borderTop: topBorder ? (bold ? '2px solid var(--border)' : '1px solid var(--border)') : undefined,
          borderBottom: bottomBorder ? '1px solid var(--border)' : undefined,
          background: bold && indent === 0 ? 'rgba(255,255,255,0.025)' : undefined,
          cursor: expandable ? 'pointer' : undefined,
        }}
        className={expandable ? 'pnl-hover' : ''}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {expandable && <span style={{ color: 'var(--text-3)', display: 'flex' }}>{expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>}
          <span style={{ fontSize: 13, fontWeight: bold ? 700 : 400, color: indent > 0 ? 'var(--text-2)' : 'var(--text-1)' }}>{label}</span>
          {sub && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{sub}</span>}
        </div>
        <span style={{ fontSize: bold ? 14 : 13, fontWeight: bold ? 700 : 500, color, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.3px' }}>
          {value === null ? '—' : peso(value)}
        </span>
      </div>
      {expandable && expanded && children}
    </>
  );
}

function SectionLabel({ label }) {
  return (
    <div style={{
      padding: '10px 24px 4px', fontSize: 10, fontWeight: 700,
      color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.1em',
      borderTop: '1px solid var(--border)',
    }}>{label}</div>
  );
}

function KPI({ label, value, color, note }) {
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '16px 20px', flex: 1, minWidth: 130 }}>
      <div style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color, letterSpacing: '-0.5px', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {note && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>{note}</div>}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
export default function AccountingPnL() {
  const { transactions, ledgerEntries } = useApp();

  const defaultStart = format(startOfMonth(new Date()), 'yyyy-MM-dd');
  const defaultEnd   = format(endOfMonth(new Date()), 'yyyy-MM-dd');
  const [dStart, setDStart] = useState(defaultStart);
  const [dEnd,   setDEnd]   = useState(defaultEnd);

  const [expOpen,   setExpOpen]   = useState(true);
  const [incOpen,   setIncOpen]   = useState(true);
  const [posOpen,   setPosOpen]   = useState(false);

  // ─── POS sales (Utak CSV) ────────────────────────────────────
  const filteredTx = useMemo(() =>
    (transactions || []).filter(t => t.date && t.date >= dStart && t.date <= dEnd),
    [transactions, dStart, dEnd]
  );
  const posSales      = filteredTx.reduce((s, t) => s + (t.total || 0), 0);
  const posServiceChg = filteredTx.reduce((s, t) => s + (t.serviceAmount || 0), 0);
  const posCogs       = filteredTx.reduce((s, t) => s + (t.totalCost || 0), 0);
  const posNetSales   = posSales - posServiceChg;
  const posGrossProfit = posNetSales - posCogs;

  // ─── Ledger entries filtered ─────────────────────────────────
  const filteredLedger = useMemo(() =>
    (ledgerEntries || []).filter(e => e.date >= dStart && e.date <= dEnd && e.type !== 'transfer'),
    [ledgerEntries, dStart, dEnd]
  );

  // Income by category
  const incomeMap = useMemo(() => {
    const m = {};
    filteredLedger.filter(e => e.type === 'income').forEach(e => {
      m[e.category] = (m[e.category] || 0) + e.amount;
    });
    return m;
  }, [filteredLedger]);
  const totalLedgerIncome = Object.values(incomeMap).reduce((s, v) => s + v, 0);

  // Expenses by category
  const expenseMap = useMemo(() => {
    const m = {};
    filteredLedger.filter(e => e.type === 'expense').forEach(e => {
      m[e.category] = (m[e.category] || 0) + e.amount;
    });
    return m;
  }, [filteredLedger]);
  const totalLedgerExpense = Object.values(expenseMap).reduce((s, v) => s + v, 0);

  // ─── Totals ───────────────────────────────────────────────────
  const totalRevenue   = posSales + totalLedgerIncome;
  const totalExpenses  = totalLedgerExpense;
  const grossProfit    = posGrossProfit;
  const netProfit      = grossProfit + totalLedgerIncome - totalLedgerExpense;
  const grossMargin    = totalRevenue ? (grossProfit / totalRevenue * 100).toFixed(1) : null;
  const netMargin      = totalRevenue ? (netProfit   / totalRevenue * 100).toFixed(1) : null;

  const noPosData    = filteredTx.length === 0;
  const noLedgerData = filteredLedger.length === 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">Profit &amp; Loss</div>
          <div className="page-subtitle">{format(parseISO(dStart), 'MMM d')} – {format(parseISO(dEnd), 'MMM d, yyyy')}</div>
        </div>
        <DateRangePicker start={dStart} end={dEnd} onApply={(s, e) => { setDStart(s); setDEnd(e); }} />
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* KPIs */}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <KPI label="Total Revenue"   value={peso(totalRevenue)}   color="var(--text-1)"                        note={`${filteredTx.length} POS txns`} />
          <KPI label="Gross Profit"    value={peso(grossProfit)}    color={grossProfit  >= 0 ? '#34d399' : '#f87171'} note={grossMargin ? `${grossMargin}% margin` : undefined} />
          <KPI label="Total Expenses"  value={peso(totalExpenses)}  color="#f87171"                              note={`${filteredLedger.filter(e=>e.type==='expense').length} entries`} />
          <KPI label="Net Profit"      value={peso(netProfit)}      color={netProfit    >= 0 ? '#34d399' : '#f87171'} note={netMargin ? `${netMargin}% net margin` : undefined} />
        </div>

        {/* Warnings */}
        {(noPosData || noLedgerData) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {noPosData && (
              <div style={{ background: 'rgba(251,191,36,0.07)', border: '1px solid rgba(251,191,36,0.2)', borderRadius: 'var(--radius)', padding: '10px 14px', fontSize: 12, color: '#fbbf24', display: 'flex', gap: 8 }}>
                ⚠️ No POS sales data for this period. Upload a Utak CSV on the Sales page.
              </div>
            )}
            {noLedgerData && (
              <div style={{ background: 'rgba(96,165,250,0.07)', border: '1px solid rgba(96,165,250,0.15)', borderRadius: 'var(--radius)', padding: '10px 14px', fontSize: 12, color: '#60a5fa', display: 'flex', gap: 8 }}>
                ℹ️ No manual ledger entries for this period. Add them in Accounting → Transactions.
              </div>
            )}
          </div>
        )}

        {/* P&L Statement */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>

          {/* Statement header */}
          <div style={{ padding: '14px 24px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)' }}>Income Statement</div>
            <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{format(parseISO(dStart), 'MMM d')} – {format(parseISO(dEnd), 'MMM d, yyyy')}</div>
          </div>

          {/* REVENUE */}
          <SectionLabel label="Revenue" />

          <Row label="POS Sales (Cash Register)"   value={posSales}         indent={1}
            expandable expanded={posOpen} onToggle={() => setPosOpen(v=>!v)}
            sub={`${filteredTx.length} transactions`}>
            <Row label="Service Charge"  value={-posServiceChg} indent={2} valueColor={posServiceChg ? '#f87171' : 'var(--text-3)'} />
            <Row label="COGS"            value={-posCogs}       indent={2} valueColor={posCogs ? '#f87171' : 'var(--text-3)'} />
          </Row>

          {Object.entries(incomeMap).sort((a,b) => b[1]-a[1]).map(([cat, amt]) => (
            <Row key={cat} label={cat} value={amt} indent={1} valueColor="#34d399" />
          ))}

          <Row label="Total Revenue" value={totalRevenue} bold topBorder
            valueColor="var(--text-1)" />

          {/* COGS & GROSS PROFIT */}
          <SectionLabel label="Cost of Goods Sold" />
          <Row label="Cost of Goods Sold" value={-posCogs} indent={1} valueColor={posCogs ? '#f87171' : 'var(--text-3)'} />
          <Row label="Gross Profit" value={grossProfit} bold topBorder
            valueColor={grossProfit >= 0 ? '#34d399' : '#f87171'}
            sub={grossMargin ? `${pctStr(grossProfit, totalRevenue)} of revenue` : ''} />

          {/* OPERATING EXPENSES */}
          <SectionLabel label="Operating Expenses" />
          <Row label="Operating Expenses" value={-totalLedgerExpense}
            valueColor={totalLedgerExpense ? '#f87171' : 'var(--text-3)'}
            sub={`${filteredLedger.filter(e=>e.type==='expense').length} entries`}
            expandable expanded={expOpen} onToggle={() => setExpOpen(v=>!v)}>
            {Object.entries(expenseMap).sort((a,b) => b[1]-a[1]).map(([cat, amt]) => (
              <Row key={cat} label={cat} value={-amt} indent={2} valueColor="#f87171" />
            ))}
          </Row>

          {/* OTHER INCOME */}
          {totalLedgerIncome > 0 && (
            <>
              <SectionLabel label="Other Income (Ledger)" />
              <Row label="Other Income" value={totalLedgerIncome}
                valueColor="#34d399"
                expandable expanded={incOpen} onToggle={() => setIncOpen(v=>!v)}>
                {Object.entries(incomeMap).sort((a,b) => b[1]-a[1]).map(([cat, amt]) => (
                  <Row key={cat} label={cat} value={amt} indent={2} valueColor="#34d399" />
                ))}
              </Row>
            </>
          )}

          {/* NET PROFIT */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '18px 24px',
            borderTop: '2px solid var(--border)',
            background: netProfit >= 0 ? 'rgba(52,211,153,0.04)' : 'rgba(248,113,113,0.04)',
          }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-1)' }}>Net Profit</div>
              {netMargin && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{netMargin}% net margin</div>}
            </div>
            <div style={{ fontSize: 24, fontWeight: 800, color: netProfit >= 0 ? '#34d399' : '#f87171', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.5px' }}>
              {netProfit >= 0 ? '+' : ''}{peso(netProfit)}
            </div>
          </div>
        </div>

        {/* Formula note */}
        <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '12px 16px', fontSize: 11, color: 'var(--text-3)', lineHeight: 1.8 }}>
          <strong style={{ color: 'var(--text-2)' }}>POS Sales</strong> come from your Utak CSV uploads.{' '}
          <strong style={{ color: 'var(--text-2)' }}>Operating Expenses &amp; Other Income</strong> come from Accounting → Transactions (manual ledger entries).{' '}
          <strong style={{ color: 'var(--text-2)' }}>Transfers</strong> between accounts are excluded from P&amp;L.
        </div>
      </div>

      <style>{`.pnl-hover:hover { background: var(--surface-2) !important; }`}</style>
    </div>
  );
}
