import React, { useMemo, useState } from 'react';
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, ReferenceLine
} from 'recharts';
import {
  TrendingUp, TrendingDown, ShoppingBag, Utensils,
  Percent, BarChart2, Clock, CalendarDays,
  CreditCard, ArrowUpRight
} from 'lucide-react';
import { parse, format, getHours, getDay, differenceInDays, differenceInMonths } from 'date-fns';
import { useApp } from '../context/AppContext';
import DateRangePicker from '../components/DateRangePicker';
import ActivityLogPanel from '../components/ActivityLogPanel';
import {
  peso, computeMetrics, getDateRange, parseUTakDate,
  filterTransactionsByDate, filterLineItemsByDate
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

// ─── Animated sliding cursor for bar charts ───────────────────
function SlidingCursor({ x, y, width, height }) {
  if (x == null || y == null) return null;
  return (
    <rect
      x={x} y={y} width={width} height={height}
      rx={4} ry={4}
      fill="rgba(255,255,255,0.05)"
      style={{ transition: 'x 0.15s ease, y 0.15s ease, width 0.15s ease, height 0.15s ease' }}
    />
  );
}

// ─── Recharts custom tooltip ──────────────────────────────────
function CustomTooltip({ active, payload, label, prefix = '' }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{
      background: '#1a1a24', border: '1px solid rgba(255,255,255,0.12)',
      borderRadius: 10, padding: '10px 14px', fontSize: 13,
      boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
    }}>
      <p style={{ color: 'rgba(255,255,255,0.6)', marginBottom: 6, fontSize: 11 }}>{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>
          {prefix}{p.name}: {typeof p.value === 'number' ? p.value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : p.value}
        </p>
      ))}
    </div>
  );
}

function PesoTooltip(props) { return <CustomTooltip {...props} prefix="₱" />; }

function PesoSign({ size = 16 }) {
  return (
    <span style={{ fontSize: size, fontWeight: 400, lineHeight: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
      ₱
    </span>
  );
}

// ─── Metric card ──────────────────────────────────────────────
function MetricCard({ label, value, icon: Icon, color, colorLight, sub, subDir, formula }) {
  return (
    <div className="metric-card fade-in">
      <div className="metric-header">
        <span className="metric-label">{label}</span>
        <div className="metric-icon" style={{ background: colorLight, color }}>
          <Icon size={16} />
        </div>
      </div>
      <div className="metric-value">{value}</div>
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
    </div>
  );
}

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
  const { transactions, lineItems } = useApp();
  const [rangeKey, setRangeKey] = useState('this_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [granOverride, setGranOverride] = useState(null); // null = auto
  const [activityOpen, setActivityOpen] = useState(false);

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

  const PIE_COLORS = [C.accent, C.blue, C.green, C.purple, C.yellow];

  const totalTx = filteredTx.length;
  const avgTx = totalTx ? metrics.grossSales / totalTx : 0;

  const isEmpty = filteredTx.length === 0;

  return (
    <div>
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
        <button className="btn btn-ghost btn-sm" onClick={() => setActivityOpen(true)} style={{ marginLeft: 8 }}>
          <Clock size={14} />
          <span className="desktop-only">Activity</span>
        </button>
      </div>

      <ActivityLogPanel page="dashboard" open={activityOpen} onClose={() => setActivityOpen(false)} />

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

        {/* Metric Cards */}
        <div className="metric-grid">
          <MetricCard label="Net Sales"      value={peso(metrics.netSales)}      icon={TrendingUp}   color={C.blue}   colorLight="rgba(125,180,255,0.10)"
            formula="Gross Sales − Service Charge" />
          <MetricCard label="Gross Sales"    value={peso(metrics.grossSales)}    icon={ShoppingBag}  color={C.green}  colorLight="rgba(110,231,168,0.10)"
            formula="Net Sales + Service Charge" />
          <MetricCard label="Gross Profit"   value={peso(metrics.grossProfit)}   icon={PesoSign}     color={C.accent} colorLight="rgba(91,156,255,0.10)"
            formula="Net Sales − Cost of Goods" />
          <MetricCard label="Cost of Goods"  value={peso(metrics.cogs)}          icon={Utensils}     color={C.purple} colorLight="rgba(191,163,255,0.10)"
            formula="└ subtracted from Net Sales" />
          <MetricCard label="Service Charge" value={peso(metrics.serviceCharge)} icon={Percent}      color={C.yellow} colorLight="rgba(255,217,122,0.10)"
            formula="└ subtracted from Gross Sales" />
          <MetricCard label="Transactions"   value={totalTx.toLocaleString()}    icon={BarChart2}    color={C.blue}   colorLight="rgba(125,180,255,0.10)"
            sub={`Avg ${peso(avgTx)} / order`} />
        </div>

        {isEmpty && (
          <div className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📊</div>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>No sales data yet</div>
            <div style={{ color: 'var(--text-2)', fontSize: 13 }}>
              Upload a Utak transactions CSV from the Sales Tracking page to see your dashboard.
            </div>
          </div>
        )}

        {!isEmpty && (
          <>
            {/* Sales Trend */}
            <div className="chart-card full fade-in">
              <div className="chart-header">
                <div>
                  <div className="chart-title">Sales Trend</div>
                  <div className="chart-subtitle">Net Sales &amp; Gross Profit over time</div>
                </div>
                <div className="chart-granularity">
                  {[{ key: 'daily', label: 'Daily' }, { key: 'weekly', label: 'Weekly' }, { key: 'monthly', label: 'Monthly' }].map(opt => (
                    <button key={opt.label}
                      onClick={() => setGranOverride(opt.key)}
                      className={`granularity-btn ${activeGran === opt.key ? 'active' : ''}`}
                    >{opt.label}</button>
                  ))}
                </div>
              </div>
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={trendData} margin={{ top: 4, right: 16, bottom: 40, left: 0 }}
                  animationDuration={1000} animationEasing="ease-in-out">
                  <defs>
                    <linearGradient id="salesLine" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor={C.accent} />
                      <stop offset="100%" stopColor={C.purple} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="name"
                    interval={0}
                    angle={-35}
                    textAnchor="end"
                    tick={{ fill: 'var(--text-3)', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    height={50}
                  />
                  <YAxis tick={{ fill: 'var(--text-3)', fontSize: 11 }} axisLine={false} tickLine={false}
                    tickFormatter={v => '₱' + (v >= 1000 ? (v/1000).toFixed(0)+'k' : v)} />
                  <Tooltip content={<PesoTooltip />} animationDuration={0} />
                  <Legend wrapperStyle={{ fontSize: 12, color: 'var(--text-2)' }} />
                  <Line type="monotone" dataKey="net"    name="Net Sales"   stroke="url(#salesLine)" strokeWidth={2.5}
                    dot={{ r: 3, fill: C.accent, stroke: '#0d0d14', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: C.accent, stroke: '#fff', strokeWidth: 1.5 }} />
                  <Line type="monotone" dataKey="profit" name="Gross Profit" stroke={C.green}  strokeWidth={2} strokeDasharray="4 2"
                    dot={{ r: 3, fill: C.green, stroke: '#0d0d14', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: C.green, stroke: '#fff', strokeWidth: 1.5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* 2-col charts grid */}
            <div className="charts-grid">

              {/* Busiest Hours */}
              <div className="chart-card fade-in">
                <div className="chart-header">
                  <div>
                    <div className="chart-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Clock size={14} color="var(--accent)" /> Busiest Hours
                    </div>
                    <div className="chart-subtitle">
                      Transaction volume by hour
                      {hourlyData.length > 0 && (() => {
                        const avg = hourlyData.reduce((s, d) => s + d.count, 0) / hourlyData.length;
                        const peak = hourlyData.reduce((a, b) => b.count > a.count ? b : a, hourlyData[0]);
                        const slow = hourlyData.reduce((a, b) => b.count < a.count ? b : a, hourlyData[0]);
                        return <> · Peak <span style={{ color: '#5ee0c0', fontWeight: 600 }}>{peak.hour}</span> · Slow <span style={{ color: 'var(--red)', fontWeight: 600 }}>{slow.hour}</span></>;
                      })()}
                    </div>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={190}>
                  <BarChart data={hourlyData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="gradHours" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#5ee0c0" />
                        <stop offset="100%" stopColor="#3a9a8a" />
                      </linearGradient>
                      <linearGradient id="gradHoursDim" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3a7a6e" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#2a5a50" stopOpacity={0.4} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="hour" tick={{ fill: 'var(--text-3)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis hide />
                    <Tooltip content={<CustomTooltip />} cursor={<SlidingCursor />} animationDuration={0} />
                    <ReferenceLine y={hourlyData.length ? hourlyData.reduce((s, d) => s + d.count, 0) / hourlyData.length : 0} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" label={{ value: 'avg', fill: 'var(--text-3)', fontSize: 9, position: 'right' }} />
                    <Bar dataKey="count" name="Orders" radius={[4,4,0,0]} activeBar={{ fill: '#7df0d5', fillOpacity: 1 }}>
                      {hourlyData.map((entry, i) => {
                        const avg = hourlyData.reduce((s, d) => s + d.count, 0) / hourlyData.length;
                        return <Cell key={i} fill={entry.count >= avg ? 'url(#gradHours)' : 'url(#gradHoursDim)'} />;
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Busiest Days */}
              <div className="chart-card fade-in">
                <div className="chart-header">
                  <div>
                    <div className="chart-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CalendarDays size={14} color="var(--blue)" /> Busiest Days
                    </div>
                    <div className="chart-subtitle">
                      Sales by day of the week
                      {dayData.length > 0 && (() => {
                        const avg = dayData.reduce((s, d) => s + d.sales, 0) / dayData.length;
                        const peak = dayData.reduce((a, b) => b.sales > a.sales ? b : a, dayData[0]);
                        const slow = dayData.filter(d => d.sales > 0).reduce((a, b) => b.sales < a.sales ? b : a, dayData[0]);
                        return <> · Peak <span style={{ color: '#bfa3ff', fontWeight: 600 }}>{peak.day}</span> · Slow <span style={{ color: 'var(--red)', fontWeight: 600 }}>{slow.day}</span></>;
                      })()}
                    </div>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={190}>
                  <BarChart data={dayData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="gradDays" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#bfa3ff" />
                        <stop offset="100%" stopColor="#7a5fcf" />
                      </linearGradient>
                      <linearGradient id="gradDaysDim" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#6a5a8a" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#4a3a6a" stopOpacity={0.4} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="day" tick={{ fill: 'var(--text-3)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis hide />
                    <Tooltip content={<PesoTooltip />} cursor={<SlidingCursor />} animationDuration={0} />
                    <ReferenceLine y={dayData.reduce((s, d) => s + d.sales, 0) / dayData.length} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" label={{ value: 'avg', fill: 'var(--text-3)', fontSize: 9, position: 'right' }} />
                    <Bar dataKey="sales" name="Sales" radius={[4,4,0,0]} activeBar={{ fill: '#d4c0ff', fillOpacity: 1 }}>
                      {dayData.map((entry, i) => {
                        const avg = dayData.reduce((s, d) => s + d.sales, 0) / dayData.length;
                        return <Cell key={i} fill={entry.sales >= avg ? 'url(#gradDays)' : 'url(#gradDaysDim)'} />;
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Dine-in vs Takeout */}
              <div className="chart-card fade-in">
                <div className="chart-header">
                  <div>
                    <div className="chart-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Utensils size={14} color="var(--purple)" /> Order Type
                    </div>
                    <div className="chart-subtitle">Dine-in vs Takeout split</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
                  <ResponsiveContainer width="60%" height={180}>
                    <PieChart>
                      <Pie data={orderTypeData} dataKey="value" cx="50%" cy="50%"
                        innerRadius={50} outerRadius={75} paddingAngle={3}>
                        {orderTypeData.map((_, i) => (
                          <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v) => peso(v)} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {orderTypeData.map((d, i) => (
                      <div key={d.name}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                          <div style={{ width: 10, height: 10, borderRadius: '50%', background: PIE_COLORS[i] }} />
                          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{d.name}</span>
                        </div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{peso(d.value)}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                          {metrics.grossSales ? ((d.value / metrics.grossSales) * 100).toFixed(1) : 0}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Payment Method */}
              <div className="chart-card fade-in">
                <div className="chart-header">
                  <div>
                    <div className="chart-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CreditCard size={14} color="var(--green)" /> Payment Method
                    </div>
                    <div className="chart-subtitle">Cash vs GCash split</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <ResponsiveContainer width="60%" height={180}>
                    <PieChart>
                      <Pie data={paymentData} dataKey="value" cx="50%" cy="50%"
                        innerRadius={50} outerRadius={75} paddingAngle={3}>
                        {paymentData.map((_, i) => (
                          <Cell key={i} fill={[C.green, C.blue, C.purple][i % 3]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v) => peso(v)} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {paymentData.map((d, i) => (
                      <div key={d.name}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                          <div style={{ width: 10, height: 10, borderRadius: '50%', background: [C.green, C.blue, C.purple][i % 3] }} />
                          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{d.name}</span>
                        </div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{peso(d.value)}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                          {metrics.grossSales ? ((d.value / metrics.grossSales) * 100).toFixed(1) : 0}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Avg Transaction Value */}
              <div className="chart-card fade-in">
                <div className="chart-header">
                  <div>
                    <div className="chart-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <ArrowUpRight size={14} color="var(--yellow)" /> Avg. Transaction Value
                    </div>
                    <div className="chart-subtitle">How much each customer spends on average</div>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={190}>
                  <LineChart data={avgTxData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="avgLine" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#ffd97a" />
                        <stop offset="100%" stopColor="#f0a060" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--text-3)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--text-3)', fontSize: 10 }} axisLine={false} tickLine={false}
                      tickFormatter={v => '₱' + v.toFixed(0)} />
                    <Tooltip content={<PesoTooltip />} animationDuration={0} />
                    <Line type="monotone" dataKey="avg" name="Avg Value" stroke="url(#avgLine)" strokeWidth={2.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Top Items */}
              <div className="chart-card fade-in">
                <div className="chart-header">
                  <div>
                    <div className="chart-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      🏆 Top Selling Items
                    </div>
                    <div className="chart-subtitle">By quantity sold</div>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={190}>
                  <BarChart data={topItems} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="gradItems" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#f08080" />
                        <stop offset="100%" stopColor="#f0a0c0" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                    <XAxis type="number" tick={{ fill: 'var(--text-3)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" width={100}
                      tick={{ fill: 'var(--text-2)', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<CustomTooltip />} cursor={<SlidingCursor />} animationDuration={0} />
                    <Bar dataKey="qty" name="Qty Sold" fill="url(#gradItems)" radius={[0,4,4,0]} activeBar={{ fill: '#ffc0c0', fillOpacity: 1 }} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

            </div>
          </>
        )}
      </div>
    </div>
  );
}
