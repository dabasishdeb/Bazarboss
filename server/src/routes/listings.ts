import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireApproved, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.js';

export const listingsRouter = Router();

const unitSchema = z.enum(['kg', 'quintal', 'maund', 'dozen', 'piece']);

const createListingSchema = z.object({
  crop: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(80),
  quantity: z.number().positive(),
  unit: unitSchema,
  pricePerUnit: z.number().positive(),
  district: z.string().trim().min(1).max(80),
  upazila: z.string().trim().min(1).max(80),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  harvestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isPreHarvest: z.boolean().default(false),
  photos: z.array(z.string().trim().min(1).max(500)).max(4).default([]),
});

const updateListingSchema = z.object({
  quantity: z.number().min(0).optional(),
  pricePerUnit: z.number().positive().optional(),
  harvestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  isActive: z.boolean().optional(),
  photos: z.array(z.string().trim().min(1).max(500)).max(4).optional(),
});

const feedQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  crop: z.string().trim().optional(),
  district: z.string().trim().optional(),
  upazila: z.string().trim().optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  harvestFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  harvestTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  preHarvest: z.enum(['true', 'false']).optional(),
});

listingsRouter.get('/', async (req, res) => {
  const parsed = feedQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid filter parameters' });
    return;
  }
  const { page, limit, crop, district, upazila, minPrice, maxPrice, harvestFrom, harvestTo, preHarvest } =
    parsed.data;

  const where: string[] = ['l.is_active = TRUE'];
  const params: unknown[] = [];

  if (crop) {
    params.push(crop);
    where.push(`LOWER(l.crop) = LOWER($${params.length})`);
  }
  if (district) {
    params.push(district);
    where.push(`LOWER(l.district) = LOWER($${params.length})`);
  }
  if (upazila) {
    params.push(upazila);
    where.push(`LOWER(l.upazila) = LOWER($${params.length})`);
  }
  if (minPrice !== undefined) {
    params.push(minPrice);
    where.push(`l.price_per_unit >= $${params.length}`);
  }
  if (maxPrice !== undefined) {
    params.push(maxPrice);
    where.push(`l.price_per_unit <= $${params.length}`);
  }
  if (harvestFrom) {
    params.push(harvestFrom);
    where.push(`l.harvest_date >= $${params.length}`);
  }
  if (harvestTo) {
    params.push(harvestTo);
    where.push(`l.harvest_date <= $${params.length}`);
  }
  if (preHarvest !== undefined) {
    params.push(preHarvest === 'true');
    where.push(`l.is_pre_harvest = $${params.length}`);
  }

  const offset = (page - 1) * limit;
  params.push(limit, offset);

  const sql = `
    SELECT l.*,
           p.full_name AS farmer_name,
           COALESCE(
             (SELECT json_agg(lp.storage_path ORDER BY lp.sort_order)
              FROM listing_photos lp WHERE lp.listing_id = l.id),
             '[]'::json
           ) AS photos
    FROM listings l
    LEFT JOIN profiles p ON p.user_id = l.farmer_id
    WHERE ${where.join(' AND ')}
    ORDER BY l.created_at DESC
    LIMIT $${params.length - 1} OFFSET $${params.length}
  `;
  const countSql = `SELECT count(*)::int AS total FROM listings l WHERE ${where.join(' AND ')}`;

  const [rowsRes, countRes] = await Promise.all([
    pool.query(sql, params),
    pool.query(countSql, params.slice(0, -2)),
  ]);

  res.status(200).json({
    page,
    limit,
    total: countRes.rows[0].total,
    items: rowsRes.rows,
  });
});

listingsRouter.get('/:id', async (req, res) => {
  const result = await pool.query(
    `SELECT l.*,
            p.full_name AS farmer_name,
            COALESCE(
              (SELECT json_agg(lp.storage_path ORDER BY lp.sort_order)
               FROM listing_photos lp WHERE lp.listing_id = l.id),
              '[]'::json
            ) AS photos
     FROM listings l
     LEFT JOIN profiles p ON p.user_id = l.farmer_id
     WHERE l.id = $1`,
    [req.params.id]
  );
  if (!result.rows[0]) {
    res.status(404).json({ error: 'Listing not found' });
    return;
  }
  res.status(200).json(result.rows[0]);
});

listingsRouter.post('/', requireAuth, requireRole('farmer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = createListingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid listing input' });
    return;
  }
  const d = parsed.data;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO listings
        (farmer_id, crop, category, quantity, unit, price_per_unit, district, upazila, latitude, longitude, harvest_date, is_pre_harvest)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        req.user!.sub,
        d.crop,
        d.category,
        d.quantity,
        d.unit,
        d.pricePerUnit,
        d.district,
        d.upazila,
        d.latitude ?? null,
        d.longitude ?? null,
        d.harvestDate,
        d.isPreHarvest,
      ]
    );
    const listing = inserted.rows[0];
    for (let i = 0; i < d.photos.length; i++) {
      await client.query(
        `INSERT INTO listing_photos (listing_id, storage_path, sort_order) VALUES ($1, $2, $3)`,
        [listing.id, d.photos[i], i + 1]
      );
    }
    await client.query('COMMIT');
    res.status(201).json({ ...listing, photos: d.photos });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

listingsRouter.patch('/:id', requireAuth, requireRole('farmer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = updateListingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update input' });
    return;
  }
  const d = parsed.data;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE listings
       SET quantity = COALESCE($3, quantity),
           price_per_unit = COALESCE($4, price_per_unit),
           harvest_date = COALESCE($5, harvest_date),
           is_active = COALESCE($6, is_active),
           updated_at = now()
       WHERE id = $1 AND farmer_id = $2
       RETURNING *`,
      [
        req.params.id,
        req.user!.sub,
        d.quantity ?? null,
        d.pricePerUnit ?? null,
        d.harvestDate ?? null,
        d.isActive ?? null,
      ]
    );
    if (!updated.rows[0]) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Listing not found or not owned by you' });
      return;
    }
    if (d.photos) {
      await client.query(`DELETE FROM listing_photos WHERE listing_id = $1`, [req.params.id]);
      for (let i = 0; i < d.photos.length; i++) {
        await client.query(
          `INSERT INTO listing_photos (listing_id, storage_path, sort_order) VALUES ($1, $2, $3)`,
          [req.params.id, d.photos[i], i + 1]
        );
      }
    }
    await client.query('COMMIT');
    res.status(200).json(updated.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

listingsRouter.delete('/:id', requireAuth, requireRole('farmer'), requireApproved, async (req: AuthRequest, res) => {
  const result = await pool.query(
    `DELETE FROM listings WHERE id = $1 AND farmer_id = $2 RETURNING id`,
    [req.params.id, req.user!.sub]
  );
  if (!result.rows[0]) {
    res.status(404).json({ error: 'Listing not found or not owned by you' });
    return;
  }
  res.status(200).json({ ok: true, id: result.rows[0].id });
});
