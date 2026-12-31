import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireApproved, requireAuth, type AuthRequest } from '../middleware/auth.js';

export const followsRouter = Router();

const followSchema = z.object({
  crop: z.string().trim().min(1).max(100),
  district: z.string().trim().min(1).max(80),
});

followsRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  const result = await pool.query(
    `SELECT crop, district, created_at FROM follows WHERE user_id = $1 ORDER BY created_at DESC`,
    [req.user!.sub]
  );
  res.status(200).json(result.rows);
});

followsRouter.post('/', requireAuth, requireApproved, async (req: AuthRequest, res) => {
  const parsed = followSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  await pool.query(
    `INSERT INTO follows (user_id, crop, district)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, crop, district) DO NOTHING`,
    [req.user!.sub, parsed.data.crop, parsed.data.district]
  );
  res.status(201).json({ ok: true });
});

followsRouter.delete('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = followSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  await pool.query(
    `DELETE FROM follows WHERE user_id = $1 AND crop = $2 AND district = $3`,
    [req.user!.sub, parsed.data.crop, parsed.data.district]
  );
  res.status(200).json({ ok: true });
});
