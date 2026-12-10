import mongoose from 'mongoose';

export function notFound(req, res) {
  res.status(404).json({ error: 'Route not found.' });
}
export function errors(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError && 'body' in err) return res.status(400).json({ error: 'Request body must contain valid JSON.' });
  if (err.name === 'ValidationError') return res.status(400).json({ error: err.message });
  if (err.code === 11000) return res.status(409).json({ error: 'That value already exists.' });
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'The database is disconnected. Restore the MongoDB connection, then retry this request.' });
  if (err.status === 422 && err.code === 'FACTOR_UNAVAILABLE') return res.status(422).json({ error: err.message, code: err.code });
  if (/^Mongo(Network|ServerSelection|PoolCleared)/.test(err.name || '') || ['ETIMEDOUT', 'ECONNREFUSED', 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR'].includes(err.code)) return res.status(503).json({ error: 'The database is temporarily unavailable. Please retry in a moment.' });
  console.error('Request failed:', err.name || 'Error', err.code || 'unclassified');
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Unexpected server error.' });
}
