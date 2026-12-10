import mongoose from 'mongoose';
const gasSchema = new mongoose.Schema({
  gas: { type: String, required: true, trim: true },
  value: { type: Number, required: true, min: 0 },
  unit: { type: String, required: true, trim: true },
  gwp: { type: Number, min: 0 },
  gwpBasis: { type: String, trim: true, maxlength: 160 }
}, { _id: false });
const schema = new mongoose.Schema({
  organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  category: { type: String, required: true, trim: true },
  subtype: { type: String, required: true, trim: true },
  label: { type: String, required: true, trim: true, maxlength: 160 },
  country: { type: String, required: true, trim: true, maxlength: 80 },
  region: { type: String, required: true, trim: true, maxlength: 120 },
  value: { type: Number, required: true, min: 0 },
  unit: { type: String, required: true, trim: true },
  factorUnit: { type: String, required: true, trim: true },
  gases: { type: [gasSchema], default: [] },
  scope: { type: String, enum: ['Scope 1', 'Scope 2', 'Scope 3'], required: true },
  method: { type: String, enum: ['location-based', 'market-based', 'direct-combustion', 'distance-based', 'other'], required: true },
  sourceOrganization: { type: String, required: true, trim: true, maxlength: 160 },
  sourceDocument: { type: String, required: true, trim: true, maxlength: 240 },
  sourceUrl: { type: String, required: true, trim: true, maxlength: 1000 },
  publicationVersion: { type: String, required: true, trim: true, maxlength: 80 },
  version: { type: String, required: true, trim: true, maxlength: 80 },
  reportingYear: { type: String, required: true, trim: true, maxlength: 32 },
  applicableFrom: { type: Date, required: true },
  applicableTo: { type: Date, required: true },
  lastUpdated: { type: Date, required: true },
  verificationStatus: { type: String, enum: ['source-documented', 'pending-review', 'verified', 'rejected'], default: 'pending-review' },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'archived', 'illustrative'], default: 'pending', index: true },
  isOfficial: { type: Boolean, default: false },
  notes: { type: String, trim: true, maxlength: 1000, default: '' }
}, { timestamps: true });
schema.index({ organization: 1, category: 1, subtype: 1, version: 1 }, { unique: true });
schema.index({ status: 1, country: 1, applicableFrom: 1, applicableTo: 1 });
export default mongoose.model('EmissionFactor', schema);
