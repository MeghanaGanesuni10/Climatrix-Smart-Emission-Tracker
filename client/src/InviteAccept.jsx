import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Leaf } from 'lucide-react';
import { api } from './api.js';

const date = value => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function InviteAccept({ submit, error, setError }) {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token') || params.get('invite') || '';
  const [invitation, setInvitation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  useEffect(() => {
    let active = true;
    if (!token) { setError('Invalid invitation link. The invitation token is missing.'); setLoading(false); return () => { active = false; }; }
    api(`/auth/invitations/${encodeURIComponent(token)}`)
      .then(result => { if (active) setInvitation(result); })
      .catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, setError]);

  return <div className="auth-page invitation-page"><div className="auth-wrap invitation-wrap">
    <div className="brand auth-brand"><div className="brand-mark"><Leaf size={19}/></div><span>carbon<span className="brand-light">track</span></span></div>
    <div className="auth-card invitation-card">
      <div className="auth-icon"><Leaf size={22}/></div><div className="eyebrow">TEAM INVITATION</div>
      <h1>Welcome to CarbonTrack</h1>
      <p>{loading ? 'Checking your invitation…' : invitation ? `You’ve been invited to join ${invitation.organization}.` : 'We could not validate this invitation.'}</p>
      {invitation && <div className="invitation-details">
        <div><span>Organization</span><strong>{invitation.organization}</strong></div>
        <div><span>Invited email</span><strong>{invitation.email}</strong></div>
        <div><span>Assigned role</span><strong>{invitation.role}</strong></div>
        <div><span>Department</span><strong>{invitation.department || 'Not specified'}</strong></div>
        <div className="invitation-expiry"><span>Invitation expires</span><strong>{date(invitation.expiresAt)}</strong></div>
      </div>}
      {error && <div className="form-error" role="alert">{error}<button type="button" onClick={() => setError('')}>×</button></div>}
      {invitation && <form onSubmit={submit}>
        <label>Full name<input name="name" defaultValue={invitation.name || ''} maxLength="100" required autoComplete="name"/></label>
        <label>Work email<input name="email" type="email" value={invitation.email} readOnly aria-readonly="true" autoComplete="email"/></label>
        <label>Create password<span className="password-field"><input name="password" type={showPassword ? 'text' : 'password'} minLength="8" maxLength="128" required autoComplete="new-password"/><button className="password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span><small className="invitation-help">Use 8 to 128 characters, including at least one letter and one number.</small></label>
        <label>Confirm password<span className="password-field"><input name="confirmPassword" type={showConfirm ? 'text' : 'password'} minLength="8" maxLength="128" required autoComplete="new-password"/><button className="password-toggle" type="button" aria-label={showConfirm ? 'Hide password' : 'Show password'} onClick={() => setShowConfirm(!showConfirm)}>{showConfirm ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span></label>
        <button className="primary-btn full-btn">Accept Invitation<span>→</span></button>
      </form>}
      <div className="auth-switch"><a href="/">Cancel and return to login</a></div>
      <div className="auth-security"><span><Check size={13}/> Organization-scoped access</span><span><Check size={13}/> Secure session</span></div>
    </div><div className="auth-legal">CARBONTRACK · RESPONSIBLE DATA, MEASURABLE PROGRESS</div>
  </div></div>;
}
