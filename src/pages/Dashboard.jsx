import React, { Suspense, useMemo, useState } from 'react';
import {
  TrendingUp, TrendingDown, ShoppingBag, Utensils,
  Percent, BarChart2
} from 'lucide-react';
import { format, getDay, differenceInDays } from 'date-fns';
import { useApp } from '../context/AppContext';
import DateRangePicker from '../components/DateRangePicker';
import { CountUp, Stagger, Rise, CircleReveal, GlassHero, Ambient } from '../components/DashMotion';
import '../styles/glassV2.css';

// The dashboard summary can paint without waiting for the 110 kB gzipped chart
// runtime. Charts download in a nested Suspense boundary after that first paint.
const DashboardCharts = React.lazy(() => import('../components/DashboardCharts'));

function DashboardChartsSkeleton() {
  return <div className="chart-card full" aria-label="Loading dashboard charts" style={{ minHeight: 260, display: 'grid', placeItems: 'center' }}>
    <div className="page-subtitle">Loading charts…</div>
  </div>;
}

import {
  peso, computeMetrics, getDateRange, parseUTakDate,
  filterTransactionsByDate, filterLineItemsByDate, DATE_RANGES
} from '../lib/utils';

// ─── Chart colours (soft powder palette) ──────────────────────
const C = {
  accent:  '#5b9cff',
  green:   '#6ee7a8',
  blue:    '#7db4ff',
  purple:  '#bfa3ff',
  yellow:  '#ffd97a',
  red:     '#f08080',
  muted:   'rgba(255,255,255,0.06)',
};

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function PesoSign({ size = 16 }) {
  return <span style={{ fontSize: size, fontWeight: 400, lineHeight: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>₱</span>;
}

// ─── Metric card ──────────────────────────────────────────────
function MetricCard({ label, amount, format = peso, icon: Icon, color, colorLight, sub, subDir, formula }) {
  return (
    <Rise className="metric-card">
      <div className="metric-header">
        <span className="metric-label">{label}</span>
        <div className="metric-icon" style={{ background: colorLight, color }}>
          <Icon size={16} />
        </div>
      </div>
      <div className="metric-value"><CountUp value={amount} format={format} /></div>
      {sub && (
        <div className={`metric-sub ${subDir}`}>
          {subDir === 'up' ? <TrendingUp size={12}/> : subDir === 'down' ? <TrendingDown size={12}/> : null}
          {sub}
        </div>
      )}
      {formula && (
        <div style={{
          marginTop: 8,
          paddingTop: 7,
          borderTop: '1px solid rgba(255,255,255,0.06)',
          fontSize: 10,
          color: 'rgba(255,255,255,0.28)',
          letterSpacing: '0.01em',
          fontFamily: 'monospace',
          lineHeight: 1.4,
        }}>
          {formula}
        </div>
      )}
    </Rise>
  );
}

const intFmt = (n) => Math.round(n).toLocaleString();
const pesoWhole = (n) => '₱' + Math.round(n).toLocaleString('en-PH');

// ─── Hero card ────────────────────────────────────────────────
function HeroCard({ metrics, totalTx, avgTx, rangeLabel }) {
  const margin = metrics.netSales > 0 ? metrics.grossProfit / metrics.netSales : 0;
  return (
    <GlassHero
      chip={rangeLabel} label="Net sales" value={metrics.netSales} format={pesoWhole}
      stats={[
        { label: 'Transactions', value: totalTx, format: intFmt },
        { label: 'Avg / order', value: avgTx, format: pesoWhole },
        { label: 'Gross profit', value: metrics.grossProfit, format: pesoWhole },
      ]}
      bar={margin}
      ring={{ pct: margin, label: 'Margin' }}
    />
  );
}

const rangeLabel = (key) => DATE_RANGES.find(r => r.key === key)?.label || 'Selected range';

// ─── Chart granularity ────────────────────────────────────────
function getGranularity(start, end) {
  const days = differenceInDays(end, start);
  if (days <= 1)   return 'hourly';
  if (days <= 90)  return 'daily';
  return 'monthly';
}

// ─── Build sales trend data ───────────────────────────────────
function buildTrendData(transactions, start, end, granOverride) {
  const gran = granOverride || getGranularity(start, end);
  const map = new Map();

  for (const tx of transactions) {
    if (!tx.date) continue;
    try {
      const d = parseUTakDate(tx.date);
      if (!d) continue;
      let key, sortKey;
      if (gran === 'hourly') {
        const h = tx.time ? parseInt(tx.time) : 0;
        key = `${h}:00`;
        sortKey = h;
      } else if (gran === 'daily') {
        key = format(d, 'MMM d');
        sortKey = d.getTime();
      } else if (gran === 'weekly') {
        const day = d.getDay();
        const mon = new Date(d);
        mon.setDate(d.getDate() - ((day + 6) % 7));
        key = `Wk ${format(mon, 'MMM d')}`;
        sortKey = mon.getTime();
      } else {
        key = format(d, 'MMM yyyy');
        sortKey = d.getTime();
      }
      const net = tx.total - tx.serviceAmount;
      const prev = map.get(key) || { net: 0, profit: 0, _sort: sortKey };
      map.set(key, { net: prev.net + net, profit: prev.profit + (net - tx.totalCost), _sort: Math.min(prev._sort, sortKey) });
    } catch { /* skip */ }
  }

  return Array.from(map.entries())
    .map(([name, v]) => ({ name, net: v.net, profit: v.profit, _sort: v._sort }))
    .sort((a, b) => a._sort - b._sort);
}

// ─── Top items ────────────────────────────────────────────────
function buildTopItems(lineItems, n = 8) {
  const map = new Map();
  for (const li of lineItems) {
    if (li.refunded) continue;
    const key = li.item || 'Unknown';
    const prev = map.get(key) || { qty: 0, revenue: 0 };
    map.set(key, { qty: prev.qty + li.quantity, revenue: prev.revenue + li.grossPrice });
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1].qty - a[1].qty)
    .slice(0, n)
    .map(([name, v]) => ({ name, qty: v.qty, revenue: v.revenue }));
}

// ─── Busiest hours ────────────────────────────────────────────
function buildHourlyData(transactions) {
  const fmt12 = h => { const p = h >= 12 ? 'PM' : 'AM'; const hr = h % 12 || 12; return `${hr}${p}`; };
  const counts = Array.from({ length: 24 }, (_, h) => ({ hour: fmt12(h), count: 0, sales: 0, _h: h }));
  for (const tx of transactions) {
    if (!tx.time) continue;
    const match = tx.time.match(/^(\d+):(\d+)([ap]m)?$/i);
    if (!match) continue;
    let h = parseInt(match[1]);
    const ampm = (match[3] || '').toLowerCase();
    if (ampm === 'pm' && h !== 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (h >= 0 && h < 24) {
      counts[h].count += 1;
      counts[h].sales += tx.total;
    }
  }
  return counts.filter(d => d.count > 0);
}

// ─── Busiest days ─────────────────────────────────────────────
function buildDayData(transactions) {
  const map = { Mon:0, Tue:0, Wed:0, Thu:0, Fri:0, Sat:0, Sun:0 };
  const salesMap = { Mon:0, Tue:0, Wed:0, Thu:0, Fri:0, Sat:0, Sun:0 };
  for (const tx of transactions) {
    if (!tx.date) continue;
    try {
      const d = parseUTakDate(tx.date);
      if (!d) continue;
      const dayIdx = (getDay(d) + 6) % 7; // Mon=0
      const dayName = DAYS_OF_WEEK[dayIdx];
      map[dayName]++;
      salesMap[dayName] += tx.total;
    } catch { /* skip */ }
  }
  return DAYS_OF_WEEK.map(d => ({ day: d, count: map[d], sales: salesMap[d] }));
}

// ─── Avg transaction value ────────────────────────────────────
function buildAvgTxData(transactions, start, end) {
  const gran = getGranularity(start, end);
  const map = new Map();
  for (const tx of transactions) {
    if (!tx.date || !tx.total) continue;
    try {
      const d = parseUTakDate(tx.date);
      if (!d) continue;
      const key = gran === 'hourly' ? format(d, 'ha') :
                  gran === 'daily'  ? format(d, 'MMM d') :
                                      format(d, 'MMM yyyy');
      const prev = map.get(key) || { total: 0, count: 0 };
      map.set(key, { total: prev.total + tx.total, count: prev.count + 1 });
    } catch { /* skip */ }
  }
  return Array.from(map.entries()).map(([name, v]) => ({
    name, avg: v.count ? v.total / v.count : 0
  }));
}

// ─── Dashboard ────────────────────────────────────────────────
export default function Dashboard() {
  const { transactions, lineItems, txLoading } = useApp();
  const [rangeKey, setRangeKey] = useState('this_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [granOverride, setGranOverride] = useState(null); // null = auto

  const { start, end, allDates } = useMemo(
    () => getDateRange(rangeKey, customStart, customEnd),
    [rangeKey, customStart, customEnd]
  );

  const filteredTx = useMemo(
    () => filterTransactionsByDate(transactions, start, end, allDates),
    [transactions, start, end, allDates]
  );

  const filteredItems = useMemo(
    () => filterLineItemsByDate(lineItems, start, end, allDates),
    [lineItems, start, end, allDates]
  );

  const metrics = useMemo(() => computeMetrics(filteredTx), [filteredTx]);

  // Chart data
  const trendData   = useMemo(() => buildTrendData(filteredTx, start, end, granOverride), [filteredTx, start, end, granOverride]);
  const activeGran  = granOverride || getGranularity(start, end);
  const topItems    = useMemo(() => buildTopItems(filteredItems), [filteredItems]);
  const hourlyData  = useMemo(() => buildHourlyData(filteredTx), [filteredTx]);
  const dayData     = useMemo(() => buildDayData(filteredTx), [filteredTx]);
  const avgTxData   = useMemo(() => buildAvgTxData(filteredTx, start, end), [filteredTx, start, end]);

  // Bar-color thresholds — computed once, not re-reduced inside each chart's
  // per-bar .map() (which was O(n²) on every render).
  const hourlyAvg = useMemo(
    () => (hourlyData.length ? hourlyData.reduce((s, d) => s + d.count, 0) / hourlyData.length : 0),
    [hourlyData]
  );
  const dayAvg = useMemo(
    () => (dayData.length ? dayData.reduce((s, d) => s + d.sales, 0) / dayData.length : 0),
    [dayData]
  );

  // Dine-in vs Takeout
  const orderTypeData = useMemo(() => {
    let dineIn = 0, takeOut = 0;
    for (const tx of filteredTx) {
      if (tx.type === 'dineIn') dineIn += tx.total;
      else takeOut += tx.total;
    }
    return [
      { name: 'Dine-in',  value: dineIn },
      { name: 'Takeout',  value: takeOut },
    ].filter(d => d.value > 0);
  }, [filteredTx]);

  // Payment method — parse split payments like "Cash 11199.91 gcash 636"
  const paymentData = useMemo(() => {
    const CANONICAL = ['Cash', 'GCash', 'Grab', 'Credit', 'Card'];
    const normalize = (s) => {
      const l = s.toLowerCase().trim();
      if (l === 'cash') return 'Cash';
      if (l === 'gcash') return 'GCash';
      if (l === 'grab') return 'Grab';
      if (l === 'credit') return 'Credit';
      if (l === 'card') return 'Card';
      return null;
    };
    const totals = {};
    CANONICAL.forEach(c => totals[c] = 0);

    for (const tx of filteredTx) {
      const raw = (tx.paymentType || '').trim();
      if (!raw) continue;

      // Try to parse split: "Cash 11199.91 gcash 636"
      // Pattern: methodName amount [methodName amount ...]
      const splitRegex = /([a-zA-Z]+)\s+([\d.]+)/g;
      const matches = [...raw.matchAll(splitRegex)];

      if (matches.length >= 2) {
        // Split payment — distribute each parsed amount
        for (const m of matches) {
          const cat = normalize(m[1]);
          const amt = parseFloat(m[2]) || 0;
          if (cat) totals[cat] += amt;
        }
      } else {
        // Single payment method — assign the full tx total
        const cat = normalize(raw);
        if (cat) {
          totals[cat] += tx.total;
        } else {
          // Fallback: try first word
          const firstWord = raw.split(/\s/)[0];
          const fallback = normalize(firstWord);
          if (fallback) totals[fallback] += tx.total;
          else {
            totals['Other'] = (totals['Other'] || 0) + tx.total;
          }
        }
      }
    }
    return Object.entries(totals)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({ name, value }));
  }, [filteredTx]);


  const totalTx = filteredTx.length;
  const avgTx = totalTx ? metrics.grossSales / totalTx : 0;

  const isEmpty = filteredTx.length === 0;
  // POS data streams in after first paint — distinguish "still loading" from
  // "genuinely no data" so the dashboard shows a spinner, not a false empty state.
  const isLoadingTx = txLoading && transactions.length === 0;

  return (
    <div className="glass-v2">
      <Ambient />
      <CircleReveal>
      {/* Page header */}
      <div className="page-header">
        <div>
          <div className="page-title">Dashboard</div>
          <div className="page-subtitle">A snapshot of your cafe's performance</div>
        </div>
        <DateRangePicker
          value={rangeKey}
          customStart={customStart}
          customEnd={customEnd}
          contextDate={start}
          onChange={(key, cs, ce) => { setRangeKey(key); setCustomStart(cs || ''); setCustomEnd(ce || ''); }}
        />
      </div>

      <Stagger className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        <HeroCard metrics={metrics} totalTx={totalTx} avgTx={avgTx} rangeLabel={rangeLabel(rangeKey)} />

        {/* Metric Cards */}
        <Stagger className="metric-grid">
          <MetricCard label="Gross Sales"    amount={metrics.grossSales}    icon={ShoppingBag}  color={C.green}  colorLight="rgba(110,231,168,0.10)"
            formula="Net Sales + Service Charge" />
          <MetricCard label="Gross Profit"   amount={metrics.grossProfit}   icon={PesoSign}     color={C.accent} colorLight="rgba(91,156,255,0.10)"
            formula="Net Sales − Cost of Goods" />
          <MetricCard label="Cost of Goods"  amount={metrics.cogs}          icon={Utensils}     color={C.purple} colorLight="rgba(191,163,255,0.10)"
            formula="└ subtracted from Net Sales" />
          <MetricCard label="Service Charge" amount={metrics.serviceCharge} icon={Percent}      color={C.yellow} colorLight="rgba(255,217,122,0.10)"
            formula="└ subtracted from Gross Sales" />
          <MetricCard label="Transactions"   amount={totalTx} format={intFmt}    icon={BarChart2}    color={C.blue}   colorLight="rgba(125,180,255,0.10)"
            sub={`Avg ${peso(avgTx)} / order`} />
        </Stagger>

        {isEmpty && isLoadingTx && (
          <Rise className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>⏳</div>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Loading sales data…</div>
            <div style={{ color: 'var(--text-2)', fontSize: 13 }}>
              Crunching your transactions — this only takes a moment.
            </div>
          </Rise>
        )}

        {isEmpty && !isLoadingTx && (
          <Rise className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📊</div>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>No sales data yet</div>
            <div style={{ color: 'var(--text-2)', fontSize: 13 }}>
              Upload a Utak transactions CSV from the Sales Tracking page to see your dashboard.
            </div>
          </Rise>
        )}

        {!isEmpty && (
          <Rise style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Suspense fallback={<DashboardChartsSkeleton />}>
            <DashboardCharts
              trendData={trendData}
              activeGran={activeGran}
              onGranularityChange={setGranOverride}
              hourlyData={hourlyData}
              hourlyAvg={hourlyAvg}
              dayData={dayData}
              dayAvg={dayAvg}
              orderTypeData={orderTypeData}
              paymentData={paymentData}
              metrics={metrics}
              avgTxData={avgTxData}
              topItems={topItems}
            />
          </Suspense>
          </Rise>
        )}
      </Stagger>
      </CircleReveal>
    </div>
  );
}
