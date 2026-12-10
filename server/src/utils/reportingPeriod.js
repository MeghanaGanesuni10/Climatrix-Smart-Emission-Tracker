export function reportingPeriod(year, startMonth = 4) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw Object.assign(new Error('Reporting year or period start month is invalid.'), { status: 400 });
  }
  const from = new Date(Date.UTC(year, startMonth - 1, 1));
  const to = new Date(Date.UTC(year + 1, startMonth - 1, 1));
  const label = startMonth === 1 ? String(year) : `FY ${year}/${String(year + 1).slice(-2)}`;
  return { from, to, filter: { $gte: from, $lt: to }, label };
}
