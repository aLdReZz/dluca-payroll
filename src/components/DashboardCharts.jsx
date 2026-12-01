import { Clock, CalendarDays, Utensils, CreditCard, ArrowUpRight } from 'lucide-react';
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import { peso } from '../lib/utils';

const C = {
  accent: '#5b9cff', green: '#6ee7a8', blue: '#7db4ff', purple: '#bfa3ff',
  yellow: '#ffd97a', red: '#f08080',
};
const PIE_COLORS = [C.accent, C.blue, C.green, C.purple, C.yellow];

function SlidingCursor({ x, y, width, height }) {
  if (x == null || y == null) return null;
  return <rect x={x} y={y} width={width} height={height} rx={4} ry={4}
    fill="rgba(255,255,255,0.05)"
    style={{ transition: 'x 0.15s ease, y 0.15s ease, width 0.15s ease, height 0.15s ease' }} />;
}

function CustomTooltip({ active, payload, label, prefix = '' }) {
  if (!active || !payload?.length) return null;
  return <div style={{ background: '#1a1a24', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10,
    padding: '10px 14px', fontSize: 13, boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}>
    <p style={{ color: 'rgba(255,255,255,0.6)', marginBottom: 6, fontSize: 11 }}>{label}</p>
    {payload.map((item, index) => <p key={index} style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>
      {item.name}: {prefix}{typeof item.value === 'number' ? item.value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : item.value}
    </p>)}
  </div>;
}
const PesoTooltip = props => <CustomTooltip {...props} prefix="₱" />;

export default function DashboardCharts({ trendData, activeGran, onGranularityChange, hourlyData, hourlyAvg,
  dayData, dayAvg, orderTypeData, paymentData, metrics, avgTxData, topItems }) {
  return <>
    <div className="chart-card full fade-in">
      <div className="chart-header">
        <div><div className="chart-title">Sales Trend</div><div className="chart-subtitle">Net Sales over time</div></div>
        <div className="chart-granularity">
          {[['daily','Daily'],['weekly','Weekly'],['monthly','Monthly']].map(([key,label]) =>
            <button key={key} onClick={() => onGranularityChange(key)} className={`granularity-btn ${activeGran === key ? 'active' : ''}`}>{label}</button>)}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={trendData} margin={{ top: 4, right: 16, bottom: 40, left: 0 }} animationDuration={1000} animationEasing="ease-in-out">
          <defs><linearGradient id="salesLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor={C.accent}/><stop offset="100%" stopColor={C.purple}/></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false}/>
          <XAxis dataKey="name" interval={0} angle={-35} textAnchor="end" tick={{ fill:'var(--text-3)',fontSize:10 }} axisLine={false} tickLine={false} height={50}/>
          <YAxis tick={{ fill:'var(--text-3)',fontSize:11 }} axisLine={false} tickLine={false} tickFormatter={value => `₱${value >= 1000 ? `${(value/1000).toFixed(0)}k` : value}`}/>
          <Tooltip content={<PesoTooltip/>} animationDuration={0}/>
          <Line type="monotone" dataKey="net" name="Net Sales" stroke="url(#salesLine)" strokeWidth={2.5}
            dot={{ r:3,fill:C.accent,stroke:'#0d0d14',strokeWidth:1.5 }} activeDot={{ r:5,fill:C.accent,stroke:'#fff',strokeWidth:1.5 }}/>
        </LineChart>
      </ResponsiveContainer>
    </div>

    <div className="charts-grid">
      <div className="chart-card fade-in">
        <div className="chart-header"><div>
          <div className="chart-title" style={{display:'flex',alignItems:'center',gap:6}}><Clock size={14} color="var(--accent)"/> Busiest Hours</div>
          <div className="chart-subtitle">Transaction volume by hour{hourlyData.length > 0 && (() => {
            const peak=hourlyData.reduce((a,b)=>b.count>a.count?b:a,hourlyData[0]);
            const slow=hourlyData.reduce((a,b)=>b.count<a.count?b:a,hourlyData[0]);
            return <> · Peak <span style={{color:'#5ee0c0',fontWeight:600}}>{peak.hour}</span> · Slow <span style={{color:'var(--red)',fontWeight:600}}>{slow.hour}</span></>;
          })()}</div>
        </div></div>
        <ResponsiveContainer width="100%" height={190}><BarChart data={hourlyData} margin={{top:4,right:8,bottom:0,left:0}}>
          <defs><linearGradient id="gradHours" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5ee0c0"/><stop offset="100%" stopColor="#3a9a8a"/></linearGradient>
            <linearGradient id="gradHoursDim" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3a7a6e" stopOpacity={0.5}/><stop offset="100%" stopColor="#2a5a50" stopOpacity={0.4}/></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false}/><XAxis dataKey="hour" tick={{fill:'var(--text-3)',fontSize:10}} axisLine={false} tickLine={false}/><YAxis hide/>
          <Tooltip content={<CustomTooltip/>} cursor={<SlidingCursor/>} animationDuration={0}/><ReferenceLine y={hourlyAvg} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" label={{value:'avg',fill:'var(--text-3)',fontSize:9,position:'right'}}/>
          <Bar dataKey="count" name="Orders" radius={[4,4,0,0]} activeBar={{fill:'#7df0d5',fillOpacity:1}}>{hourlyData.map((entry,index)=><Cell key={index} fill={entry.count>=hourlyAvg?'url(#gradHours)':'url(#gradHoursDim)'}/>)}</Bar>
        </BarChart></ResponsiveContainer>
      </div>

      <div className="chart-card fade-in">
        <div className="chart-header"><div>
          <div className="chart-title" style={{display:'flex',alignItems:'center',gap:6}}><CalendarDays size={14} color="var(--blue)"/> Busiest Days</div>
          <div className="chart-subtitle">Sales by day of the week{dayData.length > 0 && (() => {
            const peak=dayData.reduce((a,b)=>b.sales>a.sales?b:a,dayData[0]);
            const nonEmpty=dayData.filter(item=>item.sales>0); const slow=nonEmpty.length?nonEmpty.reduce((a,b)=>b.sales<a.sales?b:a):dayData[0];
            return <> · Peak <span style={{color:'#bfa3ff',fontWeight:600}}>{peak.day}</span> · Slow <span style={{color:'var(--red)',fontWeight:600}}>{slow.day}</span></>;
          })()}</div>
        </div></div>
        <ResponsiveContainer width="100%" height={190}><BarChart data={dayData} margin={{top:4,right:8,bottom:0,left:0}}>
          <defs><linearGradient id="gradDays" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#bfa3ff"/><stop offset="100%" stopColor="#7a5fcf"/></linearGradient>
            <linearGradient id="gradDaysDim" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6a5a8a" stopOpacity={0.5}/><stop offset="100%" stopColor="#4a3a6a" stopOpacity={0.4}/></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false}/><XAxis dataKey="day" tick={{fill:'var(--text-3)',fontSize:10}} axisLine={false} tickLine={false}/><YAxis hide/>
          <Tooltip content={<PesoTooltip/>} cursor={<SlidingCursor/>} animationDuration={0}/><ReferenceLine y={dayAvg} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" label={{value:'avg',fill:'var(--text-3)',fontSize:9,position:'right'}}/>
          <Bar dataKey="sales" name="Sales" radius={[4,4,0,0]} activeBar={{fill:'#d4c0ff',fillOpacity:1}}>{dayData.map((entry,index)=><Cell key={index} fill={entry.sales>=dayAvg?'url(#gradDays)':'url(#gradDaysDim)'}/>)}</Bar>
        </BarChart></ResponsiveContainer>
      </div>

      <div className="chart-card fade-in">
        <div className="chart-header"><div><div className="chart-title" style={{display:'flex',alignItems:'center',gap:6}}><Utensils size={14} color="var(--purple)"/> Order Type</div><div className="chart-subtitle">Dine-in vs Takeout split</div></div></div>
        <div style={{display:'flex',alignItems:'center',gap:0}}><ResponsiveContainer width="60%" height={180}><PieChart><Pie data={orderTypeData} dataKey="value" cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3}>{orderTypeData.map((_,index)=><Cell key={index} fill={PIE_COLORS[index%PIE_COLORS.length]}/>)}</Pie><Tooltip formatter={value=>peso(value)}/></PieChart></ResponsiveContainer>
          <LegendList data={orderTypeData} colors={PIE_COLORS} total={metrics.grossSales}/></div>
      </div>

      <div className="chart-card fade-in">
        <div className="chart-header"><div><div className="chart-title" style={{display:'flex',alignItems:'center',gap:6}}><CreditCard size={14} color="var(--green)"/> Payment Method</div><div className="chart-subtitle">Cash vs GCash split</div></div></div>
        <div style={{display:'flex',alignItems:'center'}}><ResponsiveContainer width="60%" height={180}><PieChart><Pie data={paymentData} dataKey="value" cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3}>{paymentData.map((_,index)=><Cell key={index} fill={[C.green,C.blue,C.purple][index%3]}/>)}</Pie><Tooltip formatter={value=>peso(value)}/></PieChart></ResponsiveContainer>
          <LegendList data={paymentData} colors={[C.green,C.blue,C.purple]} total={metrics.grossSales}/></div>
      </div>

      <div className="chart-card fade-in">
        <div className="chart-header"><div><div className="chart-title" style={{display:'flex',alignItems:'center',gap:6}}><ArrowUpRight size={14} color="var(--yellow)"/> Avg. Transaction Value</div><div className="chart-subtitle">How much each customer spends on average</div></div></div>
        <ResponsiveContainer width="100%" height={190}><LineChart data={avgTxData} margin={{top:4,right:8,bottom:0,left:0}}><defs><linearGradient id="avgLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#ffd97a"/><stop offset="100%" stopColor="#f0a060"/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false}/><XAxis dataKey="name" tick={{fill:'var(--text-3)',fontSize:10}} axisLine={false} tickLine={false}/><YAxis tick={{fill:'var(--text-3)',fontSize:10}} axisLine={false} tickLine={false} tickFormatter={value=>`₱${value.toFixed(0)}`}/><Tooltip content={<PesoTooltip/>} animationDuration={0}/><Line type="monotone" dataKey="avg" name="Avg Value" stroke="url(#avgLine)" strokeWidth={2.5} dot={false}/></LineChart></ResponsiveContainer>
      </div>

      <div className="chart-card fade-in">
        <div className="chart-header"><div><div className="chart-title">🏆 Top Selling Items</div><div className="chart-subtitle">By quantity sold</div></div></div>
        <ResponsiveContainer width="100%" height={190}><BarChart data={topItems} layout="vertical" margin={{top:0,right:16,bottom:0,left:0}}><defs><linearGradient id="gradItems" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#f08080"/><stop offset="100%" stopColor="#f0a0c0"/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false}/><XAxis type="number" tick={{fill:'var(--text-3)',fontSize:10}} axisLine={false} tickLine={false}/><YAxis type="category" dataKey="name" width={100} tick={{fill:'var(--text-2)',fontSize:11}} axisLine={false} tickLine={false}/><Tooltip content={<CustomTooltip/>} cursor={<SlidingCursor/>} animationDuration={0}/><Bar dataKey="qty" name="Qty Sold" fill="url(#gradItems)" radius={[0,4,4,0]} activeBar={{fill:'#ffc0c0',fillOpacity:1}}/></BarChart></ResponsiveContainer>
      </div>
    </div>
  </>;
}

function LegendList({ data, colors, total }) {
  return <div style={{flex:1,display:'flex',flexDirection:'column',gap:10}}>{data.map((item,index)=><div key={item.name}>
    <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:2}}><div style={{width:10,height:10,borderRadius:'50%',background:colors[index%colors.length]}}/><span style={{fontSize:12,color:'var(--text-2)'}}>{item.name}</span></div>
    <div style={{fontSize:14,fontWeight:600}}>{peso(item.value)}</div><div style={{fontSize:11,color:'var(--text-3)'}}>{total?((item.value/total)*100).toFixed(1):0}%</div>
  </div>)}</div>;
}
