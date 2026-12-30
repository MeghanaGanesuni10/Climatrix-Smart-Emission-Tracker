import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  industry: { type: String, trim: true, maxlength: 120, default: '' },
  organizationType: { type: String, enum: ['company', 'nonprofit', 'government', 'education', 'other'], default: 'other' },
  officialEmail: { type: String, lowercase: true, trim: true, maxlength: 254, default: '' },
  website: { type: String, trim: true, maxlength: 500, default: '' },
  size: { type: String, enum: ['', '1-10', '11-50', '51-200', '201-1000', '1000+'], default: '' },
  country: { type: String, trim: true, maxlength: 80, default: 'India' },
  state: { type: String, trim: true, maxlength: 100, default: '' },
  city: { type: String, trim: true, maxlength: 100, default: '' },
  address: { type: String, trim: true, maxlength: 300, default: '' },
  reportingCurrency: { type: String, uppercase: true, trim: true, minlength: 3, maxlength: 3, default: 'INR' },
  reportingPeriodStartMonth: { type: Number, min: 1, max: 12, default: 4 },
  reportingFrequency: { type: String, enum: ['monthly', 'quarterly', 'annually'], default: 'annually' },
  logoUrl: { type: String, trim: true, maxlength: 1000, default: '' },
  annualReductionTarget: { type: Number, default: 0, min: 0 }
}, { timestamps: true });
export default mongoose.model('Organization', schema);
