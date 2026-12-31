import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireApproved, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.js';

export const uniqueRouter = Router();

const unitSchema = z.enum(['kg', 'quintal', 'maund', 'dozen', 'piece']);

uniqueRouter.get('/demands', async (req, res) => {
  const crop = typeof req.query.crop === 'string' ? req.query.crop.trim() : undefined;
  const district = typeof req.query.district === 'string' ? req.query.district.trim() : undefined;
  const where = ['is_open = TRUE'];
  const params: unknown[] = [];
  if (crop) {
    params.push(crop);
    where.push(`LOWER(crop) = LOWER($${params.length})`);
  }
  if (district) {
    params.push(district);
    where.push(`LOWER(district) = LOWER($${params.length})`);
  }
  const result = await pool.query(
    `SELECT * FROM demand_posts WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 100`,
    params
  );
  res.status(200).json(result.rows);
});

uniqueRouter.post('/demands', requireAuth, requireRole('buyer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      crop: z.string().trim().min(1).max(100),
      quantity: z.number().positive(),
      unit: unitSchema,
      district: z.string().trim().min(1).max(80),
      neededBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      targetPrice: z.number().positive(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid demand input' });
    return;
  }
  const d = parsed.data;
  const inserted = await pool.query(
    `INSERT INTO demand_posts (buyer_id, crop, quantity, unit, district, needed_by, target_price)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.user!.sub, d.crop, d.quantity, d.unit, d.district, d.neededBy, d.targetPrice]
  );
  res.status(201).json(inserted.rows[0]);
});

uniqueRouter.post('/demands/:id/respond', requireAuth, requireRole('farmer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      offeredPrice: z.number().positive(),
      note: z.string().trim().max(500).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid response' });
    return;
  }
  const inserted = await pool.query(
    `INSERT INTO demand_responses (demand_id, farmer_id, offered_price, note)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (demand_id, farmer_id) DO UPDATE
     SET offered_price = EXCLUDED.offered_price, note = EXCLUDED.note
     RETURNING *`,
    [req.params.id, req.user!.sub, parsed.data.offeredPrice, parsed.data.note]
  );
  res.status(201).json(inserted.rows[0]);
});

uniqueRouter.get('/price-insight', async (req, res) => {
  const parsed = z
    .object({
      crop: z.string().trim().min(1).max(100),
      unit: unitSchema,
      district: z.string().trim().min(1).max(80),
    })
    .safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'crop, unit, and district are required' });
    return;
  }
  const { crop, unit, district } = parsed.data;
  const result = await pool.query<{
    cnt: number;
    median: string | null;
    min: string | null;
    max: string | null;
  }>(
    `SELECT
       count(*)::int AS cnt,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY o.unit_price)::text AS median,
       min(o.unit_price)::text AS min,
       max(o.unit_price)::text AS max
     FROM orders o
     JOIN listings l ON l.id = o.listing_id
     WHERE o.status = 'completed'
       AND LOWER(l.crop) = LOWER($1)
       AND o.unit = $2
       AND LOWER(l.district) = LOWER($3)
       AND o.completed_at >= now() - interval '30 days'`,
    [crop, unit, district]
  );
  const row = result.rows[0];
  if (!row || row.cnt < 5) {
    res.status(200).json({
      count: row?.cnt ?? 0,
      insufficientData: true,
      message: 'যথেষ্ট তথ্য নেই',
    });
    return;
  }
  res.status(200).json({
    count: row.cnt,
    insufficientData: false,
    median: Number(row.median),
    min: Number(row.min),
    max: Number(row.max),
  });
});
