import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true, unique: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  role: { type: String, enum: ['admin', 'manager', 'analyst', 'viewer', 'member'], default: 'admin' },
  department: { type: String, trim: true, maxlength: 100, default: '' },
  lastLoginAt: { type: Date, default: null },
  profileImageUrl: { type: String, trim: true, maxlength: 1000, default: '' },
  preferences: { type: mongoose.Schema.Types.Mixed, default: {} },
  disabledAt: { type: Date, default: null }
}, { timestamps: true });
export default mongoose.model('User', schema);
