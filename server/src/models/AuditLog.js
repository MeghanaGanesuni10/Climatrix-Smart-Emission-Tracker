import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  organization:{type:mongoose.Schema.Types.ObjectId,ref:'Organization',required:true,index:true},
  actor:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  action:{type:String,required:true,trim:true,maxlength:80},
  entity:{type:String,required:true,trim:true,maxlength:80},
  entityId:{type:String,trim:true,maxlength:80,default:''},
  metadata:{type:mongoose.Schema.Types.Mixed,default:{}}
},{timestamps:true});
schema.index({organization:1,createdAt:-1});
export default mongoose.model('AuditLog',schema);
