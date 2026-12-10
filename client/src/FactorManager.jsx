import React, { useEffect, useMemo, useState } from 'react';
import { Archive, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from './api.js';
import { factorFromGasComponents } from './gasFactorMath.js';

const blank = { category: 'Fuel', subtype: '', label: '', country: 'India', region: '', value: '', unit: '', factorUnit: '', scope: 'Scope 1', method: 'direct-combustion', sourceOrganization: '', sourceDocument: '', sourceUrl: '', publicationVersion: '', reportingYear: '', applicableFrom: '', applicableTo: '', gases: [] };
const fmt = (value) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 5 }).format(value);

export default function FactorManager({ role, ping }) {
  const [result, setResult] = useState({ factorRecords: [], pending: [] });
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [gasRows, setGasRows] = useState([]);
  const reload = () => api('/factors').then(setResult).catch((e) => setError(e.message));
  useEffect(() => { reload(); }, []);
  const factorGroups = useMemo(() => (result.factorHistory || result.factorRecords || []).reduce((groups, factor) => ((groups[`${factor.category} · ${factor.subtype}`] ||= []).push(factor), groups), {}), [result]);

  async function submit(event) {
    event.preventDefault(); setError('');
    try {
      const gases = gasRows.map(({ gas, value, massUnit, gwp, gwpBasis }) => ({ gas, value: Number(value), unit: `${massUnit}/${form.unit}`, gwp: Number(gwp), gwpBasis }));
      const payload = { ...form, value: gasRows.length ? factorValue : Number(form.value), gases };
      await api('/factors', { method: 'POST', body: JSON.stringify(payload) });
      setForm(blank); setGasRows([]); setOpen(false); ping('Custom factor submitted for separate administrator review'); await reload();
    } catch (e) { setError(e.message); }
  }

  async function archive(id) {
    if (!window.confirm('Archive this custom factor? Existing activity records retain their stored factor snapshot.')) return;
    try { await api(`/factors/${id}/archive`, { method: 'PATCH' }); ping('Factor archived'); await reload(); }
    catch (e) { setError(e.message); }
  }

  function revise(factor) {
    const date = (value) => new Date(value).toISOString().slice(0, 10);
    setForm({
      category: factor.category, subtype: factor.subtype, label: factor.label,
      country: factor.country, region: factor.region, value: String(factor.value),
      unit: factor.unit, factorUnit: factor.factorUnit, scope: factor.scope,
      method: factor.method, sourceOrganization: factor.sourceOrganization,
      sourceDocument: factor.sourceDocument, sourceUrl: factor.sourceUrl,
      publicationVersion: '', reportingYear: factor.reportingYear,
      applicableFrom: date(factor.applicableFrom), applicableTo: date(factor.applicableTo)
    });
    setGasRows((factor.gases || []).map((gas) => ({
      gas: gas.gas, value: String(gas.value), massUnit: String(gas.unit).split('/')[0],
      gwp: gas.gwp, gwpBasis: gas.gwpBasis
    })));
    setOpen(true);
  }

  const factorValue = factorFromGasComponents(gasRows.map(({ value, massUnit, gwp }) => ({ value: value || 0, massUnit, gwp })));

  return <div className="card settings-card">
    <div className="settings-section"><div className="settings-symbol"><RefreshCw /></div><div><h2>Factor versions and custom factors</h2><p>Factors are immutable versions. To update a factor, submit a new version with its source; old calculations keep their saved snapshot.</p></div></div>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="settings-row"><span>IPCC GWP basis for component factors</span><strong>AR6, 100-year; CO₂ 1 · CH₄ 27 / 29.8 by source · N₂O 273</strong></div>
    {Object.entries(factorGroups).map(([name, versions]) => <details className="factor-history" key={name}><summary>{name} · {versions.length} retained version{versions.length === 1 ? '' : 's'}</summary>{versions.map((factor, index) => <div className="settings-row" key={factor._id}><span>{factor.label} · {factor.reportingYear} · {factor.value} {factor.factorUnit}<small>Version {factor.publicationVersion} · {factor.status} · {factor.verificationStatus}{versions[index + 1] ? ` · ${fmt(factor.value - versions[index + 1].value)} change vs older version (${fmt((factor.value - versions[index + 1].value) / versions[index + 1].value * 100)}%)` : ''}</small></span><span><a href={factor.sourceUrl} target="_blank" rel="noreferrer">{factor.sourceDocument} <ExternalLink size={13}/></a>{role === 'admin' && !factor.isOfficial && factor.status === 'approved' && <><button className="subtle-btn" onClick={() => revise(factor)}>New version</button><button className="subtle-btn" onClick={() => archive(factor._id)}><Archive size={14}/> Archive</button></>}</span></div>)}</details>)}
    {role === 'admin' && <><button className="secondary-btn" onClick={() => setOpen(!open)}><Plus size={15}/> Propose custom factor</button>{open && <form className="settings-form factor-proposal" onSubmit={submit}>
      <label>Category<input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required/></label><label>Activity type<input value={form.subtype} onChange={(e) => setForm({ ...form, subtype: e.target.value })} required/></label><label>Factor label<input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required/></label>
      <label>Country<input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} required/></label><label>Region<input value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} required/></label><label>Factor value<input type="number" min="0.0000001" step="any" value={gasRows.length ? factorValue : form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} disabled={gasRows.length > 0} required/></label>
      <label>Activity denominator unit<input placeholder="L, kWh, km" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} required/></label><label>Factor unit<input placeholder="kg CO2e/L" value={form.factorUnit} onChange={(e) => setForm({ ...form, factorUnit: e.target.value })} required/></label><label>Scope<select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })}>{['Scope 1','Scope 2','Scope 3'].map((scope) => <option key={scope}>{scope}</option>)}</select></label>
      <label>Calculation method<select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{['direct-combustion','location-based','distance-based','other'].map((method) => <option key={method}>{method}</option>)}</select></label><label>Source organization<input value={form.sourceOrganization} onChange={(e) => setForm({ ...form, sourceOrganization: e.target.value })} required/></label><label>Source document<input value={form.sourceDocument} onChange={(e) => setForm({ ...form, sourceDocument: e.target.value })} required/></label>
      <label>HTTPS source URL<input type="url" value={form.sourceUrl} onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} required/></label><label>Publication/version<input value={form.publicationVersion} onChange={(e) => setForm({ ...form, publicationVersion: e.target.value })} required/></label><label>Applicable reporting year<input value={form.reportingYear} onChange={(e) => setForm({ ...form, reportingYear: e.target.value })} required/></label>
      <label>Applicable from<input type="date" value={form.applicableFrom} onChange={(e) => setForm({ ...form, applicableFrom: e.target.value })} required/></label><label>Applicable to<input type="date" value={form.applicableTo} onChange={(e) => setForm({ ...form, applicableTo: e.target.value })} required/></label>
      <div className="factor-gases"><div className="settings-row"><strong>Optional gas components</strong><button type="button" className="subtle-btn" onClick={() => setGasRows([...gasRows, { gas: 'CO2', value: '', massUnit: 'kg', gwp: 1, gwpBasis: 'IPCC AR6 100-year; CO2' }])}><Plus size={14}/> Add gas</button></div>{gasRows.map((row, index) => <div className="factor-gas-row" key={index}><label>Gas and GWP<select value={`${row.gas}|${row.gwp}|${row.gwpBasis}`} onChange={(e) => { const [gas, gwp, ...basis] = e.target.value.split('|'); setGasRows(gasRows.map((item, i) => i === index ? { ...item, gas, gwp: Number(gwp), gwpBasis: basis.join('|') } : item)); }}><option value="CO2|1|IPCC AR6 100-year; CO2">CO2 · 1</option><option value="CH4|27|IPCC AR6 100-year; non-fossil methane or fossil combustion">CH4 · 27 · non-fossil/combustion</option><option value="CH4|29.8|IPCC AR6 100-year; fossil fugitive/process methane">CH4 · 29.8 · fossil fugitive/process</option><option value="N2O|273|IPCC AR6 100-year">N2O · 273</option></select></label><label>Gas mass<input type="number" min="0" step="any" value={row.value} onChange={(e) => setGasRows(gasRows.map((item, i) => i === index ? { ...item, value: e.target.value } : item))} required/></label><label>Mass unit<select value={row.massUnit} onChange={(e) => setGasRows(gasRows.map((item, i) => i === index ? { ...item, massUnit: e.target.value } : item))}><option value="kg">kg</option><option value="g">g</option><option value="t">tonnes</option></select></label><button type="button" className="delete-btn" aria-label="Remove gas component" onClick={() => setGasRows(gasRows.filter((_, i) => i !== index))}><Trash2 size={15}/></button></div>)}{gasRows.length > 0 && <p className="notice">Factor total: {fmt(factorValue)} kg CO2e/{form.unit || 'activity unit'}. Each gas amount is multiplied by its listed IPCC AR6 GWP.</p>}</div>
      <div className="modal-actions"><button type="button" className="secondary-btn" onClick={() => setOpen(false)}>Cancel</button><button className="primary-btn">Submit for review</button></div>
    </form>}</>}
  </div>;
}
