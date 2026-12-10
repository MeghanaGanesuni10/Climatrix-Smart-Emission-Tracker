import React from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, BarChart3, FileText, Globe2 } from 'lucide-react';

const format = (value) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(value || 0);
const scopes = ['Scope 1', 'Scope 2', 'Scope 3'];

export default function Analytics({ data }) {
  if (!data) return <div className="card empty">Connect to the API to load organization analytics.</div>;
  const categories = Object.entries(data.category || {}).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const total = data.totalEmissions || 0;

  return <div className="analytics-page">
    <div className="metric-grid analytics-metrics">
      <Metric icon={Activity} label="Total emissions" value={total} unit="kg CO2e" />
      <Metric icon={FileText} label="Supported records" value={data.recordCount} unit="records" />
      <Metric icon={Globe2} label="Excluded legacy records" value={data.excludedLegacyRecordCount} unit="records" />
    </div>
    <div className="card chart-card analytics-trend">
      <div className="card-heading"><div><h2>Monthly emissions trend</h2><p>{data.reportingPeriod || data.year} · kg CO2e</p></div><span className="chart-legend"><i /> Supported records</span></div>
      {total > 0 ? <div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.monthly || []}><defs><linearGradient id="analyticsArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3478d4" stopOpacity={0.2} /><stop offset="100%" stopColor="#3478d4" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#e4ece7" vertical={false} /><XAxis dataKey="month" tick={{ fill: '#718178', fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: '#718178', fontSize: 11 }} axisLine={false} tickLine={false} width={48} /><Tooltip formatter={(value) => [`${format(value)} kg CO2e`, 'Emissions']} /><Area type="monotone" dataKey="emissions" stroke="#3478d4" strokeWidth={2.5} fill="url(#analyticsArea)" /></AreaChart></ResponsiveContainer></div> : <div className="no-chart"><BarChart3 /><strong>No supported activity in this reporting period</strong><span>Charts remain empty until supported records are available.</span></div>}
    </div>
    <div className="analytics-breakdowns">
      <div className="card recent-card"><div className="card-heading"><div><h2>Scope breakdown</h2><p>From the same supported records as the dashboard</p></div></div>{scopes.map((scope) => <div className="settings-row" key={scope}><span>{scope}</span><strong>{format(data.scopes?.[scope])} kg CO2e{total > 0 && <small> · {format(data.scopes?.[scope] / total * 100)}%</small>}</strong></div>)}</div>
      <div className="card recent-card"><div className="card-heading"><div><h2>Category breakdown</h2><p>Ranked by calculated emissions</p></div></div>{categories.length ? categories.map(([name, value]) => <div className="settings-row" key={name}><span>{name}</span><strong>{format(value)} kg CO2e <small>· {format(value / total * 100)}%</small></strong></div>) : <div className="empty-small">No supported category data for this reporting period.</div>}</div>
    </div>
  </div>;
}

function Metric({ icon: Icon, label, value, unit }) {
  return <div className="metric card"><div className="metric-top"><span>{label}</span><span className="metric-icon"><Icon size={18} /></span></div><div className="metric-value">{format(value)} <small>{unit}</small></div><div className="metric-sub">Reporting period total</div></div>;
}
