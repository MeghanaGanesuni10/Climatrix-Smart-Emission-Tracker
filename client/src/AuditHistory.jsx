import React, { useEffect, useState } from 'react';
import { ClipboardList, RefreshCw } from 'lucide-react';
import { api } from './api.js';
import './audit.css';

export default function AuditHistory() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() { setBusy(true); try { setItems(await api('/audit-logs?limit=200')); setError(''); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  useEffect(() => { load(); }, []);
  return <div className="card recent-card audit-card">{error && <div className="error-banner">{error}<button onClick={() => setError('')}>Dismiss</button></div>}<div className="card-heading"><div><h2>Organization audit history</h2><p>Recent account, factor, settings, record, and import events.</p></div><button className="secondary-btn" disabled={busy} onClick={load}><RefreshCw size={14}/> Refresh</button></div>{items.length ? <div className="audit-list">{items.map(item => <div className="audit-row" key={item._id}><div className="audit-icon"><ClipboardList size={15}/></div><div className="audit-copy"><strong>{item.action}</strong><span>{item.actor?.name || 'Former user'} · {item.entity}{item.entityId ? ` · ${item.entityId}` : ''}</span></div><time>{new Date(item.createdAt).toLocaleString()}</time></div>)}</div> : <div className="empty-small">No audit events have been recorded yet.</div>}</div>;
}
