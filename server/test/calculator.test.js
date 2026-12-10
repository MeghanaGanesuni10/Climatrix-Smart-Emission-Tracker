import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateEmission, parseReportingDate } from '../src/utils/emissionCalculator.js';
import { reportingPeriod } from '../src/utils/reportingPeriod.js';
import { recordIdentity } from '../src/utils/recordIdentity.js';
import { requireRoles } from '../src/middleware/auth.js';
const factor = {
  _id: 'factor-1', value: 0.675, unit: 'kWh', factorUnit: 'kg CO2/kWh', scope: 'Scope 2',
  country: 'India', region: 'All India', method: 'location-based',
  gases: [{ gas: 'CO2', value: 0.675, unit: 'kg/kWh', gwp: 1, gwpBasis: 'CO2 has GWP 1; no conversion applied.' }],
  sourceOrganization: 'Central Electricity Authority, Government of India',
  sourceDocument: 'CO2 Baseline Database for the Indian Power Sector, Version 22.0, Table S',
  sourceUrl: 'https://cea.nic.in/cdm-co2-baseline-view?lang=en',
  publicationVersion: 'CEA-22.0', reportingYear: 'FY 2025-26', verificationStatus: 'source-documented'
};
test('electricity calculation preserves factor source snapshot', () => {
  const result = calculateEmission({ category: 'Electricity', subtype: 'grid', consumption: '100', unit: 'kWh', date: '2025-07-01' }, factor);
  assert.equal(result.emissions, 67.5);
  assert.equal(result.scope, 'Scope 2');
  assert.equal(result.factorVersion, 'CEA-22.0');
  assert.equal(result.factorSnapshot.sourceOrganization, factor.sourceOrganization);
  assert.equal(result.verificationStatus, 'unverified');
});
test('MWh activity converts to kWh before calculation', () => {
  const result = calculateEmission({ category: 'Electricity', subtype: 'grid', consumption: 1, unit: 'MWh', date: '2025-07-01' }, factor);
  assert.equal(result.normalizedActivity, 1000);
  assert.equal(result.emissions, 675);
  assert.equal(result.calculation.conversion.multiplier, 1000);
});

test('freight tonne-kilometres convert mass units before applying distance factors', () => {
  const freightFactor = { ...factor, unit: 'tonne-km', factorUnit: 'kg CO2e/tonne-km', gases: [], value: 0.12 };
  const result = calculateEmission({ category: 'Transportation', subtype: 'freight_road', consumption: 500, unit: 'kg-km', date: '2025-07-01' }, freightFactor);
  assert.equal(result.normalizedActivity, 0.5);
  assert.equal(result.emissions, 0.06);
});

test('custom spend-based factors support exact currency units without assumed FX conversion', () => {
  const spendFactor = { ...factor, category: 'Purchased Goods', subtype: 'goods', unit: 'INR', factorUnit: 'kg CO2e/INR', gases: [], value: 0.00012 };
  const result = calculateEmission({ category: 'Purchased Goods', subtype: 'goods', consumption: 10000, unit: 'INR', date: '2025-07-01' }, spendFactor);
  assert.equal(result.emissions, 1.2);
  assert.throws(() => calculateEmission({ category: 'Purchased Goods', subtype: 'goods', consumption: 10000, unit: 'USD', date: '2025-07-01' }, spendFactor), { status: 400 });
});

test('mass and volume units are explicitly normalized to each factor unit', () => {
  const massFactor = { ...factor, unit: 'kg', factorUnit: 'kg CO2e/kg', value: 0.5, gases: [] };
  const mass = calculateEmission({ category: 'Fuel', subtype: 'test', consumption: 1000, unit: 'g', date: '2025-07-01' }, massFactor);
  assert.equal(mass.normalizedActivity, 1);
  assert.equal(mass.emissions, 0.5);
  const volumeFactor = { ...factor, unit: 'm3', factorUnit: 'kg CO2e/m3', value: 2, gases: [] };
  const volume = calculateEmission({ category: 'Fuel', subtype: 'test', consumption: 1000, unit: 'L', date: '2025-07-01' }, volumeFactor);
  assert.equal(volume.normalizedActivity, 1);
  assert.equal(volume.emissions, 2);
});

test('multi-gas factors calculate each gas with its stated GWP', () => {
  const multiGasFactor = {
    ...factor,
    value: 0.47,
    gases: [
      { gas: 'CO2', value: 0.2, unit: 'kg/kWh', gwp: 1, gwpBasis: 'IPCC AR6, 100-year GWP' },
      { gas: 'CH4', value: 0.01, unit: 'kg/kWh', gwp: 27, gwpBasis: 'IPCC AR6 100-year GWP for non-fossil methane' }
    ]
  };
  const result = calculateEmission({ category: 'Fuel', subtype: 'test', consumption: 2, unit: 'kWh', date: '2025-10-01' }, multiGasFactor);
  assert.ok(Math.abs(result.emissions - 0.94) < 1e-12);
  assert.deepEqual(result.calculation.gasEmissions.map((gas) => gas.emissionsKgCO2e), [0.4, 0.54]);
});

test('multi-gas factors with inconsistent totals or missing GWP fail closed', () => {
  const inconsistent = { ...factor, gases: [{ gas: 'CH4', value: 0.01, unit: 'kg/kWh', gwp: 27, gwpBasis: 'IPCC AR6 100-year GWP for non-fossil methane' }] };
  assert.throws(() => calculateEmission({ category: 'Fuel', subtype: 'test', consumption: 1, unit: 'kWh', date: '2025-10-01' }, inconsistent), /does not match/);
  const missingGwp = { ...factor, gases: [{ gas: 'N2O', value: 0.01, unit: 'kg/kWh' }] };
  assert.throws(() => calculateEmission({ category: 'Fuel', subtype: 'test', consumption: 1, unit: 'kWh', date: '2025-10-01' }, missingGwp), /incomplete gas or GWP/);
});
test('unsupported activity factors fail instead of creating estimates', () => {
  assert.throws(() => calculateEmission({ category: 'Fuel', subtype: 'diesel', consumption: 10, date: '2025-07-01' }, null), { status: 422, code: 'FACTOR_UNAVAILABLE' });
});
test('rejects invalid inputs and calendar dates', () => {
  assert.throws(() => calculateEmission(null, factor), { status: 400 });
  assert.throws(() => calculateEmission({ category: 'Electricity', subtype: 'grid', consumption: 0, date: '2025-07-01' }, factor), { status: 400 });
  assert.throws(() => calculateEmission({ category: 'Electricity', subtype: 'grid', consumption: 1, date: '2025-02-30' }, factor), { status: 400 });
  assert.throws(() => calculateEmission({ category: 'Electricity', subtype: 'grid', consumption: 1, date: '2025-07-01', unit: 'L' }, factor), { status: 400 });
});
test('reporting date must be an exact ISO calendar day', () => {
  assert.equal(parseReportingDate('2025-04-01').toISOString(), '2025-04-01T00:00:00.000Z');
  assert.throws(() => parseReportingDate('04/01/2025'), { status: 400 });
});

test('reporting windows honor the organization fiscal year start month', () => {
  const fy = reportingPeriod(2025, 4);
  assert.equal(fy.from.toISOString(), '2025-04-01T00:00:00.000Z');
  assert.equal(fy.to.toISOString(), '2026-04-01T00:00:00.000Z');
  assert.equal(fy.label, 'FY 2025/26');
  assert.throws(() => reportingPeriod(2025, 13), { status: 400 });
});

test('duplicate identity canonicalizes dates, quantities, units, and description whitespace', () => {
  const first = recordIdentity('org-1', { date: '2025-07-01', category: 'Fuel', subtype: 'diesel', consumption: '10.0', unit: 'L', description: '  fleet  ' });
  const equivalent = recordIdentity('org-1', { date: new Date('2025-07-01T14:00:00Z'), category: 'Fuel', subtype: 'diesel', consumption: 10, inputUnit: 'L', description: 'fleet' });
  const otherDate = recordIdentity('org-1', { date: '2025-07-02', category: 'Fuel', subtype: 'diesel', consumption: 10, unit: 'L', description: 'fleet' });
  assert.equal(first, equivalent);
  assert.notEqual(first, otherDate);
});

test('legacy member accounts retain analyst permissions but not administrator permissions', () => {
  let continued = false;
  const req = { user: { role: 'member' } };
  requireRoles('admin', 'manager', 'analyst')(req, { status() { throw new Error('unexpected denial'); } }, () => { continued = true; });
  assert.equal(continued, true);
  let status;
  requireRoles('admin')({ user: { role: 'member' } }, { status(value) { status = value; return { json() {} }; } }, () => assert.fail('legacy member cannot be admin'));
  assert.equal(status, 403);
});
