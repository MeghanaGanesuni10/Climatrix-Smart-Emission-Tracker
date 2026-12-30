import { Router } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import Organization from '../models/Organization.js';
import User from '../models/User.js';
import EmissionFactor from '../models/EmissionFactor.js';
import { auth, requireRoles } from '../middleware/auth.js';
import { listEmissionFactors } from '../utils/factors.js';
import AuditLog from '../models/AuditLog.js';
import { writeAudit } from '../utils/audit.js';

const r = Router();
r.use(auth);

r.get('/profile', (req, res) => res.json({
  id: req.user._id, name: req.user.name, email: req.user.email, role: req.user.role === 'member' ? 'analyst' : req.user.role,
  profileImageUrl: req.user.profileImageUrl || '', preferences: req.user.preferences || {}
}));

r.patch('/profile', async (req, res, next) => {
  try {
    const body = req.body || {}, updates = {};
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100) return res.status(400).json({ error: 'Name must be between 1 and 100 characters.' });
      updates.name = body.name.trim();
    }
    if (body.email !== undefined) {
      if (typeof body.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) return res.status(400).json({ error: 'Enter a valid email address.' });
      updates.email = body.email.trim().toLowerCase();
    }
    if (body.profileImageUrl !== undefined) {
      if (typeof body.profileImageUrl !== 'string' || body.profileImageUrl.length > 1000 || body.profileImageUrl && !/^https:\/\//i.test(body.profileImageUrl)) return res.status(400).json({ error: 'Profile image must be an HTTPS URL.' });
      updates.profileImageUrl = body.profileImageUrl;
    }
    if (body.preferences !== undefined) {
      if (!body.preferences || typeof body.preferences !== 'object' || Array.isArray(body.preferences)) return res.status(400).json({ error: 'Preferences must be an object.' });
      updates.preferences = body.preferences;
    }
    const user = body.newPassword !== undefined ? await User.findById(req.user._id).select('+passwordHash') : await User.findById(req.user._id);
    if (body.newPassword !== undefined) {
      if (typeof body.currentPassword !== 'string' || !await bcrypt.compare(body.currentPassword, user.passwordHash)) return res.status(401).json({ error: 'Current password is incorrect.' });
      if (typeof body.newPassword !== 'string' || body.newPassword.length < 8 || body.newPassword.length > 128) return res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      user.passwordHash = await bcrypt.hash(body.newPassword, 12);
    }
    Object.assign(user, updates);
    await user.save();
    await writeAudit(req, { action: 'profile-update', entity: 'user', entityId: user._id, metadata: { fields: Object.keys(updates) } });
    res.json({ user: { id: user._id, name: user.name, email: user.email, role: user.role === 'member' ? 'analyst' : user.role, profileImageUrl: user.profileImageUrl || '', preferences: user.preferences || {} } });
  } catch (e) { next(e); }
});

r.get('/organization', (req, res) => res.json(req.user.organization));

r.patch('/organization', requireRoles('admin'), async (req, res, next) => {
  try {
    const body = req.body || {}, allowed = ['name', 'industry', 'organizationType', 'officialEmail', 'website', 'size', 'country', 'state', 'city', 'address', 'reportingCurrency', 'reportingPeriodStartMonth', 'reportingFrequency', 'logoUrl'];
    const updates = {};
    for (const key of allowed) if (body[key] !== undefined) updates[key] = body[key];
    if (updates.name !== undefined && (typeof updates.name !== 'string' || !updates.name.trim() || updates.name.trim().length > 120)) return res.status(400).json({ error: 'Organization name must be between 1 and 120 characters.' });
    if (updates.reportingCurrency !== undefined && !/^[A-Za-z]{3}$/.test(String(updates.reportingCurrency))) return res.status(400).json({ error: 'Reporting currency must be a 3-letter code.' });
    if (updates.reportingPeriodStartMonth !== undefined && (!Number.isInteger(Number(updates.reportingPeriodStartMonth)) || Number(updates.reportingPeriodStartMonth) < 1 || Number(updates.reportingPeriodStartMonth) > 12)) return res.status(400).json({ error: 'Reporting period start month must be 1-12.' });
    if (updates.logoUrl !== undefined && updates.logoUrl && !/^https:\/\//i.test(updates.logoUrl)) return res.status(400).json({ error: 'Logo URL must be HTTPS.' });
    if (updates.website !== undefined && updates.website && !/^https?:\/\//i.test(updates.website)) return res.status(400).json({ error: 'Website must begin with http:// or https://.' });
    if (updates.officialEmail !== undefined && updates.officialEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(updates.officialEmail))) return res.status(400).json({ error: 'Enter a valid official email address.' });
    if (updates.organizationType !== undefined && !['company', 'nonprofit', 'government', 'education', 'other'].includes(updates.organizationType)) return res.status(400).json({ error: 'Choose a valid organization type.' });
    if (updates.reportingFrequency !== undefined && !['monthly', 'quarterly', 'annually'].includes(updates.reportingFrequency)) return res.status(400).json({ error: 'Choose monthly, quarterly, or annual reporting.' });
    if (updates.name) updates.name = updates.name.trim();
    const updated = await Organization.findByIdAndUpdate(req.user.organization._id, updates, { returnDocument: 'after', runValidators: true });
    await writeAudit(req, { action: 'organization-update', entity: 'organization', entityId: updated._id, metadata: { fields: Object.keys(updates) } });
    res.json(updated);
  } catch (e) { next(e); }
});

r.get('/organization/users', requireRoles('admin'), async (req, res, next) => {
  try {
    res.json(await User.find({ organization: req.user.organization._id }).select('name email role department profileImageUrl createdAt lastLoginAt disabledAt').sort({ createdAt: 1 }).lean());
  } catch (e) { next(e); }
});

r.patch('/organization/users/:id/role', requireRoles('admin'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid user ID.' });
    const role = req.body?.role;
    if (!['admin', 'manager', 'analyst', 'viewer'].includes(role)) return res.status(400).json({ error: 'Choose admin, manager, analyst, or viewer.' });
    if (String(req.user._id) === req.params.id && role !== 'admin') return res.status(400).json({ error: 'You cannot remove your own administrator access.' });
    const user = await User.findOne({ _id: req.params.id, organization: req.user.organization._id });
    if (!user) return res.status(404).json({ error: 'User not found in this organization.' });
    if (user.role === 'admin' && role !== 'admin' && await User.countDocuments({ organization: req.user.organization._id, role: 'admin', disabledAt: null }) < 2) return res.status(400).json({ error: 'An organization must retain at least one active administrator.' });
    const previousRole = user.role;
    user.role = role;
    await user.save();
    await writeAudit(req, { action: 'role-change', entity: 'user', entityId: user._id, metadata: { previousRole, role } });
    res.json({ id: user._id, name: user.name, email: user.email, role: user.role });
  } catch (e) { next(e); }
});

r.get('/factors', async (req, res, next) => {
  try {
    const filters = await listEmissionFactors(req.user.organization._id);
    const factorHistory = await EmissionFactor.find({ $or: [{ organization: null, isOfficial: true }, { organization: req.user.organization._id, isOfficial: false }], status: { $in: ['approved', 'archived'] } }).sort({ category: 1, subtype: 1, applicableFrom: -1 }).lean();
    const grouped = {};
    for (const factor of filters) {
      grouped[factor.category] ||= {};
      if (!grouped[factor.category][factor.subtype]) grouped[factor.category][factor.subtype] = { factor: factor.value, unit: factor.unit, label: factor.label, available: true, version: factor.publicationVersion, scope: factor.scope, country: factor.country, region: factor.region, source: factor.sourceDocument, sourceUrl: factor.sourceUrl, reportingYear: factor.reportingYear, method: factor.method, applicableFrom: new Date(factor.applicableFrom).toISOString().slice(0,10), applicableTo: new Date(factor.applicableTo).toISOString().slice(0,10) };
    }
    const pending = req.user.role === 'admin' ? await EmissionFactor.find({ organization: req.user.organization._id, isOfficial: false, status: 'pending' }).sort({ createdAt: -1 }).lean() : [];
    res.json({ version: filters[0]?.publicationVersion || 'No active factors', illustrative: false, factors: grouped, factorRecords: filters, factorHistory, pending, note: 'Factors only apply within their documented geography and period. Activity records are unverified until independently assured.' });
  } catch (e) { next(e); }
});

r.post('/factors', requireRoles('admin'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const required = ['category', 'subtype', 'label', 'country', 'region', 'unit', 'factorUnit', 'scope', 'method', 'sourceOrganization', 'sourceDocument', 'sourceUrl', 'publicationVersion', 'reportingYear', 'applicableFrom', 'applicableTo'];
    if (required.some((key) => typeof body[key] !== 'string' || !body[key].trim())) return res.status(400).json({ error: 'Complete all factor and source fields.' });
    if (!Number.isFinite(Number(body.value)) || Number(body.value) <= 0) return res.status(400).json({ error: 'Factor value must be a positive number.' });
    let source;
    try { source = new URL(body.sourceUrl); } catch { return res.status(400).json({ error: 'Source URL must be HTTPS.' }); }
    if (source.protocol !== 'https:') return res.status(400).json({ error: 'Source URL must be HTTPS.' });
    if (!['Scope 1', 'Scope 2', 'Scope 3'].includes(body.scope)) return res.status(400).json({ error: 'Choose a valid scope.' });
    if (body.method === 'market-based') return res.status(400).json({ error: 'Market-based calculations are unavailable until contractual instrument data and quality checks are implemented.' });
    if (body.gases !== undefined) {
      if (!Array.isArray(body.gases) || body.gases.length > 8) return res.status(400).json({ error: 'Gas components must be an array of at most 8 rows.' });
      if (body.gases.length) {
        const [factorMassUnit, factorDenominator] = String(body.factorUnit).split('/');
        if (!['kg CO2e', 'kg CO2'].includes(factorMassUnit) || factorDenominator !== body.unit) return res.status(400).json({ error: 'Gas component totals must be in kg CO2e per the selected activity unit.' });
        let total = 0;
        for (const gas of body.gases) {
          const name = String(gas?.gas || '').toUpperCase();
          const value = Number(gas?.value), gwp = Number(gas?.gwp);
          const [massUnit, denominator, extra] = String(gas?.unit || '').split('/');
          const massToKg = { kg: 1, g: 0.001, t: 1000, tonne: 1000 }[massUnit];
          if (!['CO2', 'CH4', 'N2O'].includes(name) || !Number.isFinite(value) || value < 0 || !Number.isFinite(gwp) || !gas?.gwpBasis || extra || denominator !== body.unit || massToKg === undefined) return res.status(400).json({ error: 'Each gas needs a supported gas name, mass per activity unit, GWP, and GWP basis.' });
          const basis = String(gas.gwpBasis).toLowerCase();
          const expected = name === 'CO2' ? 1 : name === 'N2O' ? 273
            : basis.includes('fossil fugitive') || basis.includes('fossil process') ? 29.8
              : basis.includes('non-fossil') || basis.includes('biogenic') || basis.includes('fossil combustion') ? 27 : NaN;
          if (!basis.includes('ipcc ar6') || !basis.includes('100-year') || !Number.isFinite(expected) || Math.abs(gwp - expected) > 1e-9) return res.status(400).json({ error: 'Use IPCC AR6 100-year GWP values: CO2 1, CH4 27 (non-fossil / combustion) or 29.8 (fossil fugitive/process), N2O 273.' });
          total += value * massToKg * gwp;
        }
        if (Math.abs(total - Number(body.value)) > Math.max(1e-9, Math.abs(total) * 1e-6)) return res.status(400).json({ error: 'Factor value must equal the sum of its gas factors converted to kg CO2e.' });
      }
    }
    const applicableFrom = new Date(body.applicableFrom), applicableTo = new Date(body.applicableTo);
    if (Number.isNaN(+applicableFrom) || Number.isNaN(+applicableTo) || applicableFrom >= applicableTo) return res.status(400).json({ error: 'Enter a valid factor applicability period.' });
    const factor = await EmissionFactor.create({
      ...body, organization: req.user.organization._id, createdBy: req.user._id, value: Number(body.value),
      version: body.publicationVersion.trim(), applicableFrom, applicableTo, lastUpdated: new Date(),
      verificationStatus: 'pending-review', status: 'pending', isOfficial: false
    });
    await writeAudit(req, { action: 'factor-proposed', entity: 'emission-factor', entityId: factor._id, metadata: { category: factor.category, subtype: factor.subtype, version: factor.version } });
    res.status(201).json({ factor, message: 'Factor submitted for approval by a different organization administrator.' });
  } catch (e) { next(e); }
});

r.patch('/factors/:id/review', requireRoles('admin'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid factor ID.' });
    const decision = req.body?.decision;
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Choose approved or rejected.' });
    const factor = await EmissionFactor.findOne({ _id: req.params.id, organization: req.user.organization._id, isOfficial: false, status: 'pending' });
    if (!factor) return res.status(404).json({ error: 'Pending factor not found.' });
    if (String(factor.createdBy) === String(req.user._id)) return res.status(403).json({ error: 'A different administrator must review this factor.' });
    factor.status = decision;
    factor.verificationStatus = decision === 'approved' ? 'verified' : 'rejected';
    factor.approvedBy = req.user._id;
    await factor.save();
    await writeAudit(req, { action: 'factor-review-' + decision, entity: 'emission-factor', entityId: factor._id, metadata: { version: factor.version } });
    res.json(factor);
  } catch (e) { next(e); }
});

r.patch('/factors/:id/archive', requireRoles('admin'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid factor ID.' });
    const factor = await EmissionFactor.findOneAndUpdate({ _id: req.params.id, organization: req.user.organization._id, isOfficial: false, status: 'approved' }, { status: 'archived' }, { returnDocument: 'after' });
    if (!factor) return res.status(404).json({ error: 'Approved custom factor not found.' });
    await writeAudit(req, { action: 'factor-archived', entity: 'emission-factor', entityId: factor._id, metadata: { version: factor.version } });
    res.json(factor);
  } catch (e) { next(e); }
});

r.get('/audit-logs', requireRoles('admin'), async (req, res, next) => {
  try {
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
    res.json(await AuditLog.find({ organization: req.user.organization._id }).populate('actor', 'name email').sort({ createdAt: -1 }).limit(limit).lean());
  } catch (e) { next(e); }
});

export default r;
