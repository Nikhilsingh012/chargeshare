import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { config } from './config.js';

export type UserRole = 'driver' | 'host' | 'admin';
export type AuthUser = { id: string; email: string; role: UserRole };

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
export const createToken = (user: AuthUser) => jwt.sign(user, config.JWT_SECRET, { expiresIn: '7d' });
const tokenUser = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  role: z.enum(['driver', 'host', 'admin']),
});

export const readToken = (token: string) => tokenUser.parse(jwt.verify(token, config.JWT_SECRET));

export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Authentication required.' });
  try {
    res.locals.user = readToken(header.slice(7));
    return next();
  } catch {
    return res.status(401).json({ error: 'Authentication required.' });
  }
};