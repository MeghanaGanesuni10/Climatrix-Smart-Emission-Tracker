import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  organization:{type:mongoose.Schema.Types.ObjectId,ref:'Organization',required:true,index:true},
  uploadedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  fileName:{type:String,trim:true,maxlength:240,default:'activity.csv'},
  status:{type:String,enum:['completed','partial','failed'],required:true},
  totalRows:{type:Number,required:true,min:0},
  importedRows:{type:Number,required:true,min:0},
  duplicateRows:{type:Number,required:true,min:0},
  rejectedRows:{type:Number,required:true,min:0},
  rowErrors:{type:[{row:Number,message:String}],default:[]}
},{timestamps:true});
schema.index({organization:1,createdAt:-1});
export default mongoose.model('DataImport',schema);
