import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from './api.js';

const fmt = (value) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 6 }).format(value ?? 0);

export default function CalculationBreakdown({ record, close }) {
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/emissions/${record._id}/calculation`).then(setDetails).catch((e) => setError(e.message)); }, [record._id]);
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}><div className="modal">
    <div className="modal-heading"><div><div className="eyebrow">AUDIT TRAIL</div><h2>Calculation details</h2></div><button className="icon-btn" onClick={close} aria-label="Close calculation details"><X /></button></div>
    {error && <div className="form-error" role="alert">{error}</div>}{!details && !error && <p>Loading calculation…</p>}
    {details && <div className="calculation-details">
      <div className="settings-row"><span>Activity category and scope</span><strong>{details.category} · {details.scope || 'Unclassified'}</strong></div>
      <div className="settings-row"><span>Entered activity</span><strong>{fmt(details.enteredActivity ?? details.activity)} {details.inputUnit || details.unit}</strong></div>
      {details.conversion && <div className="settings-row"><span>Unit conversion</span><strong>{fmt(details.conversion.multiplier)} {details.conversion.from} → {details.conversion.to}</strong></div>}
      <div className="settings-row"><span>Normalized activity</span><strong>{fmt(details.normalizedActivity ?? details.activity)} {details.unit}</strong></div>
      <div className="settings-row"><span>Emission factor</span><strong>{details.factor?.value ?? details.factor} {details.factor?.factorUnit || ''}</strong></div>
      <div className="settings-row"><span>Source and version</span><strong>{details.factor?.sourceOrganization || 'Legacy value'} · {details.factor?.sourceDocument || details.factorVersion || 'Not retained'} · {details.factor?.version || 'legacy'}</strong></div>
      {details.factor?.sourceUrl && <div className="settings-row"><span>Source URL</span><a href={details.factor.sourceUrl} target="_blank" rel="noreferrer">Open source</a></div>}
      <div className="settings-row"><span>Formula</span><strong>{details.formula || 'Historical prototype calculation'}</strong></div>
      {!!details.gases?.length && <><h3>Gas by gas calculation</h3>{details.gases.map((gas, index) => <div className="settings-row" key={`${gas.gas}-${index}`}><span>{gas.gas}: {fmt(gas.emissions)} {gas.unit} × GWP {gas.gwp} · {gas.gwpBasis}</span><strong>{fmt(gas.emissionsKgCO2e ?? gas.emissions * gas.gwp)} kg CO₂e</strong></div>)}</>}
      <div className="settings-row"><span>Final result</span><strong>{fmt(details.emissionsKgCO2e)} kg CO₂e · {fmt(details.emissionsKgCO2e / 1000)} t CO₂e</strong></div>
      <div className="settings-row"><span>Calculation timestamp</span><strong>{details.calculatedAt ? new Date(details.calculatedAt).toLocaleString() : 'Not recorded'}</strong></div>
      <div className="settings-row"><span>Activity data quality</span><strong>{details.activityVerificationStatus || details.verificationStatus || 'unverified'}</strong></div>
      <div className="settings-row"><span>Factor status</span><strong>{details.factorVerificationStatus || details.factor?.verificationStatus || 'legacy-unverified'}</strong></div>
      {details.note && <div className="notice">{details.note}</div>}
    </div>}
  </div></div>;
}
