import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import User from '../models/User.js';
import Organization from '../models/Organization.js';
import TeamInvitation from '../models/TeamInvitation.js';
import { auth } from '../middleware/auth.js';
const r = Router();
const cookie = { httpOnly: true, sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 864e5 };
const tokenFor = (u) => jwt.sign({ sub: u._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
const safe = (u) => ({
  id: u._id, name: u.name, email: u.email, role: u.role === 'member' ? 'analyst' : u.role,
  profileImageUrl: u.profileImageUrl || '', preferences: u.preferences || {},
  organization: u.organization && u.organization._id ? {
    id: u.organization._id, name: u.organization.name,
    country: u.organization.country, reportingCurrency: u.organization.reportingCurrency
  } : null
});
r.post('/register', async (req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'Sign-up is temporarily unavailable because the database is disconnected. Check the API database connection, then retry.' });
  }
  let organization;
  try {
    const body = req.body || {};
    let { name, email, password, organizationName } = body;
    if (typeof name !== 'string' || !name.trim() || typeof organizationName !== 'string' || !organizationName.trim() ||
        typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Provide a name, organization, valid email, and password between 8 and 128 characters.' });
    }
    if (body.confirmPassword !== undefined && body.confirmPassword !== password) return res.status(400).json({ error: 'Passwords do not match.' });
    if (body.website && !/^https?:\/\//i.test(String(body.website))) return res.status(400).json({ error: 'Website must begin with http:// or https://.' });
    email = email.trim().toLowerCase();
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists.' });
    organization = await Organization.create({
      name: organizationName.trim(), industry: String(body.industry || '').trim(),
      organizationType: body.organizationType || 'other', officialEmail: String(body.officialEmail || email).trim().toLowerCase(),
      website: String(body.website || '').trim(), country: String(body.country || 'India').trim(),
      state: String(body.state || '').trim(), city: String(body.city || '').trim(),
      size: body.size || '', address: String(body.address || '').trim(),
      reportingPeriodStartMonth: body.reportingPeriodStartMonth ? Number(body.reportingPeriodStartMonth) : 4,
      reportingFrequency: body.reportingFrequency || 'annually'
    });
    const user = await User.create({ name: name.trim(), email, passwordHash: await bcrypt.hash(password, 12), organization: organization._id, role: 'admin' });
    user.organization = organization;
    res.cookie('ct_session', tokenFor(user), cookie).status(201).json({ user: safe(user) });
  } catch (e) {
    if (organization?._id) await Organization.deleteOne({ _id: organization._id }).catch(() => {});
    next(e);
  }
});
r.post('/login', async (req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'Sign-in is temporarily unavailable because the database is disconnected. Check the API database connection, then retry.' });
  }
  try {
    const body = req.body || {};
    const user = await User.findOne({ email: String(body.email || '').toLowerCase().trim() }).select('+passwordHash').populate('organization');
    if (!user || user.disabledAt || !await bcrypt.compare(String(body.password || ''), user.passwordHash)) return res.status(401).json({ error: 'Email or password is incorrect.' });
    user.lastLoginAt = new Date();
    await user.save();
    res.cookie('ct_session', tokenFor(user), cookie).json({ user: safe(user) });
  } catch (e) { next(e); }
});
r.get('/invitations/:token', async (req, res, next) => {
  try {
    if (!req.params.token || req.params.token.length > 200) return res.status(404).json({ error: 'Invalid invitation link.' });
    const hash = createHash('sha256').update(req.params.token).digest('hex');
    const invitation = await TeamInvitation.findOne({ tokenHash: hash }).select('+tokenHash').populate('organization', 'name');
    if (!invitation) return res.status(404).json({ error: 'Invalid invitation link. Ask your organization administrator for a new link.' });
    if (invitation.status === 'revoked') return res.status(410).json({ error: 'This invitation was revoked. Ask your organization administrator to send a new invitation.' });
    if (invitation.status === 'accepted') return res.status(410).json({ error: 'This invitation has already been accepted. Sign in to CarbonTrack.' });
    if (invitation.expiresAt <= new Date()) return res.status(410).json({ error: 'This invitation has expired. Ask your organization administrator to resend it.' });
    res.json({ email: invitation.email, name: invitation.name, role: invitation.role, department: invitation.department, organization: invitation.organization.name, expiresAt: invitation.expiresAt });
  } catch (e) { next(e); }
});
r.post('/invitations/:token/accept', async (req, res, next) => {
  try {
    const { name, password, confirmPassword } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return res.status(400).json({ error: 'Enter your name (up to 100 characters).' });
    if (typeof password !== 'string' || password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return res.status(400).json({ error: 'Use 8 to 128 characters with at least one letter and one number.' });
    if (typeof confirmPassword !== 'string' || confirmPassword !== password) return res.status(400).json({ error: 'Passwords do not match.' });
    const hash = createHash('sha256').update(req.params.token).digest('hex');
    const invitation = await TeamInvitation.findOne({ tokenHash: hash, status: 'pending', expiresAt: { $gt: new Date() } }).populate('organization');
    if (!invitation) return res.status(404).json({ error: 'This invitation is invalid, expired, revoked, or already accepted. Ask your organization administrator for help.' });
    if (await User.exists({ email: invitation.email })) return res.status(409).json({ error: 'An account with this email already exists. Sign in or contact your organization administrator to manage your access.' });
    const passwordHash = await bcrypt.hash(password, 12);
    let user;
    const claimed = await TeamInvitation.findOneAndUpdate(
      { _id: invitation._id, status: 'pending', expiresAt: { $gt: new Date() } },
      { $set: { status: 'accepted', acceptedAt: new Date(), name: name.trim() } },
      { returnDocument: 'after' }
    );
    if (!claimed) return res.status(409).json({ error: 'This invitation has already been used, revoked, or expired.' });
    try {
      user = await User.create({ name: name.trim(), email: invitation.email, passwordHash, organization: invitation.organization._id, role: invitation.role, department: invitation.department, lastLoginAt: new Date() });
    } catch (e) {
      await TeamInvitation.updateOne({ _id: invitation._id, status: 'accepted', acceptedAt: claimed.acceptedAt }, { $set: { status: 'pending', acceptedAt: null } }).catch(() => {});
      if (e.code === 11000) return res.status(409).json({ error: 'An account with this email already exists. Sign in or contact your organization administrator to manage your access.' });
      return next(e);
    }
    user.organization = invitation.organization;
    res.cookie('ct_session', tokenFor(user), cookie).status(201).json({ user: safe(user) });
  } catch (e) { next(e); }
});
r.get('/me', auth, (req, res) => res.json({ user: safe(req.user) }));
r.post('/logout', (req, res) => res.clearCookie('ct_session', { httpOnly: true, sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', secure: process.env.NODE_ENV === 'production' }).json({ ok: true }));
export default r;
