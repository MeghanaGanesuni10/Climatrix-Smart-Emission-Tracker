import React, { useEffect, useState } from 'react';
import { Check, Download, FileText, Globe2 } from 'lucide-react';
import { api, downloadReport } from './api.js';

const fmt = (value) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(value || 0);

export default function FunctionalReports({ ping, year, canEdit }) {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [imports, setImports] = useState([]);
  const load = () => Promise.all([
    api(`/reports/summary?year=${year}`).then(setSummary),
    api('/imports').then(setImports)
  ]).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [year]);

  async function upload(event) {
    event.preventDefault();
    if (!file) return;
    setBusy(true); setError('');
    try {
      let result;
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Could not read selected file.'));
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(file);
        });
        result = await api('/imports/xlsx', { method: 'POST', body: JSON.stringify({ fileName: file.name, fileBase64: String(dataUrl).split(',')[1] }) });
      } else {
        result = await api('/imports/csv', { method: 'POST', body: JSON.stringify({ fileName: file.name, csv: await file.text() }) });
      }
      ping(`Imported ${result.imported}; ${result.duplicates} duplicates; ${result.rejected} rejected`);
      if (result.errors?.length) setError(result.errors.slice(0, 8).map((x) => `Row ${x.row}: ${x.message}`).join(' · '));
      setFile(null); event.target.reset(); await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  function exportFile(format) {
    downloadReport(format, year).then(() => ping(`${format.toUpperCase()} report downloaded`)).catch((e) => setError(e.message));
  }

  return <div className="report-layout">
    <div className="card report-card">
      <div className="report-icon"><FileText /></div><div className="eyebrow">SOURCE-TRACED DATA EXPORT</div>
      <h2>Emissions activity report</h2><p>Export activity with its scope, factor source, version, calculation method, and data quality status.</p>
      <div className="report-stats"><div><strong>{summary?.records ?? 0}</strong><span>Sourced records</span></div><div><strong>{fmt(summary?.totalKgCO2e)}</strong><span>kg CO₂e in {summary?.reportingPeriod || year}</span></div><div><strong>{summary?.excludedLegacyRecords ?? 0}</strong><span>Legacy records excluded</span></div></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="report-actions">{['csv', 'excel', 'pdf'].map((format) => <button key={format} className="primary-btn" onClick={() => exportFile(format)}><Download size={16} /> Download {format === 'excel' ? 'Excel' : format.toUpperCase()}</button>)}</div>
    </div>
    <div className="card report-side"><h3>Report quality</h3><p>Summary totals use the same source-snapshotted records as supported dashboard totals.</p>
      {['Organization: ' + (summary?.organization || 'Loading'), 'Reporting period: ' + (summary?.reportingPeriod || year), 'Scope 1: ' + fmt(summary?.scopes?.['Scope 1']) + ' kg CO₂e', 'Scope 2: ' + fmt(summary?.scopes?.['Scope 2']) + ' kg CO₂e', 'Scope 3: ' + fmt(summary?.scopes?.['Scope 3']) + ' kg CO₂e', 'Activity data unverified: ' + (summary?.dataQuality?.unverified ?? 0)].map((text) => <div className="included" key={text}><Check size={15} />{text}</div>)}
      <div className="notice"><Globe2 size={16} /><span>Records without a source snapshot are excluded from totals and exports.</span></div>
    </div>
    {canEdit && <div className="card report-side"><h3>Import activity data</h3><p>Choose a CSV or Excel workbook with columns date, category, subtype, and consumption. Unit, country, region, and description are optional. Rows without a documented applicable factor are rejected.</p>
      <form onSubmit={upload}><input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => setFile(event.target.files?.[0] || null)} required /><button className="secondary-btn" disabled={busy}>{busy ? 'Importing…' : 'Import file'}</button></form>
      <h3>Recent imports</h3>{imports.length ? imports.slice(0, 5).map((item) => <div className="settings-row" key={item._id}><span>{item.fileName} · {item.importedRows}/{item.totalRows} rows</span><small>{item.status}</small></div>) : <p>No imports recorded.</p>}
    </div>}
  </div>;
}
