import EmissionFactor from '../models/EmissionFactor.js';

const sourceUrl = 'https://cea.nic.in/cdm-co2-baseline-view?lang=en';
export const officialFactorDefinitions = [{
  organization: null,
  category: 'Electricity',
  subtype: 'grid',
  label: 'India national grid electricity - location-based',
  country: 'India',
  region: 'All India',
  value: 0.675,
  unit: 'kWh',
  factorUnit: 'kg CO2/kWh',
  gases: [{ gas: 'CO2', value: 0.675, unit: 'kg/kWh', gwp: 1, gwpBasis: 'CO2 reported as CO2e; no GWP conversion applied.' }],
  scope: 'Scope 2',
  method: 'location-based',
  sourceOrganization: 'Central Electricity Authority, Government of India',
  sourceDocument: 'CO2 Baseline Database for the Indian Power Sector, Version 22.0, Table S',
  sourceUrl,
  publicationVersion: 'CEA-22.0',
  version: 'CEA-22.0',
  reportingYear: 'FY 2025-26',
  applicableFrom: new Date('2025-04-01T00:00:00.000Z'),
  applicableTo: new Date('2026-03-31T23:59:59.999Z'),
  lastUpdated: new Date('2026-08-01T00:00:00.000Z'),
  verificationStatus: 'source-documented',
  status: 'approved',
  isOfficial: true,
  notes: 'CEA weighted-average grid factor including renewable generation and captive power injection. Applies only to activity in FY 2025-26; other periods require the matching published factor.'
}];

export async function ensureOfficialFactors() {
  const operations = officialFactorDefinitions.map((factor) => ({
    updateOne: {
      filter: { organization: null, category: factor.category, subtype: factor.subtype, publicationVersion: factor.publicationVersion, reportingYear: factor.reportingYear },
      update: { $setOnInsert: factor },
      upsert: true
    }
  }));
  if (operations.length) await EmissionFactor.bulkWrite(operations);
}

export async function findEmissionFactor({ category, subtype, date, country = 'India', region, organizationId }) {
  const when = new Date(date);
  if (Number.isNaN(when.getTime())) return null;
  const applicableRegions = [`All ${country}`, ...(region ? [region] : [])];
  const common = { category, subtype, country, region: { $in: applicableRegions }, status: 'approved', applicableFrom: { $lte: when }, applicableTo: { $gte: when } };
  if (organizationId) {
    const custom = await EmissionFactor.findOne({ ...common, organization: organizationId, isOfficial: false }).sort({ createdAt: -1 }).lean();
    if (custom) return custom;
  }
  return EmissionFactor.findOne({ ...common, organization: null, isOfficial: true }).sort({ lastUpdated: -1 }).lean();
}

export async function listEmissionFactors(organizationId) {
  const or = [{ organization: null, isOfficial: true }];
  if (organizationId) or.push({ organization: organizationId, isOfficial: false });
  return EmissionFactor.find({ status: 'approved', $or: or }).sort({ category: 1, subtype: 1, applicableFrom: -1 }).lean();
}
