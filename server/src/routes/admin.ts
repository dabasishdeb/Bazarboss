import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { createSignedStorageUrl } from '../lib/storage.js';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/nid/queue', async (_req: AuthRequest, res) => {
  const result = await pool.query(
    `SELECT nv.id, nv.user_id, nv.role, nv.front_image_path, nv.back_image_path,
            nv.status, nv.reject_reason, nv.created_at,
            u.phone, p.full_name, p.district, p.upazila
     FROM nid_verifications nv
     JOIN users u ON u.id = nv.user_id
     LEFT JOIN profiles p ON p.user_id = nv.user_id
     WHERE nv.status = 'pending'
     ORDER BY nv.created_at ASC
     LIMIT 100`
  );
  res.status(200).json(result.rows);
});

adminRouter.get('/nid/:id/images', async (req: AuthRequest, res) => {
  const found = await pool.query(
    `SELECT id, front_image_path, back_image_path FROM nid_verifications WHERE id = $1`,
    [req.params.id]
  );
  const row = found.rows[0];
  if (!row) {
    res.status(404).json({ error: 'Verification not found' });
    return;
  }
  await pool.query(
    `INSERT INTO nid_access_logs (verification_id, accessed_by, purpose)
     VALUES ($1, $2, 'view_images')`,
    [row.id, req.user!.sub]
  );
  const [frontUrl, backUrl] = await Promise.all([
    createSignedStorageUrl('nid-images', row.front_image_path, 120),
    createSignedStorageUrl('nid-images', row.back_image_path, 120),
  ]);
  res.status(200).json({ frontUrl, backUrl, expiresInSeconds: 120 });
});

const reviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().max(500).optional(),
});

adminRouter.post('/nid/:id/review', async (req: AuthRequest, res) => {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review input' });
    return;
  }
  if (parsed.data.decision === 'rejected' && !parsed.data.reason) {
    res.status(400).json({ error: 'Rejection reason required' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE nid_verifications
       SET status = $2,
           reject_reason = $3,
           reviewed_by = $4,
           reviewed_at = now(),
           nid_encrypted = NULL
       WHERE id = $1 AND status = 'pending'
       RETURNING id, user_id, status, reject_reason, reviewed_at`,
      [req.params.id, parsed.data.decision, parsed.data.reason ?? null, req.user!.sub]
    );
    const row = updated.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Pending verification not found' });
      return;
    }

    await client.query(
      `UPDATE users SET verification_status = $2, updated_at = now() WHERE id = $1`,
      [row.user_id, parsed.data.decision]
    );
    await client.query(
      `INSERT INTO nid_access_logs (verification_id, accessed_by, purpose)
       VALUES ($1, $2, $3)`,
      [row.id, req.user!.sub, `review:${parsed.data.decision}`]
    );
    await client.query('COMMIT');
    res.status(200).json(row);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});
