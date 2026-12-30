import React, { useState } from 'react';
import { Check, Eye, EyeOff, Leaf } from 'lucide-react';
import './auth.css';

export default function AuthView({ mode, setMode, submit, error, setError }) {
  const [showPassword, setShowPassword] = useState(false);
  const register = mode === 'register';
  return <div className="auth-page"><div className="auth-glow"/><div className="auth-wrap">
    <div className="brand auth-brand"><div className="brand-mark"><Leaf size={19}/></div><span>carbon<span className="brand-light">track</span></span></div>
    <div className="auth-card"><div className="auth-icon"><Leaf size={22}/></div><div className="eyebrow">SUSTAINABILITY WORKSPACE</div>
      <h1>{register ? 'Create your workspace' : 'Welcome back'}</h1>
      <p>{register ? 'Set up your organization and first administrator account.' : 'Sign in to continue to your carbon overview.'}</p>
      {error && <div className="form-error">{error}<button onClick={() => setError('')}>×</button></div>}
      <form onSubmit={submit}>
        {register && <>
          <div className="registration-fields">
            <label>Organization name<input name="organizationName" required maxLength="120" placeholder="Acme, Inc."/></label>
            <label>Industry<input name="industry" maxLength="120" placeholder="Manufacturing"/></label>
            <label>Organization type<select name="organizationType" defaultValue="company"><option value="company">Company</option><option value="nonprofit">Nonprofit</option><option value="government">Government</option><option value="education">Education</option><option value="other">Other</option></select></label>
            <label>Organization size<select name="size" defaultValue=""><option value="">Select size</option>{['1-10','11-50','51-200','201-1000','1000+'].map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Country<input name="country" defaultValue="India" maxLength="80" required/></label>
            <label>State / region<input name="state" maxLength="100"/></label>
            <label>City<input name="city" maxLength="100"/></label>
            <label>Official email<input name="officialEmail" type="email" maxLength="254" placeholder="Optional if same as admin"/></label>
            <label>Website<input name="website" type="url" placeholder="https://example.com"/></label>
            <label>Reporting frequency<select name="reportingFrequency" defaultValue="annually"><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annually">Annually</option></select></label>
            <label>Reporting year starts<select name="reportingPeriodStartMonth" defaultValue="4">{Array.from({length:12},(_,i)=><option key={i} value={i+1}>{new Date(2026,i,1).toLocaleString('en',{month:'long'})}</option>)}</select></label>
          </div>
          <label>Address<input name="address" maxLength="300"/></label>
          <div className="registration-divider">FIRST ORGANIZATION ADMINISTRATOR</div>
          <label>Full name<input name="name" placeholder="Morgan Green" required maxLength="100" autoComplete="name"/></label>
        </>}
        <label>Work email<input name="email" type="email" placeholder="you@company.com" required autoComplete="email"/></label>
        <label>Password<span className="password-field"><input name="password" type={showPassword?'text':'password'} placeholder="At least 8 characters" minLength="8" maxLength="128" required autoComplete={register?'new-password':'current-password'}/><button type="button" className="password-toggle" onClick={()=>setShowPassword(!showPassword)} aria-label={showPassword?'Hide password':'Show password'}>{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></span></label>
        {register && <label>Confirm password<span className="password-field"><input name="confirmPassword" type={showPassword?'text':'password'} minLength="8" maxLength="128" required autoComplete="new-password"/><button type="button" className="password-toggle" onClick={()=>setShowPassword(!showPassword)} aria-label={showPassword?'Hide password':'Show password'}>{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></span></label>}
        <button className="primary-btn full-btn">{register?'Create workspace':'Sign in'}<span>→</span></button>
      </form>
      <div className="auth-switch">{register?'Already have an account?':'New to CarbonTrack?'}<button onClick={()=>{setError('');setMode(register?'login':'register')}}>{register?'Sign in':'Create workspace'}</button></div>
      <div className="auth-security"><span><Check size={13}/> Encrypted session</span><span><Check size={13}/> Organization isolated</span></div>
    </div>
    <div className="auth-legal">CARBONTRACK · RESPONSIBLE DATA, MEASURABLE PROGRESS</div>
  </div></div>;
}
