import { Router } from 'express';
import mongoose from 'mongoose';
import Emission from '../models/Emission.js';
import Target from '../models/Target.js';
import { auth, requireRoles } from '../middleware/auth.js';
import { findEmissionFactor } from '../utils/factors.js';
import { calculateEmission, parseReportingDate } from '../utils/emissionCalculator.js';
import { writeAudit } from '../utils/audit.js';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { reportingPeriod } from '../utils/reportingPeriod.js';
import { recordIdentity } from '../utils/recordIdentity.js';

const r = Router();
r.use(auth);
const org = (req) => req.user.organization._id;
const reportingRange = (req, year) => reportingPeriod(year, Number(req.user.organization.reportingPeriodStartMonth) || 4).filter;
const reportingPeriodLabel = (req, year) => reportingPeriod(year, Number(req.user.organization.reportingPeriodStartMonth) || 4).label;
const validRange = (query) => {
  const from = query.from ? parseReportingDate(query.from) : null;
  const to = query.to ? parseReportingDate(query.to) : null;
  if (from && to && from > to) throw Object.assign(new Error('Start date must be before end date.'), { status: 400 });
  return { ...(from ? { $gte: from } : {}), ...(to ? { $lte: new Date(to.getTime() + 86400000 - 1) } : {}) };
};
const factorFor = async (req, body) => {
  const date = parseReportingDate(body.date);
  return findEmissionFactor({
    category: body.category,
    subtype: body.subtype,
    date,
    country: body.country || req.user.organization.country || 'India',
      region: body.region || req.user.organization.state,
    organizationId: org(req)
  });
};
const uncalculatedDraft = (req, body) => {
  const category = String(body.category || '').trim();
  const subtype = String(body.subtype || '').trim();
  const consumption = Number(body.consumption);
  const unit = String(body.unit || '').trim();
  if (!category || !subtype) throw Object.assign(new Error('Choose an emission category and activity type.'), { status: 400 });
  if (!Number.isFinite(consumption) || consumption <= 0) throw Object.assign(new Error('Activity data must be a positive number.'), { status: 400 });
  if (!unit || unit.length > 40) throw Object.assign(new Error('Choose a valid activity unit.'), { status: 400 });
  return {
    category, subtype, consumption, inputUnit: unit, unit, date: parseReportingDate(body.date),
    country: body.country || req.user.organization.country || 'India',
    region: body.region || req.user.organization.state || '',
    description: String(body.description || '').trim().slice(0, 240),
    factor: 0, factorVersion: 'pending-factor', factorSnapshot: null, emissions: 0,
    normalizedActivity: null, conversion: null, calculation: null,
    recordSource: 'manual', verificationStatus: 'unverified'
  };
};
r.get('/emissions', async (req, res, next) => {
  try {
    const q = { organization: org(req) };
    if (req.query.category) q.category = req.query.category;
    if (req.query.scope) q.scope = req.query.scope;
    if (req.query.department) {
      if (String(req.query.department).trim().length > 100) return res.status(400).json({ error: 'Department filter is too long.' });
      q.department = String(req.query.department).trim();
    }
    if (req.query.status) {
      const statuses = String(req.query.status).split(',').map((x) => x.trim());
      if (statuses.some((x) => !['draft', 'submitted', 'approved', 'needs-correction', 'rejected'].includes(x))) return res.status(400).json({ error: 'Choose a valid review status.' });
      q.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
    }
    if (req.query.from || req.query.to) q.date = validRange(req.query);
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 500));
    const [items, total] = await Promise.all([
      Emission.find(q).sort({ date: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Emission.countDocuments(q)
    ]);
    if ('page' in req.query || 'limit' in req.query) return res.json({ items, total, page, pageSize: limit, pages: Math.ceil(total / limit) });
    res.json(items);
  } catch (e) { next(e); }
});

r.post('/emissions', requireRoles('admin', 'manager', 'analyst'), async (req, res, next) => {
  try {
    const optional = req.body || {};
    for (const [key, max] of [['department', 100], ['facility', 160], ['dataSource', 120], ['supportingDocumentUrl', 1000]]) {
      if (optional[key] !== undefined && (typeof optional[key] !== 'string' || optional[key].trim().length > max)) return res.status(400).json({ error: `${key} must be a text value of ${max} characters or fewer.` });
    }
    if (optional.supportingDocumentUrl && !/^https:\/\//i.test(optional.supportingDocumentUrl)) return res.status(400).json({ error: 'Supporting document URL must use HTTPS.' });
    const body = req.body || {};
    const factor = await factorFor(req, body);
    const calculated = factor ? calculateEmission(body, factor)
      : body.status === 'draft' ? uncalculatedDraft(req, body)
        : calculateEmission(body, factor);
    const identity = recordIdentity(org(req), calculated);
    if (await Emission.exists({ organization: org(req), sourceRecordHash: identity })) return res.status(409).json({ error: 'An identical activity record already exists for this organization and date.' });
    const status = factor && body.status !== 'draft' ? 'submitted' : 'draft';
    const saved = await Emission.create({
      ...calculated, organization: org(req), createdBy: req.user._id, sourceRecordHash: identity,
      department: String(req.body?.department || req.user.department || '').trim(),
      facility: String(req.body?.facility || '').trim(), dataSource: String(req.body?.dataSource || '').trim(),
      supportingDocumentUrl: String(req.body?.supportingDocumentUrl || '').trim(), status,
      submittedAt: status === 'submitted' ? new Date() : null
    });
    await writeAudit(req, { action: 'emission-create', entity: 'emission', entityId: saved._id, metadata: { category: saved.category, scope: saved.scope } });
    res.status(201).json(saved);
  } catch (e) { next(e); }
});

r.post('/demo-data', (req, res) => res.status(410).json({ error: 'Demonstration records are disabled. Add real activity records instead.' }));

r.put('/emissions/:id', requireRoles('admin', 'manager', 'analyst'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record ID.' });
    const existing = await Emission.findOne({ _id: req.params.id, organization: org(req) }).lean();
    if (!existing) return res.status(404).json({ error: 'Record not found.' });
    const body = req.body || {};
    const requestedCountry = body.country || req.user.organization.country || 'India';
    const requestedRegion = body.region || req.user.organization.state;
    const sameBasis = existing.factorSnapshot
      && new Date(existing.date).toISOString().slice(0, 10) === body.date
      && existing.category === body.category
      && existing.subtype === body.subtype
      && (existing.country || req.user.organization.country || 'India') === requestedCountry
      && (existing.factorSnapshot.region === `All ${requestedCountry}` || existing.factorSnapshot.region === requestedRegion);
    const factor = sameBasis
      ? { ...existing.factorSnapshot, _id: existing.factorSnapshot.factorId, publicationVersion: existing.factorSnapshot.version }
      : await factorFor(req, body);
    const calculated = factor ? calculateEmission(body, factor)
      : body.status === 'draft' ? uncalculatedDraft(req, body)
        : calculateEmission(body, factor);
    const identity = recordIdentity(org(req), calculated);
    if (await Emission.exists({ organization: org(req), sourceRecordHash: identity, _id: { $ne: req.params.id } })) return res.status(409).json({ error: 'An identical activity record already exists for this organization and date.' });
    const updated = await Emission.findOneAndUpdate({ _id: req.params.id, organization: org(req) }, {
      ...calculated, createdBy: req.user._id, sourceRecordHash: identity,
      department: String(body.department ?? existing.department ?? req.user.department ?? '').trim(),
      facility: String(body.facility ?? existing.facility ?? '').trim(),
      dataSource: String(body.dataSource ?? existing.dataSource ?? '').trim(),
      supportingDocumentUrl: String(body.supportingDocumentUrl ?? existing.supportingDocumentUrl ?? '').trim(),
      status: factor && body.status !== 'draft' ? 'submitted' : 'draft', reviewComments: '', reviewedBy: null, reviewedAt: null,
      submittedAt: factor && body.status !== 'draft' ? new Date() : null
    }, { returnDocument: 'after', runValidators: true });
    if (!updated) return res.status(404).json({ error: 'Record not found.' });
    await writeAudit(req, { action: 'emission-update', entity: 'emission', entityId: updated._id, metadata: { category: updated.category, scope: updated.scope } });
    res.json(updated);
  } catch (e) { next(e); }
});

r.patch('/emissions/:id/review', requireRoles('admin', 'manager'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record ID.' });
    const decision = req.body?.decision;
    const comment = String(req.body?.comment || '').trim();
    if (!['approved', 'needs-correction', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Choose approve, needs-correction, or reject.' });
    if (['needs-correction', 'rejected'].includes(decision) && (!comment || comment.length > 1000)) return res.status(400).json({ error: 'Add a correction or rejection comment (up to 1,000 characters).' });
    const record = await Emission.findOne({ _id: req.params.id, organization: org(req) });
    if (!record) return res.status(404).json({ error: 'Record not found.' });
    if (String(record.createdBy) === String(req.user._id)) return res.status(403).json({ error: 'A different organization reviewer must review this record.' });
    if (!['submitted', 'needs-correction'].includes(record.status)) return res.status(409).json({ error: 'Only submitted or returned records can be reviewed.' });
    record.status = decision;
    record.reviewComments = comment;
    record.reviewedBy = req.user._id;
    record.reviewedAt = new Date();
    await record.save();
    await writeAudit(req, { action: `emission-${decision}`, entity: 'emission', entityId: record._id, metadata: { comment } });
    res.json(record);
  } catch (e) { next(e); }
});

r.delete('/emissions/:id', requireRoles('admin', 'manager'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record ID.' });
    const out = await Emission.findOneAndDelete({ _id: req.params.id, organization: org(req) });
    if (!out) return res.status(404).json({ error: 'Record not found.' });
    await writeAudit(req, { action: 'emission-delete', entity: 'emission', entityId: out._id, metadata: { category: out.category, scope: out.scope } });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.get('/emissions/:id/calculation', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid record ID.' });
    const row = await Emission.findOne({ _id: req.params.id, organization: org(req) }).lean();
    if (!row) return res.status(404).json({ error: 'Record not found.' });
    if (!row.factorSnapshot) return res.status(200).json({
      recordId: row._id, category: row.category, activity: row.consumption, unit: row.unit,
      factor: row.factor, factorVersion: row.factorVersion, emissionsKgCO2e: row.emissions,
      verificationStatus: 'legacy-unverified', note: 'This historical record predates source snapshots. Its illustrative calculation cannot be independently reproduced.'
    });
    res.json({
      recordId: row._id,
      category: row.category,
      scope: row.scope,
      enteredActivity: row.consumption,
      inputUnit: row.inputUnit || row.unit,
      activity: row.normalizedActivity,
      normalizedActivity: row.normalizedActivity,
      unit: row.unit,
      factor: row.factorSnapshot,
      formula: row.calculation?.formula,
      conversion: row.calculation?.conversion,
      gases: row.calculation?.gasEmissions || [],
      emissionsKgCO2e: row.emissions,
      calculatedAt: row.calculation?.calculatedAt,
      activityVerificationStatus: row.verificationStatus,
      factorVerificationStatus: row.factorSnapshot.verificationStatus
    });
  } catch (e) { next(e); }
});

r.get('/dashboard', async (req, res, next) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ error: 'Choose a valid reporting year.' });
    const period = reportingRange(req, year);
    const department = String(req.query.department || '').trim();
    if (department.length > 100) return res.status(400).json({ error: 'Department filter is too long.' });
    const q = { organization: org(req), date: period, ...(department ? { department } : {}) };
    const [yearRows, recent, previousRows] = await Promise.all([
      Emission.find(q).lean(),
      Emission.find({ organization: org(req), ...(department ? { department } : {}) }).sort({ date: -1, _id: -1 }).limit(5).lean(),
      year > 2000 ? Emission.find({ organization: org(req), date: reportingRange(req, year - 1), ...(department ? { department } : {}) }).lean() : Promise.resolve([])
    ]);
    const rows = yearRows.filter((x) => Boolean(x.factorSnapshot) && x.status === 'approved');
    const pendingRows = yearRows.filter((x) => Boolean(x.factorSnapshot) && ['draft', 'submitted', 'needs-correction'].includes(x.status));
    const legacyRows = yearRows.filter((x) => !x.factorSnapshot);
    const previousTotal = previousRows.filter((x) => Boolean(x.factorSnapshot) && x.status === 'approved').reduce((sum, row) => sum + row.emissions, 0);
    const startMonth = Number(req.user.organization.reportingPeriodStartMonth) || 4;
    const monthly = Array.from({ length: 12 }, (_, i) => ({ month: new Date(Date.UTC(year, startMonth - 1 + i, 1)).toLocaleString('en', { month: 'short', timeZone: 'UTC' }), emissions: 0 }));
    const category = {};
    const scopes = { 'Scope 1': 0, 'Scope 2': 0, 'Scope 3': 0 };
    for (const row of rows) {
      monthly[(new Date(row.date).getUTCMonth() - (startMonth - 1) + 12) % 12].emissions += row.emissions;
      category[row.category] = (category[row.category] || 0) + row.emissions;
      if (row.scope) scopes[row.scope] += row.emissions;
    }
    const total = rows.reduce((sum, row) => sum + row.emissions, 0);
    const target = await Target.findOne({ organization: org(req), year }).lean();
    const baseline = target?.baselineKg || 0;
    const reductionGoal = baseline * (target?.targetReductionPercent || 0) / 100;
    const achieved = target ? Math.max(0, baseline - total) : 0;
    const energyConsumption = rows.filter((x) => x.category === 'Electricity').reduce((sum, x) => sum + (x.normalizedActivity || 0), 0);
    res.json({
      year, reportingPeriod: reportingPeriodLabel(req, year), totalEmissions: total, totalReduced: achieved, energyConsumption, recordCount: rows.length,
      pendingRecordCount: pendingRows.length, pendingEstimatedEmissions: pendingRows.reduce((sum, row) => sum + row.emissions, 0),
      dataCompletenessPercent: yearRows.length ? Math.round(rows.length / yearRows.length * 100) : 0,
      comparison: { previousYear: year - 1, previousEmissions: previousTotal, changeKg: total - previousTotal, changePercent: previousTotal > 0 ? (total - previousTotal) / previousTotal * 100 : null },
      excludedLegacyRecordCount: legacyRows.length, scopes, monthly, category, recent,
      target: { baselineKg: baseline, targetReductionPercent: target?.targetReductionPercent || 0, reductionGoalKg: reductionGoal, progress: reductionGoal ? Math.min(100, achieved / reductionGoal * 100) : 0 },
      insight: Object.entries(category).sort((a, b) => b[1] - a[1])[0]?.[1] > 0
        ? Object.entries(category).sort((a, b) => b[1] - a[1])[0][0] + ' is the largest supported emissions category for this year.'
        : 'Add an activity with an approved factor to see a data-based insight.'
    });
  } catch (e) { next(e); }
});

r.get('/analytics', async (req, res, next) => {
  try {
    const match = { organization: org(req), factorSnapshot: { $exists: true }, status: 'approved' };
    if (req.query.department) match.department = String(req.query.department).trim();
    if (req.query.year) {
      const year = Number(req.query.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ error: 'Choose a valid reporting year.' });
      match.date = reportingRange(req, year);
    } else if (req.query.from || req.query.to) match.date = validRange(req.query);
    const rows = await Emission.aggregate([
      { $match: { ...match, organization: new mongoose.Types.ObjectId(String(org(req))) } },
      { $group: { _id: { year: { $year: '$date' }, month: { $month: '$date' }, category: '$category', scope: '$scope' }, emissions: { $sum: '$emissions' }, records: { $sum: 1 } } },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.scope': 1, '_id.category': 1 } }
    ]);
    res.json(rows);
  } catch (e) { next(e); }
});

r.get('/targets', async (req, res, next) => {
  try { res.json(await Target.find({ organization: org(req) }).sort({ year: -1 })); }
  catch (e) { next(e); }
});

r.post('/targets', requireRoles('admin', 'manager'), async (req, res, next) => {
  try {
    const year = Number(req.body.year);
    const baselineKg = Number(req.body.baselineKg);
    const targetReductionPercent = Number(req.body.targetReductionPercent);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isFinite(baselineKg) || baselineKg < 0 || !Number.isFinite(targetReductionPercent) || targetReductionPercent < 0 || targetReductionPercent > 100) return res.status(400).json({ error: 'Enter a valid year, baseline and reduction percentage (0-100).' });
    const target = await Target.findOneAndUpdate({ organization: org(req), year }, { baselineKg, targetReductionPercent }, { returnDocument: 'after', upsert: true, runValidators: true });
    await writeAudit(req, { action: 'target-save', entity: 'reduction-target', entityId: target._id, metadata: { year } });
    res.json(target);
  } catch (e) { next(e); }
});

r.get('/reports/summary', async (req, res, next) => {
  try {
    const q = { organization: org(req), factorSnapshot: { $exists: true }, status: 'approved' };
    if (req.query.year) {
      const year = Number(req.query.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ error: 'Choose a valid reporting year.' });
      q.date = reportingRange(req, year);
    } else if (req.query.from || req.query.to) q.date = validRange(req.query);
    if (req.query.department) q.department = String(req.query.department).trim();
    const pendingQuery = { organization: org(req), factorSnapshot: { $exists: true }, status: { $in: ['draft', 'submitted', 'needs-correction'] }, ...(q.date ? { date: q.date } : {}), ...(q.department ? { department: q.department } : {}) };
    const [rows, legacyCount, pendingRows] = await Promise.all([
      Emission.find(q).sort({ date: 1 }).lean(),
      Emission.countDocuments({ organization: org(req), ...(q.date ? { date: q.date } : {}), ...(q.department ? { department: q.department } : {}), factorSnapshot: { $exists: false } }),
      Emission.find(pendingQuery).select('emissions').lean()
    ]);
    const scopes = { 'Scope 1': 0, 'Scope 2': 0, 'Scope 3': 0 };
    const categories = {};
    for (const row of rows) {
      if (row.scope) scopes[row.scope] += row.emissions;
      categories[row.category] = (categories[row.category] || 0) + row.emissions;
    }
    res.json({
      organization: req.user.organization.name,
      reportingPeriod: req.query.year ? reportingPeriodLabel(req, Number(req.query.year)) : (req.query.from || req.query.to ? { from: req.query.from || null, to: req.query.to || null } : 'all recorded dates'),
      generatedAt: new Date().toISOString(), records: rows.length, scopes, categories,
      totalKgCO2e: rows.reduce((sum, row) => sum + row.emissions, 0),
      pendingRecords: pendingRows.length,
      pendingEstimatedKgCO2e: pendingRows.reduce((sum, row) => sum + row.emissions, 0),
      excludedLegacyRecords: legacyCount,
      dataQuality: { unverified: rows.filter((x) => x.verificationStatus !== 'verified').length, verified: rows.filter((x) => x.verificationStatus === 'verified').length },
      methodology: 'Activity data multiplied by the versioned factor stored with each record. Historical records retain the factor snapshot.'
    });
  } catch (e) { next(e); }
});

r.get('/reports/csv', async (req, res, next) => {
  try {
    const q = { organization: org(req), factorSnapshot: { $exists: true }, status: 'approved' };
    if (req.query.year) {
      const year = Number(req.query.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ error: 'Choose a valid reporting year.' });
      q.date = reportingRange(req, year);
    } else if (req.query.from || req.query.to) q.date = validRange(req.query);
    if (req.query.department) q.department = String(req.query.department).trim();
    const rows = await Emission.find(q).sort({ date: -1 }).lean();
    const excludedLegacyRecords = await Emission.countDocuments({ organization: org(req), ...(q.date ? { date: q.date } : {}), ...(q.department ? { department: q.department } : {}), factorSnapshot: { $exists: false } });
    const escape = (value) => {
      let text = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    const headers = ['organization', 'reportingPeriod', 'date', 'scope', 'category', 'subtype', 'description', 'activity', 'inputUnit', 'normalizedActivity', 'factor', 'factorUnit', 'factorVersion', 'factorSource', 'sourceUrl', 'method', 'recordSource', 'verificationStatus', 'emissionsKgCO2e', 'excludedLegacyRecordCount'];
    const body = [headers.join(','), ...rows.map((x) => [
      req.user.organization.name, req.query.year ? reportingPeriodLabel(req, Number(req.query.year)) : 'All recorded dates', x.date.toISOString().slice(0, 10), x.scope, x.category, x.subtype, x.description, x.consumption, x.inputUnit || x.unit,
      x.normalizedActivity, x.factor, x.factorSnapshot?.factorUnit, x.factorVersion, x.factorSnapshot?.sourceDocument,
      x.factorSnapshot?.sourceUrl, x.method, x.recordSource || 'manual', x.verificationStatus || 'unverified', x.emissions, excludedLegacyRecords
    ].map(escape).join(','))].join('\r\n');
    res.type('text/csv').attachment('carbontrack-emissions.csv').send(body);
  } catch (e) { next(e); }
});

r.get('/reports/excel', async (req, res, next) => {
  try {
    const q = { organization: org(req), factorSnapshot: { $exists: true }, status: 'approved' };
    if (req.query.year) {
      const year = Number(req.query.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ error: 'Choose a valid reporting year.' });
      q.date = reportingRange(req, year);
    } else if (req.query.from || req.query.to) q.date = validRange(req.query);
    if (req.query.department) q.department = String(req.query.department).trim();
    const rows = await Emission.find(q).sort({ date: 1 }).lean();
    const excludedLegacyRecords = await Emission.countDocuments({ organization: org(req), ...(q.date ? { date: q.date } : {}), ...(q.department ? { department: q.department } : {}), factorSnapshot: { $exists: false } });
    const book = new ExcelJS.Workbook();
    book.creator = 'Climatrix';
    const summary = book.addWorksheet('Summary');
    summary.addRows([
      ['Organization', req.user.organization.name],
      ['Reporting period', req.query.year ? reportingPeriodLabel(req, Number(req.query.year)) : (req.query.from || req.query.to ? `${req.query.from || 'start'} to ${req.query.to || 'latest'}` : 'All recorded dates')],
      ['Generated at', new Date().toISOString()],
      ['Total emissions (kg CO2e)', rows.reduce((n, x) => n + x.emissions, 0)],
      ['Scope 1 emissions (kg CO2e)', rows.filter((x) => x.scope === 'Scope 1').reduce((n, x) => n + x.emissions, 0)],
      ['Scope 2 emissions (kg CO2e)', rows.filter((x) => x.scope === 'Scope 2').reduce((n, x) => n + x.emissions, 0)],
      ['Scope 3 emissions (kg CO2e)', rows.filter((x) => x.scope === 'Scope 3').reduce((n, x) => n + x.emissions, 0)],
      ['Unverified activity records', rows.filter((x) => x.verificationStatus !== 'verified').length],
      ['Excluded legacy records without factor snapshots', excludedLegacyRecords],
      ...Object.entries(rows.reduce((totals, row) => ({ ...totals, [row.category]: (totals[row.category] || 0) + row.emissions }), {})).map(([category, total]) => [`Category · ${category} (kg CO2e)`, total]),
      ['Methodology', 'Activity data multiplied by the versioned factor snapshot retained on each record.']
    ]);
    const activities = book.addWorksheet('Activities');
    activities.addRow(['Date', 'Scope', 'Category', 'Activity type', 'Description', 'Activity', 'Input unit', 'Normalized activity', 'Factor', 'Factor unit', 'Factor version', 'Factor source', 'Source URL', 'Method', 'Activity verification', 'kg CO2e']);
    for (const x of rows) activities.addRow([x.date, x.scope, x.category, x.subtype, x.description, x.consumption, x.inputUnit || x.unit, x.normalizedActivity, x.factor, x.factorSnapshot?.factorUnit, x.factorVersion, x.factorSnapshot?.sourceDocument, x.factorSnapshot?.sourceUrl, x.method, x.verificationStatus || 'unverified', x.emissions]);
    activities.getRow(1).font = { bold: true };
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('climatrix-emissions.xlsx');
    await book.xlsx.write(res); res.end();
  } catch (e) { next(e); }
});

r.get('/reports/pdf', async (req, res, next) => {
  try {
    const q = { organization: org(req), factorSnapshot: { $exists: true }, status: 'approved' };
    if (req.query.year) {
      const year = Number(req.query.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ error: 'Choose a valid reporting year.' });
      q.date = reportingRange(req, year);
    } else if (req.query.from || req.query.to) q.date = validRange(req.query);
    if (req.query.department) q.department = String(req.query.department).trim();
    const rows = await Emission.find(q).sort({ date: 1 }).lean();
    const excludedLegacyRecords = await Emission.countDocuments({ organization: org(req), ...(q.date ? { date: q.date } : {}), ...(q.department ? { department: q.department } : {}), factorSnapshot: { $exists: false } });
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    res.type('application/pdf').attachment('climatrix-emissions.pdf'); doc.pipe(res);
    doc.fontSize(20).text('Climatrix emissions report'); doc.moveDown(0.4).fontSize(11).text(`Organization: ${req.user.organization.name}`);
    doc.text(`Reporting period: ${req.query.year ? reportingPeriodLabel(req, Number(req.query.year)) : 'All recorded dates'}`).text(`Generated: ${new Date().toISOString()}`);
    doc.moveDown().fontSize(13).text(`Total supported emissions: ${rows.reduce((n, x) => n + x.emissions, 0).toFixed(3)} kg CO2e`);
    for (const scope of ['Scope 1', 'Scope 2', 'Scope 3']) doc.fontSize(10).text(`${scope}: ${rows.filter((x) => x.scope === scope).reduce((n, x) => n + x.emissions, 0).toFixed(3)} kg CO2e`);
    for (const [category, total] of Object.entries(rows.reduce((totals, row) => ({ ...totals, [row.category]: (totals[row.category] || 0) + row.emissions }), {}))) doc.fontSize(10).text(`${category}: ${total.toFixed(3)} kg CO2e`);
    doc.moveDown().fontSize(10).text(`Unverified activity records: ${rows.filter((x) => x.verificationStatus !== 'verified').length}. Excluded legacy records without factor snapshots: ${excludedLegacyRecords}.`);
    doc.moveDown().fontSize(10).text('Methodology: activity data multiplied by the versioned factor snapshot stored on each record. Activity records are user-entered or imported and are not independently verified unless explicitly marked verified.');
    doc.moveDown().fontSize(14).text('Activity detail');
    for (const x of rows) {
      if (doc.y > 720) doc.addPage();
      doc.moveDown(0.4).fontSize(9).text(`${x.date.toISOString().slice(0, 10)} | ${x.scope} | ${x.category} / ${x.subtype} | ${x.consumption} ${x.inputUnit || x.unit} × ${x.factor} ${x.factorSnapshot?.factorUnit} = ${x.emissions.toFixed(3)} kg CO2e | ${x.factorSnapshot?.sourceDocument} ${x.factorVersion} | ${x.verificationStatus || 'unverified'}`);
    }
    doc.end();
  } catch (e) { next(e); }
});
export default r;
