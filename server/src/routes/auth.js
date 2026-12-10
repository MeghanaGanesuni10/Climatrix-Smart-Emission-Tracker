import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Organization from '../models/Organization.js';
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
    email = email.trim().toLowerCase();
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists.' });
    organization = await Organization.create({ name: organizationName.trim() });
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
    res.cookie('ct_session', tokenFor(user), cookie).json({ user: safe(user) });
  } catch (e) { next(e); }
});
r.get('/me', auth, (req, res) => res.json({ user: safe(req.user) }));
r.post('/logout', (req, res) => res.clearCookie('ct_session', { httpOnly: true, sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', secure: process.env.NODE_ENV === 'production' }).json({ ok: true }));
export default r;
