import { randomBytes, createHash } from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import TeamInvitation from '../models/TeamInvitation.js';
import AuditLog from '../models/AuditLog.js';
import { auth, requireRoles } from '../middleware/auth.js';
import { writeAudit } from '../utils/audit.js';

const r = Router();
r.use('/team', auth, requireRoles('admin'));
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const orgId = (req) => req.user.organization._id;
const publicInvitation = (invite) => ({
  id: invite._id, name: invite.name, email: invite.email, role: invite.role,
  department: invite.department, status: invite.status === 'pending' && invite.expiresAt <= new Date() ? 'expired' : invite.status, expiresAt: invite.expiresAt,
  createdAt: invite.createdAt, acceptedAt: invite.acceptedAt
});
const inviteUrl = (token) => {
  const configuredUrl = process.env.APP_URL || process.env.CLIENT_URL;
  if (!configuredUrl && process.env.NODE_ENV === 'production') throw new Error('APP_URL or CLIENT_URL must be configured in production.');
  const origin = (configuredUrl || 'http://localhost:5173').split(',')[0].trim().replace(/\/$/, '');
  return `${origin}/accept-invitation?token=${encodeURIComponent(token)}`;
};

r.get('/team/members', async (req, res, next) => {
  try {
    const members = await User.find({ organization: orgId(req) })
      .select('name email role department profileImageUrl createdAt lastLoginAt disabledAt')
      .sort({ createdAt: 1 }).lean();
    res.json(members.map((u) => ({ ...u, role: u.role === 'member' ? 'analyst' : u.role, status: u.disabledAt ? 'inactive' : 'active' })));
  } catch (e) { next(e); }
});

r.get('/team/invitations', async (req, res, next) => {
  try {
    const invitations = await TeamInvitation.find({ organization: orgId(req), status: { $in: ['pending', 'accepted'] } }).sort({ createdAt: -1 }).limit(100).lean();
    res.json(invitations.map(publicInvitation));
  } catch (e) { next(e); }
});

r.post('/team/invitations', async (req, res, next) => {
  try {
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const role = body.role || 'analyst';
    const department = String(body.department || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid work email address.' });
    if (name.length > 100 || department.length > 100) return res.status(400).json({ error: 'Name and department must be 100 characters or fewer.' });
    if (!['admin', 'manager', 'analyst', 'viewer'].includes(role)) return res.status(400).json({ error: 'Choose an organization role.' });
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists.' });
    await TeamInvitation.updateMany({ organization: orgId(req), email, status: 'pending' }, { $set: { status: 'revoked' } });
    const token = randomBytes(32).toString('base64url');
    const invitation = await TeamInvitation.create({ organization: orgId(req), invitedBy: req.user._id, name, email, role, department, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 7 * 864e5) });
    await writeAudit(req, { action: 'team-invitation-created', entity: 'team-invitation', entityId: invitation._id, metadata: { email, role, department } });
    res.status(201).json({ invitation: publicInvitation(invitation), inviteUrl: inviteUrl(token) });
  } catch (e) { next(e); }
});

r.post('/team/invitations/:id/resend', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid invitation ID.' });
    const token = randomBytes(32).toString('base64url');
    const invitation = await TeamInvitation.findOneAndUpdate(
      { _id: req.params.id, organization: orgId(req), status: 'pending' },
      { $set: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 7 * 864e5) } },
      { returnDocument: 'after', runValidators: true }
    );
    if (!invitation) return res.status(404).json({ error: 'Pending invitation not found.' });
    await writeAudit(req, { action: 'team-invitation-resent', entity: 'team-invitation', entityId: invitation._id, metadata: { email: invitation.email } });
    res.json({ invitation: publicInvitation(invitation), inviteUrl: inviteUrl(token) });
  } catch (e) { next(e); }
});

r.post('/team/invitations/:id/revoke', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid invitation ID.' });
    const invitation = await TeamInvitation.findOneAndUpdate(
      { _id: req.params.id, organization: orgId(req), status: 'pending' },
      { $set: { status: 'revoked' } },
      { returnDocument: 'after' }
    );
    if (!invitation) return res.status(404).json({ error: 'Pending invitation not found.' });
    await writeAudit(req, { action: 'team-invitation-revoked', entity: 'team-invitation', entityId: invitation._id, metadata: { email: invitation.email } });
    res.json(publicInvitation(invitation));
  } catch (e) { next(e); }
});

r.patch('/team/members/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid user ID.' });
    const body = req.body || {};
    const updates = {};
    if (body.role !== undefined) {
      if (!['admin', 'manager', 'analyst', 'viewer'].includes(body.role)) return res.status(400).json({ error: 'Choose admin, manager, analyst, or viewer.' });
      updates.role = body.role;
    }
    if (body.department !== undefined) {
      if (typeof body.department !== 'string' || body.department.trim().length > 100) return res.status(400).json({ error: 'Department must be 100 characters or fewer.' });
      updates.department = body.department.trim();
    }
    if (!Object.keys(updates).length) return res.status(400).json({ error: 'Choose a role or department to update.' });
    const member = await User.findOne({ _id: req.params.id, organization: orgId(req) });
    if (!member) return res.status(404).json({ error: 'User not found in this organization.' });
    if (String(member._id) === String(req.user._id) && updates.role && updates.role !== 'admin') return res.status(400).json({ error: 'You cannot remove your own administrator access.' });
    if (member.role === 'admin' && updates.role && updates.role !== 'admin' && await User.countDocuments({ organization: orgId(req), role: 'admin', disabledAt: null }) < 2) return res.status(400).json({ error: 'An organization must retain at least one active administrator.' });
    const previous = { role: member.role, department: member.department };
    Object.assign(member, updates);
    await member.save();
    await writeAudit(req, { action: 'team-member-updated', entity: 'user', entityId: member._id, metadata: { previous, updates } });
    res.json({ id: member._id, name: member.name, email: member.email, role: member.role, department: member.department, status: member.disabledAt ? 'inactive' : 'active' });
  } catch (e) { next(e); }
});

r.patch('/team/members/:id/status', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid user ID.' });
    const { active } = req.body || {};
    if (typeof active !== 'boolean') return res.status(400).json({ error: 'Active must be true or false.' });
    if (String(req.user._id) === req.params.id && !active) return res.status(400).json({ error: 'You cannot deactivate your own account.' });
    const member = await User.findOne({ _id: req.params.id, organization: orgId(req) });
    if (!member) return res.status(404).json({ error: 'User not found in this organization.' });
    if (!active && member.role === 'admin' && !member.disabledAt && await User.countDocuments({ organization: orgId(req), role: 'admin', disabledAt: null }) < 2) return res.status(400).json({ error: 'An organization must retain at least one active administrator.' });
    member.disabledAt = active ? null : new Date();
    await member.save();
    await writeAudit(req, { action: active ? 'team-member-activated' : 'team-member-deactivated', entity: 'user', entityId: member._id });
    res.json({ id: member._id, status: active ? 'active' : 'inactive', disabledAt: member.disabledAt });
  } catch (e) { next(e); }
});

r.get('/team/members/:id/activity', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid user ID.' });
    const member = await User.findOne({ _id: req.params.id, organization: orgId(req) }).select('name email');
    if (!member) return res.status(404).json({ error: 'User not found in this organization.' });
    const activity = await AuditLog.find({ organization: orgId(req), actor: member._id }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ member, activity });
  } catch (e) { next(e); }
});

export default r;
