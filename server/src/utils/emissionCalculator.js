const conversions = {
  kWh: { kWh: 1, Wh: 0.001, MWh: 1000, GJ: 277.77777777777777 },
  L: { L: 1, mL: 0.001, 'US gal': 3.785411784, 'Imp gal': 4.54609 },
  m3: { m3: 1, L: 0.001 },
  km: { km: 1, m: 0.001, mi: 1.609344 },
  'tonne-km': { 'tonne-km': 1, 'kg-km': 0.001 },
  kg: { kg: 1, g: 0.001, t: 1000, tonne: 1000 },
  t: { t: 1, tonne: 1, kg: 0.001, g: 0.000001 },
  tonne: { tonne: 1, t: 1, kg: 0.001, g: 0.000001 }
};
const gasMassToKg = { kg: 1, g: 0.001, t: 1000, tonne: 1000 };

export function parseReportingDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Object.assign(new Error('Enter a reporting date in YYYY-MM-DD format.'), { status: 400 });
  const date = new Date(value + 'T00:00:00.000Z');
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw Object.assign(new Error('Enter a valid reporting date.'), { status: 400 });
  return date;
}

export function calculateEmission(body, factor) {
  body = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const { category, subtype } = body;
  if (!category || !subtype) throw Object.assign(new Error('Choose a valid category and activity type.'), { status: 400 });
  if (!factor) throw Object.assign(new Error('No approved emission factor is available for this activity, location, and reporting date.'), { status: 422, code: 'FACTOR_UNAVAILABLE' });
  const consumption = Number(body.consumption);
  if (!Number.isFinite(consumption) || consumption <= 0) throw Object.assign(new Error('Activity data must be a positive number.'), { status: 400 });
  const date = parseReportingDate(body.date);
  const inputUnit = String(body.unit || factor.unit);
  const conversion = inputUnit === factor.unit ? 1 : conversions[factor.unit]?.[inputUnit];
  if (!conversion) throw Object.assign(new Error('The selected unit is not supported by this emission factor.'), { status: 400 });
  const normalizedActivity = consumption * conversion;
  const gasEmissions = (factor.gases || []).map((component) => {
    const gas = String(component.gas || '').toUpperCase();
    const value = Number(component.value);
    const gwp = Number(component.gwp);
    if (!gas || !Number.isFinite(value) || value < 0 || !Number.isFinite(gwp) || gwp <= 0 || !component.unit || !component.gwpBasis) {
      throw Object.assign(new Error('The selected factor has incomplete gas or GWP metadata.'), { status: 422, code: 'INVALID_FACTOR_METADATA' });
    }
    const basis = String(component.gwpBasis).toLowerCase();
    const expectedGwp = gas === 'CO2' ? 1 : gas === 'N2O' ? 273
      : gas === 'CH4' && (basis.includes('fossil fugitive') || basis.includes('fossil process')) ? 29.8
        : gas === 'CH4' && (basis.includes('non-fossil') || basis.includes('biogenic') || basis.includes('fossil combustion')) ? 27 : NaN;
    if (!Number.isFinite(expectedGwp) || Math.abs(gwp - expectedGwp) > 1e-9 || gas !== 'CO2' && (!basis.includes('ipcc ar6') || !basis.includes('100-year'))) {
      throw Object.assign(new Error('The selected factor does not use the configured IPCC AR6 100-year GWP basis.'), { status: 422, code: 'INVALID_GWP_BASIS' });
    }
    const [massUnit, denominator, extra] = String(component.unit).split('/');
    if (extra || denominator !== factor.unit || !gasMassToKg[massUnit]) throw Object.assign(new Error('Gas units must be kg, g, or tonnes per the factor activity unit.'), { status: 422, code: 'INVALID_FACTOR_UNITS' });
    const emissionsKg = normalizedActivity * value * gasMassToKg[massUnit];
    return { gas, emissions: emissionsKg, unit: 'kg', gwp, gwpBasis: component.gwpBasis, emissionsKgCO2e: emissionsKg * gwp };
  });
  const emissions = gasEmissions.length
    ? gasEmissions.reduce((sum, gas) => sum + gas.emissionsKgCO2e, 0)
    : normalizedActivity * factor.value;
  if (gasEmissions.length && Math.abs(emissions - normalizedActivity * factor.value) > Math.max(1e-9, Math.abs(emissions) * 1e-6)) {
    throw Object.assign(new Error('The factor total does not match the sum of its gas components and GWP values.'), { status: 422, code: 'FACTOR_COMPONENT_TOTAL_MISMATCH' });
  }
  if (!Number.isFinite(emissions)) throw Object.assign(new Error('Calculated emissions are outside the supported numeric range.'), { status: 400 });
  const snapshot = {
    factorId: String(factor._id || ''), value: factor.value, unit: factor.unit, factorUnit: factor.factorUnit,
    scope: factor.scope, country: factor.country, region: factor.region, method: factor.method, gases: factor.gases || [],
    sourceOrganization: factor.sourceOrganization, sourceDocument: factor.sourceDocument, sourceUrl: factor.sourceUrl,
    version: factor.publicationVersion, reportingYear: factor.reportingYear, verificationStatus: factor.verificationStatus
  };
  return {
    category, subtype, scope: factor.scope, country: factor.country, region: factor.region, method: factor.method,
    consumption, inputUnit, unit: factor.unit, normalizedActivity, conversion, factor: factor.value,
    factorVersion: factor.publicationVersion, factorSnapshot: snapshot, emissions, date,
    description: String(body.description || '').trim().slice(0, 240),
    recordSource: 'manual', verificationStatus: 'unverified',
    calculation: {
      formula: gasEmissions.length ? 'sum(activity data x gas emission factor x gas GWP)' : 'normalized activity data x emission factor', calculatedAt: new Date(),
      activityValue: normalizedActivity, activityUnit: factor.unit, factorValue: factor.value,
      factorUnit: factor.factorUnit, resultKgCO2e: emissions, gasEmissions,
      conversion: conversion === 1 ? null : { from: inputUnit, to: factor.unit, multiplier: conversion }
    }
  };
}
