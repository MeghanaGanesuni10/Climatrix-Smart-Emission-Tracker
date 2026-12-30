import 'dotenv/config';
import dns from 'node:dns';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import authRoutes from './routes/auth.js';
import dataRoutes from './routes/data.js';
import settingsRoutes from './routes/settings.js';
import importRoutes from './routes/imports.js';
import teamRoutes from './routes/team.js';
import { ensureOfficialFactors } from './utils/factors.js';
import Emission from './models/Emission.js';
import { notFound, errors } from './middleware/errors.js';

const configuredDnsServers = (process.env.NODE_DNS_SERVERS || '').split(',').map((server) => server.trim()).filter(Boolean);
if (configuredDnsServers.length) dns.setServers(configuredDnsServers);

const app = express();
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim()).filter(Boolean);
app.use(helmet());
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers.origin && !allowedOrigins.includes(req.headers.origin)) return res.status(403).json({ error: 'Request origin is not allowed.' });
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.get('/', (req, res) => res.json({ service: 'CarbonTrack API', status: 'running', health: '/api/health' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true, legacyHeaders: false }), authRoutes);
app.get('/api/health', async (req, res) => {
  try {
    if (!mongoose.connection.db) throw new Error('database unavailable');
    await mongoose.connection.db.admin().ping();
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'degraded', database: 'disconnected' });
  }
});
app.use('/api', settingsRoutes);
app.use('/api', importRoutes);
app.use('/api', teamRoutes);
app.use('/api', dataRoutes);
app.use(notFound);
app.use(errors);

const port = process.env.PORT || 5000;
let connectionAttempt = 0;
let retryTimer;
if (process.env.NODE_ENV !== 'test' && (!process.env.MONGO_URI || !process.env.JWT_SECRET)) {
  console.error('MONGO_URI and JWT_SECRET are required.');
  process.exit(1);
}
if (process.env.NODE_ENV !== 'test') app.listen(port, () => console.log('CarbonTrack API listening on ' + port));

async function connectDatabase() {
  try {
    await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME || 'carbontrack', serverSelectionTimeoutMS: 10000 });
    await Emission.updateMany({ status: { $exists: false }, factorSnapshot: { $exists: true } }, { $set: { status: 'submitted', submittedAt: new Date() } });
    await ensureOfficialFactors();
    connectionAttempt = 0;
    console.log('MongoDB connected; source-documented factor catalog ready.');
  } catch (e) {
    const serverErrors = e.reason?.servers ? [...e.reason.servers.values()].map((server) => server.error).filter(Boolean) : [];
    const codes = [...new Set(serverErrors.map((error) => [error.name, error.code || error.cause?.code].filter(Boolean).join(':')))];
    const delay = Math.min(60000, 2000 * (2 ** Math.min(connectionAttempt, 5)));
    connectionAttempt++;
    console.error(`MongoDB connection failed; retrying in ${Math.ceil(delay / 1000)} seconds:`, e.name, e.cause?.code || e.code || codes.join(', ') || 'connection error');
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connectDatabase, delay);
  }
}
if (process.env.NODE_ENV !== 'test') connectDatabase();

export { app };
