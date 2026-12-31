import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { encryptNid, hmacNid } from '../lib/nid.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

export const nidRouter = Router();

const submitNidSchema = z.object({
  nidNumber: z.string().regex(/^\d{10}$|^\d{13}$|^\d{17}$/, 'Invalid NID length'),
  frontImagePath: z.string().trim().min(1).max(500),
  backImagePath: z.string().trim().min(1).max(500),
});

nidRouter.post('/submit', requireAuth, async (req: AuthRequest, res) => {
  const parsed = submitNidSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid NID submission' });
    return;
  }

  const userId = req.user!.sub;
  const role = req.user!.role;
  const nidHash = hmacNid(parsed.data.nidNumber);
  const nidEnc = encryptNid(parsed.data.nidNumber);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT id, user_id, status FROM nid_verifications WHERE nid_hmac = $1 AND role = $2 FOR UPDATE`,
      [nidHash, role]
    );
    if (existing.rows[0] && existing.rows[0].user_id !== userId) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'NID already registered for this role' });
      return;
    }

    if (existing.rows[0] && existing.rows[0].status === 'approved') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'NID already approved' });
      return;
    }

    let row;
    if (existing.rows[0]) {
      const updated = await client.query(
        `UPDATE nid_verifications
         SET nid_encrypted = $2,
             front_image_path = $3,
             back_image_path = $4,
             status = 'pending',
             reject_reason = NULL,
             reviewed_by = NULL,
             reviewed_at = NULL
         WHERE id = $1
         RETURNING id, status, created_at`,
        [existing.rows[0].id, nidEnc, parsed.data.frontImagePath, parsed.data.backImagePath]
      );
      row = updated.rows[0];
    } else {
      const inserted = await client.query(
        `INSERT INTO nid_verifications (user_id, role, nid_hmac, nid_encrypted, front_image_path, back_image_path, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')
         RETURNING id, status, created_at`,
        [userId, role, nidHash, nidEnc, parsed.data.frontImagePath, parsed.data.backImagePath]
      );
      row = inserted.rows[0];
    }

    await client.query(
      `UPDATE users SET verification_status = 'pending', updated_at = now() WHERE id = $1`,
      [userId]
    );
    await client.query('COMMIT');
    res.status(201).json(row);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});
