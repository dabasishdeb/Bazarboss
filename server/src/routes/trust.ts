import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { hashToken } from '../lib/crypto.js';
import { requireApproved, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.js';

export const trustRouter = Router();

trustRouter.post('/orders/:id/handover', requireAuth, requireRole('farmer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = z.object({ qrToken: z.string().min(16) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid QR token' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const oRes = await client.query(
      `SELECT o.id, o.farmer_id, o.status, q.id AS qr_id, q.token_hash, q.used_at
       FROM orders o
       JOIN qr_handovers q ON q.order_id = o.id
       WHERE o.id = $1 FOR UPDATE`,
      [req.params.id]
    );
    const row = oRes.rows[0];
    if (!row || row.farmer_id !== req.user!.sub) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (row.used_at || row.status === 'completed') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'QR handover already used' });
      return;
    }
    if (row.status !== 'accepted') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Order must be accepted before handover' });
      return;
    }
    if (hashToken(parsed.data.qrToken) !== row.token_hash) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Invalid QR code' });
      return;
    }

    await client.query(`UPDATE qr_handovers SET used_at = now() WHERE id = $1`, [row.qr_id]);
    const updated = await client.query(
      `UPDATE orders SET status = 'completed', completed_at = now(), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [row.id]
    );
    await client.query('COMMIT');
    res.status(200).json(updated.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

trustRouter.post('/orders/:id/rating', requireAuth, requireApproved, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      score: z.number().int().min(1).max(5),
      review: z.string().trim().max(1000).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid rating input' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const oRes = await client.query(`SELECT id, farmer_id, buyer_id, status FROM orders WHERE id = $1`, [
      req.params.id,
    ]);
    const order = oRes.rows[0];
    if (!order || (order.farmer_id !== req.user!.sub && order.buyer_id !== req.user!.sub)) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (order.status !== 'completed') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Rating allowed only after order completion' });
      return;
    }
    const rateeId = order.farmer_id === req.user!.sub ? order.buyer_id : order.farmer_id;
    const inserted = await client.query(
      `INSERT INTO ratings (order_id, rater_id, ratee_id, score, review)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [order.id, req.user!.sub, rateeId, parsed.data.score, parsed.data.review]
    );
    const avgRes = await client.query<{ avg_score: string }>(
      `SELECT avg(score)::text AS avg_score FROM ratings WHERE ratee_id = $1`,
      [rateeId]
    );
    const avg = Number(avgRes.rows[0].avg_score);
    if (avg < 3) {
      await client.query(
        `INSERT INTO activity_flags (user_id, flag_type, detail)
         VALUES ($1, 'low_rating', $2)`,
        [rateeId, `Average rating dropped to ${avg.toFixed(2)}`]
      );
    }
    await client.query('COMMIT');
    res.status(201).json(inserted.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

trustRouter.post('/reports', requireAuth, requireApproved, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      reportedUserId: z.string().uuid(),
      reason: z.string().trim().min(5).max(1000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid report input' });
    return;
  }
  const inserted = await pool.query(
    `INSERT INTO reports (reporter_id, reported_user_id, reason) VALUES ($1, $2, $3) RETURNING *`,
    [req.user!.sub, parsed.data.reportedUserId, parsed.data.reason]
  );
  res.status(201).json(inserted.rows[0]);
});

trustRouter.get('/announcements', async (_req, res) => {
  const result = await pool.query(
    `SELECT id, title, body, created_at FROM announcements ORDER BY created_at DESC LIMIT 50`
  );
  res.status(200).json(result.rows);
});

trustRouter.get('/admin/counts', requireAuth, requireRole('admin'), async (_req, res) => {
  const result = await pool.query(`
    SELECT
      (SELECT count(*)::int FROM users WHERE role = 'farmer') AS farmers,
      (SELECT count(*)::int FROM users WHERE role = 'buyer') AS buyers,
      (SELECT count(*)::int FROM nid_verifications WHERE status = 'pending') AS pending_nid,
      (SELECT count(*)::int FROM listings WHERE is_active = TRUE) AS active_listings,
      (SELECT count(*)::int FROM orders WHERE status = 'completed') AS completed_orders,
      (SELECT count(*)::int FROM reports WHERE confirmed IS NULL) AS open_reports,
      (SELECT count(*)::int FROM activity_flags WHERE resolved = FALSE) AS open_flags
  `);
  res.status(200).json(result.rows[0]);
});

trustRouter.get('/admin/flags', requireAuth, requireRole('admin'), async (_req, res) => {
  const result = await pool.query(
    `SELECT * FROM activity_flags WHERE resolved = FALSE ORDER BY created_at DESC LIMIT 100`
  );
  res.status(200).json(result.rows);
});

trustRouter.post('/admin/flags/:id/resolve', requireAuth, requireRole('admin'), async (req, res) => {
  const updated = await pool.query(
    `UPDATE activity_flags SET resolved = TRUE WHERE id = $1 AND resolved = FALSE RETURNING *`,
    [req.params.id]
  );
  if (!updated.rows[0]) {
    res.status(404).json({ error: 'Open flag not found' });
    return;
  }
  res.status(200).json(updated.rows[0]);
});

trustRouter.get('/admin/reports', requireAuth, requireRole('admin'), async (_req, res) => {
  const result = await pool.query(
    `SELECT r.*,
            u1.phone AS reporter_phone,
            u2.phone AS reported_phone,
            u2.is_suspended AS reported_is_suspended
     FROM reports r
     JOIN users u1 ON u1.id = r.reporter_id
     JOIN users u2 ON u2.id = r.reported_user_id
     WHERE r.confirmed IS NULL
     ORDER BY r.created_at ASC
     LIMIT 100`
  );
  res.status(200).json(result.rows);
});

trustRouter.post('/admin/reports/:id/review', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const parsed = z.object({ confirmed: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE reports SET confirmed = $2, reviewed_by = $3, reviewed_at = now()
       WHERE id = $1 AND confirmed IS NULL RETURNING *`,
      [req.params.id, parsed.data.confirmed, req.user!.sub]
    );
    const report = updated.rows[0];
    if (!report) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Open report not found' });
      return;
    }
    if (parsed.data.confirmed) {
      const cnt = await client.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM reports WHERE reported_user_id = $1 AND confirmed = TRUE`,
        [report.reported_user_id]
      );
      if (cnt.rows[0].total >= 3) {
        await client.query(`UPDATE users SET is_suspended = TRUE, updated_at = now() WHERE id = $1`, [
          report.reported_user_id,
        ]);
      }
    }
    await client.query('COMMIT');
    res.status(200).json(report);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

trustRouter.post('/admin/announcements', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      title: z.string().trim().min(1).max(160),
      body: z.string().trim().min(1).max(2000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid announcement' });
    return;
  }
  const inserted = await pool.query(
    `INSERT INTO announcements (created_by, title, body) VALUES ($1, $2, $3) RETURNING *`,
    [req.user!.sub, parsed.data.title, parsed.data.body]
  );
  res.status(201).json(inserted.rows[0]);
});
