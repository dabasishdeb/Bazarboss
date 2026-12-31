import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

export const profileRouter = Router();

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  district: z.string().trim().min(1).max(80),
  upazila: z.string().trim().min(1).max(80),
  farmOrBusinessName: z.string().trim().max(160).default(''),
  photoPath: z.string().trim().max(500).nullable().optional(),
});

profileRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  const result = await pool.query(
    `SELECT u.id, u.phone, u.role, u.verification_status,
            p.full_name, p.photo_path, p.district, p.upazila, p.farm_or_business_name, p.updated_at
     FROM users u
     JOIN profiles p ON p.user_id = u.id
     WHERE u.id = $1`,
    [req.user!.sub]
  );
  if (!result.rows[0]) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  res.status(200).json(result.rows[0]);
});

profileRouter.put('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  const { fullName, district, upazila, farmOrBusinessName, photoPath } = parsed.data;
  const result = await pool.query(
    `UPDATE profiles
     SET full_name = $2,
         district = $3,
         upazila = $4,
         farm_or_business_name = $5,
         photo_path = COALESCE($6, photo_path),
         updated_at = now()
     WHERE user_id = $1
     RETURNING user_id, full_name, photo_path, district, upazila, farm_or_business_name, updated_at`,
    [req.user!.sub, fullName, district, upazila, farmOrBusinessName, photoPath ?? null]
  );
  res.status(200).json(result.rows[0]);
});
