import { Router } from 'express';
import Emission from '../models/Emission.js';
import DataImport from '../models/DataImport.js';
import { auth, requireRoles } from '../middleware/auth.js';
import { findEmissionFactor } from '../utils/factors.js';
import { calculateEmission } from '../utils/emissionCalculator.js';
import { writeAudit } from '../utils/audit.js';
import ExcelJS from 'exceljs';
import { recordIdentity } from '../utils/recordIdentity.js';

const r = Router();
r.use(auth);

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (quoted) throw Object.assign(new Error('CSV has an unclosed quoted field.'), { status: 400 });
  if (field !== '' || row.length) { row.push(field); if (row.some((cell) => cell.trim() !== '')) rows.push(row); }
  return rows;
}

r.get('/imports', requireRoles('admin', 'manager', 'analyst', 'viewer'), async (req, res, next) => {
  try {
    const items = await DataImport.find({ organization: req.user.organization._id }).sort({ createdAt: -1 }).limit(100).lean();
    res.json(items);
  } catch (e) { next(e); }
});

async function importCsv(req, res, next) {
  try {
    const csv = req.body?.csv;
    if (typeof csv !== 'string' || !csv.trim() || csv.length > 1_500_000) return res.status(400).json({ error: 'Upload a non-empty CSV file smaller than 1.5 MB.' });
    const parsed = parseCsv(csv.replace(/^\uFEFF/, ''));
    if (parsed.length < 2) return res.status(400).json({ error: 'CSV needs a header and at least one activity row.' });
    if (parsed.length > 1001) return res.status(400).json({ error: 'Import up to 1,000 rows at a time.' });
    const headers = parsed[0].map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ' '));
    const index = (...names) => headers.findIndex((h) => names.includes(h));
    const columns = {
      date: index('date', 'reporting date', 'activity date'),
      category: index('category', 'scope category'),
      subtype: index('subtype', 'activity type', 'activity'),
      consumption: index('consumption', 'activity data', 'quantity', 'value'),
      unit: index('unit', 'activity unit'),
      description: index('description', 'activity description'),
      department: index('department', 'business unit'),
      facility: index('facility', 'site'),
      dataSource: index('data source', 'source'),
      supportingDocumentUrl: index('supporting document url', 'document url'),
      country: index('country'),
      region: index('region', 'state')
    };
    const missing = ['date', 'category', 'subtype', 'consumption'].filter((key) => columns[key] < 0);
    if (missing.length) return res.status(400).json({ error: 'Required CSV columns: date, category, subtype, consumption. Missing: ' + missing.join(', ') + '.' });
    const organizationId = String(req.user.organization._id);
    let imported = 0, duplicates = 0;
    const errors = [];
    const docs = [];
    const seenHashes = new Set();
    for (let i = 1; i < parsed.length; i++) {
      const cells = parsed[i];
      const row = Object.fromEntries(Object.entries(columns).filter(([, col]) => col >= 0).map(([key, col]) => [key, (cells[col] || '').trim()]));
      const rowNumber = i + 1;
      try {
        if (row.supportingDocumentUrl && !/^https:\/\//i.test(row.supportingDocumentUrl)) throw Object.assign(new Error('Supporting document URL must use HTTPS.'), { status: 400 });
        const factor = await findEmissionFactor({
          category: row.category, subtype: row.subtype, date: row.date,
          country: row.country || req.user.organization.country || 'India',
          region: row.region || req.user.organization.state,
          organizationId
        });
        const identityRow = { ...row, unit: row.unit || factor?.unit || '' };
        const identity = recordIdentity(organizationId, identityRow);
        if (seenHashes.has(identity)) { duplicates++; continue; }
        seenHashes.add(identity);
        if (await Emission.exists({ organization: organizationId, sourceRecordHash: identity })) { duplicates++; continue; }
        const calculated = calculateEmission(row, factor);
        docs.push({
          ...calculated,
          country: row.country || calculated.country,
          region: row.region || calculated.region,
          recordSource: 'import',
          department: row.department || req.user.department || '',
          facility: row.facility || '', dataSource: row.dataSource || 'CSV import',
          supportingDocumentUrl: row.supportingDocumentUrl || '',
          sourceRecordHash: identity,
          organization: organizationId,
          createdBy: req.user._id
        });
        imported++;
      } catch (e) {
        errors.push({ row: rowNumber, message: e.message || 'Row could not be imported.' });
      }
    }
    if (docs.length) await Emission.insertMany(docs, { ordered: false });
    const rejected = errors.length;
    const status = rejected ? (imported || duplicates ? 'partial' : 'failed') : 'completed';
    const run = await DataImport.create({
      organization: organizationId, uploadedBy: req.user._id,
      fileName: String(req.body.fileName || 'activity.csv').slice(0, 240),
      status, totalRows: parsed.length - 1, importedRows: imported,
      duplicateRows: duplicates, rejectedRows: rejected, rowErrors: errors.slice(0, 100)
    });
    await writeAudit(req, { action: 'csv-import', entity: 'data-import', entityId: run._id, metadata: { imported, duplicates, rejected } });
    res.status(201).json({ import: run, imported, duplicates, rejected, errors: errors.slice(0, 50) });
  } catch (e) { next(e); }
}

r.post('/imports/csv', requireRoles('admin', 'manager', 'analyst'), importCsv);

r.post('/imports/xlsx', requireRoles('admin', 'manager', 'analyst'), async (req, res, next) => {
  try {
    const encoded = req.body?.fileBase64;
    if (typeof encoded !== 'string' || encoded.length > 2_000_000) return res.status(400).json({ error: 'Upload an Excel workbook smaller than 1.5 MB.' });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(encoded, 'base64'));
    const sheet = workbook.worksheets[0];
    if (!sheet) return res.status(400).json({ error: 'The workbook has no worksheet.' });
    const bytes = await workbook.csv.writeBuffer({ sheetName: sheet.name });
    req.body = { ...req.body, csv: Buffer.from(bytes).toString('utf8') };
    return importCsv(req, res, next);
  } catch (e) { next(Object.assign(new Error('Could not read the Excel workbook. Check that it is a valid .xlsx file.'), { status: 400, cause: e })); }
});

export default r;
