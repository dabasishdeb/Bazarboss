import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/pool.js';
import { verifyAccessToken, type AccessTokenPayload, type UserRole } from '../lib/jwt.js';

export interface AuthRequest extends Request {
  user?: AccessTokenPayload;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    req.user = verifyAccessToken(header.slice(7));
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired access token' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    next();
  };
}

export async function requireApproved(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const result = await pool.query(
    `SELECT verification_status, is_suspended FROM users WHERE id = $1`,
    [req.user.sub]
  );
  const user = result.rows[0];
  if (!user || user.is_suspended) {
    res.status(403).json({ error: 'Account suspended or not found' });
    return;
  }
  if (user.verification_status !== 'approved') {
    res.status(403).json({ error: 'NID verification required' });
    return;
  }
  next();
}
