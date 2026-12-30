import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, trim: true, maxlength: 100, default: '' },
  email: { type: String, lowercase: true, trim: true, required: true, maxlength: 254 },
  role: { type: String, enum: ['admin', 'manager', 'analyst', 'viewer'], required: true },
  department: { type: String, trim: true, maxlength: 100, default: '' },
  tokenHash: { type: String, required: true, unique: true, select: false },
  status: { type: String, enum: ['pending', 'accepted', 'revoked'], default: 'pending', index: true },
  expiresAt: { type: Date, required: true },
  acceptedAt: { type: Date, default: null }
}, { timestamps: true });

schema.index({ organization: 1, email: 1, status: 1 });
export default mongoose.model('TeamInvitation', schema);
