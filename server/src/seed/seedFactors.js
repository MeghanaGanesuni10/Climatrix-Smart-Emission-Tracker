import 'dotenv/config';
import mongoose from 'mongoose';
import { ensureOfficialFactors } from '../utils/factors.js';
if (!process.env.MONGO_URI) { console.error('MONGO_URI is required to seed official factors.'); process.exit(1); }
try {
  await mongoose.connect(process.env.MONGO_URI, { dbName: 'carbontrack' });
  await ensureOfficialFactors();
  console.log('Official source-documented factors are ready. No illustrative factors were seeded.');
} finally { await mongoose.disconnect(); }
