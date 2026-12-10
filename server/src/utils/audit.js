import AuditLog from '../models/AuditLog.js';
export async function writeAudit(req,{action,entity,entityId='',metadata={}}){
  try{
    await AuditLog.create({organization:req.user.organization._id,actor:req.user._id,action,entity,entityId:String(entityId||''),metadata});
  }catch(error){
    console.error('Audit log write failed:',error.name||'database error');
  }
}
