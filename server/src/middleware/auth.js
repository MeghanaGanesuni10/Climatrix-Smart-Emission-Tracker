import jwt from 'jsonwebtoken';
import User from '../models/User.js';
export async function auth(req, res, next) {
  const token = req.cookies?.ct_session || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Please sign in.' });
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET); }
  catch { return res.status(401).json({ error: 'Session expired. Please sign in again.' }); }
  try {
    const user = await User.findById(payload.sub).populate('organization');
    if (!user || user.disabledAt) return res.status(401).json({ error: 'This account is unavailable. Please contact an administrator.' });
    req.user = user;
    next();
  } catch (error) { next(error); }
}
export function requireRoles(...roles) {
  return (req, res, next) => {
    const role = req.user?.role === 'member' ? 'analyst' : req.user?.role;
    if (!req.user || !roles.includes(role)) return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    next();
  };
}
