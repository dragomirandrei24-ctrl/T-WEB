import { verifyToken } from '../utils/security.js';
import { User } from '../models/User.js';

export async function authenticate(req, res, next) {
  try {
    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    }

    if (!token) {
      return res.status(401).json({
        error: 'Authentication required',
        code: 'UNAUTHENTICATED'
      });
    }

    const decoded = verifyToken(token);
    if (!decoded || !decoded.id) {
      return res.status(401).json({
        error: 'Invalid or expired authentication token',
        code: 'INVALID_TOKEN'
      });
    }

    const user = await User.findByPk(decoded.id, {
      attributes: ['id', 'email', 'fullName', 'role']
    });

    if (!user) {
      return res.status(401).json({
        error: 'User account not found',
        code: 'USER_NOT_FOUND'
      });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}
