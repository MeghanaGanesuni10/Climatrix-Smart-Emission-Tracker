import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category: { type: String, enum: ['Electricity', 'Fuel', 'Transportation', 'Business Travel', 'Purchased Goods', 'Waste', 'Water'], required: true },
  scope: { type: String, enum: ['Scope 1', 'Scope 2', 'Scope 3'] },
  country: { type: String, trim: true },
  region: { type: String, trim: true },
  method: { type: String, trim: true },
  description: { type: String, trim: true, maxlength: 240, default: '' },
  department: { type: String, trim: true, maxlength: 100, default: '' },
  facility: { type: String, trim: true, maxlength: 160, default: '' },
  dataSource: { type: String, trim: true, maxlength: 120, default: '' },
  supportingDocumentUrl: { type: String, trim: true, maxlength: 1000, default: '' },
  date: { type: Date, required: true },
  consumption: { type: Number, required: true, min: 0.000001 },
  inputUnit: { type: String, trim: true },
  normalizedActivity: { type: Number, min: 0 },
  conversion: { type: Number, min: 0 },
  unit: { type: String, required: true },
  subtype: { type: String, required: true },
  factor: { type: Number, required: true },
  factorVersion: { type: String, required: true },
  factorSnapshot: { type: mongoose.Schema.Types.Mixed },
  emissions: { type: Number, required: true, min: 0 },
  calculation: { type: mongoose.Schema.Types.Mixed },
  recordSource: { type: String, enum: ['manual', 'import'], default: 'manual' },
  verificationStatus: { type: String, enum: ['unverified', 'verified', 'rejected'], default: 'unverified' },
  status: { type: String, enum: ['draft', 'submitted', 'approved', 'needs-correction', 'rejected'], default: 'submitted', index: true },
  reviewComments: { type: String, trim: true, maxlength: 1000, default: '' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  submittedAt: { type: Date, default: Date.now },
  demo: { type: Boolean, default: false },
  sourceRecordHash: { type: String, trim: true }
}, { timestamps: true });
schema.index({ organization: 1, date: -1, _id: -1 });
schema.index({ organization: 1, category: 1, date: -1 });
schema.index({ organization: 1, sourceRecordHash: 1 }, { unique: true, sparse: true });
export default mongoose.model('Emission', schema);
