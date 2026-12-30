import React, { useEffect, useState } from 'react';
import { Building2, CalendarDays } from 'lucide-react';
import { api } from './api.js';

const empty = { organizationType: 'company', officialEmail: '', website: '', reportingFrequency: 'annually', reportingCurrency: 'INR', reportingPeriodStartMonth: 4 };
export default function ReportingSettings({ ping }) {
  const [saved, setSaved] = useState(empty);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/organization').then(org => { const values = { ...empty, ...org }; setSaved(values); setForm(values); }).catch(e => setError(e.message)); }, []);
  function change(key, value) { setForm(current => ({ ...current, [key]: value })); }
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const next = { ...form, reportingPeriodStartMonth: Number(form.reportingPeriodStartMonth) }; const result = await api('/organization', { method: 'PATCH', body: JSON.stringify(next) }); const values = { ...empty, ...result }; setSaved(values); setForm(values); ping('Reporting settings saved'); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="settings-layout">
    {error && <div className="error-banner">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
    <div className="card settings-card"><div className="settings-section"><div className="settings-symbol"><Building2 size={18}/></div><div><h2>Organization details</h2><p>Contact and classification information for reports.</p></div></div>
      <form className="settings-form" onSubmit={save}>
        <label>Organization type<select value={form.organizationType} onChange={e => change('organizationType', e.target.value)}>{[['company','Company'],['nonprofit','Nonprofit'],['government','Government'],['education','Education'],['other','Other']].map(([v,n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <label>Official email<input type="email" value={form.officialEmail} onChange={e => change('officialEmail', e.target.value)}/></label>
        <label>Website<input type="url" placeholder="https://example.com" value={form.website} onChange={e => change('website', e.target.value)}/></label>
        <label>Reporting frequency<select value={form.reportingFrequency} onChange={e => change('reportingFrequency', e.target.value)}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annually">Annually</option></select></label>
        <label>Reporting currency<input maxLength="3" value={form.reportingCurrency} onChange={e => change('reportingCurrency', e.target.value.toUpperCase())}/></label>
        <label>Reporting year starts in<select value={form.reportingPeriodStartMonth} onChange={e => change('reportingPeriodStartMonth', e.target.value)}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2026, i, 1).toLocaleString('en', { month: 'long' })}</option>)}</select></label>
        <div className="settings-form-actions"><button type="button" className="secondary-btn" onClick={() => setForm(saved)}>Cancel</button><button className="primary-btn" disabled={busy}>{busy ? 'Saving…' : 'Save reporting settings'}</button></div>
      </form>
    </div>
    <div className="card settings-card"><div className="settings-section"><div className="settings-symbol"><CalendarDays size={18}/></div><div><h2>Reporting period</h2><p>Dates are grouped using this organization’s fiscal-year start month.</p></div></div><div className="settings-row"><span>Current frequency</span><strong>{form.reportingFrequency}</strong></div><div className="settings-row"><span>Financial year starts</span><strong>{new Date(2026, Number(form.reportingPeriodStartMonth) - 1, 1).toLocaleString('en', { month: 'long' })}</strong></div><div className="settings-row"><span>Currency</span><strong>{form.reportingCurrency}</strong></div></div>
  </div>;
}
