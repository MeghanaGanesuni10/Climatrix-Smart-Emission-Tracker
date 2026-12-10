import { createHash } from 'node:crypto';

export function recordIdentity(organization, record) {
  const date = record.date instanceof Date ? record.date : new Date(record.date);
  if (Number.isNaN(date.getTime())) throw Object.assign(new Error('Cannot identify a record with an invalid date.'), { status: 400 });
  return createHash('sha256').update([
    organization,
    date.toISOString().slice(0, 10),
    String(record.category || ''),
    String(record.subtype || ''),
    Number(record.consumption),
    String(record.inputUnit || record.unit || ''),
    String(record.description || '').trim()
  ].join('|')).digest('hex');
}
