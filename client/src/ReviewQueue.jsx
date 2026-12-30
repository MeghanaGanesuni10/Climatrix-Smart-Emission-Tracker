import React, { useCallback, useEffect, useState } from 'react';
import { Check, CircleAlert, RefreshCw } from 'lucide-react';
import { api } from './api.js';
import './review.css';

const fmt = value => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value || 0);
export default function ReviewQueue({ user, ping }) {
  const [records, setRecords] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const refresh = useCallback(() => api('/emissions?status=submitted,needs-correction').then(setRecords).catch(e => setError(e.message)), []);
  useEffect(() => { refresh(); }, [refresh]);

  async function review(record, decision) {
    const comment = decision === 'approved' ? '' : window.prompt(decision === 'rejected' ? 'Reason for rejection:' : 'What needs correction?');
    if (decision !== 'approved' && !comment?.trim()) return;
    setBusy(record._id); setError('');
    try {
      await api(`/emissions/${record._id}/review`, { method: 'PATCH', body: JSON.stringify({ decision, comment }) });
      await refresh(); ping(decision === 'approved' ? 'Record approved' : decision === 'rejected' ? 'Record rejected' : 'Record returned for correction');
    } catch (e) { setError(e.message); }
    finally { setBusy(''); }
  }

  return <div className="review-page">
    {error && <div className="error-banner">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
    <div className="card review-intro"><div className="review-intro-icon"><CircleAlert size={18}/></div><div><h2>Independent review required</h2><p>Only approved records are included in official dashboard totals and report exports. Reviewers cannot approve their own submissions.</p></div><button className="secondary-btn" onClick={refresh}><RefreshCw size={14}/> Refresh</button></div>
    <div className="card recent-card review-card"><div className="card-heading"><div><h2>Submitted activity</h2><p>{records.length} record{records.length === 1 ? '' : 's'} waiting for review</p></div></div>
      {records.length ? <div className="table-scroll"><table className="review-table"><thead><tr><th>ACTIVITY</th><th>DEPARTMENT</th><th>DATE</th><th>ACTIVITY DATA</th><th>ESTIMATE</th><th>STATUS</th><th>REVIEW</th></tr></thead><tbody>{records.map(record => {
        const own = String(record.createdBy) === String(user.id);
        return <tr key={record._id}><td><div className="team-person"><strong>{record.description || record.subtype}</strong><small>{record.category} · {record.scope || 'Unclassified'}</small></div>{record.reviewComments && <small className="review-comment">{record.reviewComments}</small>}</td><td>{record.department || '—'}</td><td>{new Date(record.date).toLocaleDateString()}</td><td>{fmt(record.consumption)} {record.inputUnit || record.unit}</td><td>{fmt(record.emissions)} kg CO₂e</td><td><span className={`team-status ${record.status === 'needs-correction' ? 'pending' : ''}`}>{record.status}</span></td><td><div className="review-actions"><button className="primary-btn" disabled={own || busy === record._id} title={own ? 'A different reviewer must approve this record' : ''} onClick={() => review(record, 'approved')}><Check size={13}/> Approve</button><button className="secondary-btn" disabled={own || busy === record._id} onClick={() => review(record, 'needs-correction')}>Return</button><button className="subtle-btn" disabled={own || busy === record._id} onClick={() => review(record, 'rejected')}>Reject</button></div>{own && <small className="review-own-note">Submitter cannot review</small>}</td></tr>;
      })}</tbody></table></div> : <div className="empty-small">No records are waiting for review.</div>}
    </div>
  </div>;
}
