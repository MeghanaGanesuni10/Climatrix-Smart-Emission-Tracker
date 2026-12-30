import React, { useCallback, useEffect, useState } from 'react';
import { Copy, RefreshCw, UserPlus, Users, X } from 'lucide-react';
import { api } from './api.js';
import './team.css';

const roles = ['admin', 'manager', 'analyst', 'viewer'];
const date = (value) => value ? new Date(value).toLocaleDateString() : 'Never';
const invitationLink = (value) => {
  const appUrl = import.meta.env.VITE_APP_URL;
  if (!appUrl || !value) return value;
  const parsed = new URL(value);
  return new URL(`${parsed.pathname}${parsed.search}`, appUrl.replace(/\/$/, '')).toString();
};

export default function TeamManagement({ ping }) {
  const [members, setMembers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', role: 'analyst', department: '' });
  const [inviteUrl, setInviteUrl] = useState('');
  const [inviteLinks, setInviteLinks] = useState({});
  const [activity, setActivity] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [nextMembers, nextInvitations] = await Promise.all([api('/team/members'), api('/team/invitations')]);
      setMembers(nextMembers); setInvitations(nextInvitations); setError('');
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  async function invite(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const result = await api('/team/invitations', { method: 'POST', body: JSON.stringify(form) });
      const link = invitationLink(result.inviteUrl); setInviteUrl(link); setInviteLinks(links => ({ ...links, [result.invitation.id]: link })); setForm({ name: '', email: '', role: 'analyst', department: '' });
      await refresh(); ping('Invitation created. Copy the link to share it.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function update(id, changes) {
    setSaving(id); setError('');
    try {
      await api(`/team/members/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
      await refresh(); ping('Team member updated');
    } catch (e) { setError(e.message); await refresh(); }
    finally { setSaving(''); }
  }

  async function setActive(member, active) {
    if (!active && !window.confirm(`Deactivate ${member.name}'s account?`)) return;
    setSaving(member._id); setError('');
    try {
      await api(`/team/members/${member._id}/status`, { method: 'PATCH', body: JSON.stringify({ active }) });
      await refresh(); ping(active ? 'Account activated' : 'Account deactivated');
    } catch (e) { setError(e.message); }
    finally { setSaving(''); }
  }

  async function resend(invitation) {
    setSaving(invitation.id); setError('');
    try {
      const result = await api(`/team/invitations/${invitation.id}/resend`, { method: 'POST' });
      const link = invitationLink(result.inviteUrl); setInviteUrl(link); setInviteLinks(links => ({ ...links, [invitation.id]: link })); ping('Invitation renewed. Copy the new link to share it.'); await refresh();
    } catch (e) { setError(e.message); }
    finally { setSaving(''); }
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(inviteUrl); ping('Invitation link copied'); }
    catch { setError('Could not copy the link. Select and copy it from the field.'); }
  }

  async function copyInvitation(invitation) {
    const link = inviteLinks[invitation.id] || '';
    if (!link) { setError('For security, this link is only available when the invitation is created or resent. Resend it to generate a new link.'); return; }
    try { await navigator.clipboard.writeText(link); ping('Invitation link copied'); }
    catch { setError('Could not copy the link. Create or resend the invitation to show its link.'); }
  }

  async function revoke(invitation) {
    if (!window.confirm(`Revoke the invitation for ${invitation.email}? The current link will stop working.`)) return;
    setSaving(invitation.id); setError('');
    try { await api(`/team/invitations/${invitation.id}/revoke`, { method: 'POST' }); await refresh(); ping('Invitation revoked'); }
    catch (e) { setError(e.message); }
    finally { setSaving(''); }
  }

  async function viewActivity(member) {
    setSaving(member._id); setError('');
    try { setActivity(await api(`/team/members/${member._id}/activity`)); }
    catch (e) { setError(e.message); }
    finally { setSaving(''); }
  }

  const pendingInvitations = invitations.filter(invite => invite.status !== 'accepted');
  const acceptedInvitations = invitations.filter(invite => invite.status === 'accepted');

  return <div className="team-page">
    {error && <div className="error-banner">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
    <div className="card team-invite-card">
      <div className="card-heading"><div><h2>Invite a teammate</h2><p>Each person gets an individual account with organization-scoped access.</p></div><div className="settings-symbol"><UserPlus size={18}/></div></div>
      <form className="team-invite-form" onSubmit={invite}>
        <label>Name<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} maxLength="100" placeholder="Optional"/></label>
        <label>Work email<input type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}/></label>
        <label>Role<select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>{roles.map(role => <option key={role} value={role}>{role === 'admin' ? 'Organization admin' : role === 'analyst' ? 'Data entry / analyst' : role === 'viewer' ? 'Viewer / auditor' : 'Manager'}</option>)}</select></label>
        <label>Department<input value={form.department} onChange={e => setForm({ ...form, department: e.target.value })} maxLength="100" placeholder="Optional"/></label>
        <button className="primary-btn" disabled={busy}><UserPlus size={15}/>{busy ? 'Creating…' : 'Create invitation'}</button>
      </form>
      <p className="team-invite-note">Email delivery is not configured. Copy the secure, expiring invitation link and share it with the teammate.</p>
      {inviteUrl && <div className="invite-link-row"><input readOnly aria-label="Invitation link" value={inviteUrl}/><button className="secondary-btn" onClick={copyLink}><Copy size={15}/> Copy link</button></div>}
    </div>
    <div className="card recent-card team-list-card"><div className="card-heading"><div><h2>Team members</h2><p>{members.length} individual account{members.length === 1 ? '' : 's'} in this workspace</p></div><div className="settings-symbol"><Users size={18}/></div></div>
      <div className="table-scroll"><table className="team-table"><thead><tr><th>MEMBER</th><th>ROLE</th><th>DEPARTMENT</th><th>STATUS</th><th>LAST LOGIN</th><th>DATE ADDED</th><th>ACCESS</th></tr></thead><tbody>{members.map(member => <tr key={member._id}>
        <td><div className="team-person"><strong>{member.name}</strong><small>{member.email}</small></div></td>
        <td><select aria-label={`Role for ${member.name}`} disabled={saving === member._id} value={member.role} onChange={e => update(member._id, { role: e.target.value })}>{roles.map(role => <option key={role}>{role}</option>)}</select></td>
        <td><input aria-label={`Department for ${member.name}`} disabled={saving === member._id} defaultValue={member.department || ''} onBlur={e => e.target.value !== (member.department || '') && update(member._id, { department: e.target.value })}/></td>
        <td><span className={`team-status ${member.status}`}>{member.status}</span></td><td>{date(member.lastLoginAt)}</td><td>{date(member.createdAt)}</td>
        <td><div className="team-actions"><button className="subtle-btn" disabled={saving === member._id} onClick={() => viewActivity(member)}>Activity</button><button className="subtle-btn" disabled={saving === member._id} onClick={() => setActive(member, member.status !== 'active')}>{member.status === 'active' ? 'Deactivate' : 'Activate'}</button></div></td>
      </tr>)}</tbody></table>{!members.length && <div className="empty-small">No team accounts found.</div>}</div>
    </div>
    {activity && <div className="card team-activity-card"><div className="card-heading"><div><h2>Activity · {activity.member.name}</h2><p>Recent audit events performed by this account.</p></div><button className="secondary-btn" onClick={() => setActivity(null)}>Close</button></div>{activity.activity.length ? <div className="team-activity-list">{activity.activity.map(item => <div className="settings-row" key={item._id}><span>{item.action} · {item.entity}</span><small>{new Date(item.createdAt).toLocaleString()}</small></div>)}</div> : <div className="empty-small">No audit events have been recorded for this account.</div>}</div>}
    <div className="card recent-card team-list-card"><div className="card-heading"><div><h2>Pending invitations</h2><p>Links expire after seven days and can be renewed here.</p></div><button className="secondary-btn" onClick={refresh}><RefreshCw size={14}/> Refresh</button></div>
      {pendingInvitations.length ? <div className="table-scroll"><table className="team-table"><thead><tr><th>INVITEE</th><th>ROLE</th><th>DEPARTMENT</th><th>STATUS</th><th>CREATED</th><th>EXPIRES</th><th>ACTIONS</th></tr></thead><tbody>{pendingInvitations.map(invite => <tr key={invite.id}><td><div className="team-person"><strong>{invite.name || 'Invited teammate'}</strong><small>{invite.email}</small></div></td><td>{invite.role}</td><td>{invite.department || '—'}</td><td><span className={`team-status ${invite.status}`}>{invite.status}</span></td><td>{date(invite.createdAt)}</td><td>{date(invite.expiresAt)}</td><td><div className="team-actions"><button className="subtle-btn" disabled={saving === invite.id} onClick={() => copyInvitation(invite)}><Copy size={14}/> Copy link</button><button className="subtle-btn" disabled={saving === invite.id} onClick={() => resend(invite)}><RefreshCw size={14}/> Resend</button><button className="subtle-btn" disabled={saving === invite.id} onClick={() => revoke(invite)}><X size={14}/> Revoke</button></div></td></tr>)}</tbody></table></div> : <div className="empty-small">No pending invitations.</div>}
    </div>
    {acceptedInvitations.length > 0 && <div className="card recent-card team-list-card"><div className="card-heading"><div><h2>Recently accepted invitations</h2><p>New accounts are listed above under Team Members.</p></div></div><div className="table-scroll"><table className="team-table"><thead><tr><th>INVITEE</th><th>ROLE</th><th>DEPARTMENT</th><th>STATUS</th><th>CREATED</th><th>EXPIRES</th><th>ACCEPTED</th></tr></thead><tbody>{acceptedInvitations.map(invite => <tr key={invite.id}><td><div className="team-person"><strong>{invite.name || 'Invited teammate'}</strong><small>{invite.email}</small></div></td><td>{invite.role}</td><td>{invite.department || '—'}</td><td><span className="team-status">accepted</span></td><td>{date(invite.createdAt)}</td><td>{date(invite.expiresAt)}</td><td>{date(invite.acceptedAt)}</td></tr>)}</tbody></table></div></div>}
  </div>;
}
