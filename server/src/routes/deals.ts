import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { hashToken } from '../lib/crypto.js';
import { requireApproved, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.js';

export const dealsRouter = Router();

dealsRouter.post('/interests', requireAuth, requireRole('buyer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = z.object({ listingId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid listingId' });
    return;
  }
  await pool.query(
    `INSERT INTO interests (listing_id, buyer_id) VALUES ($1, $2) ON CONFLICT (listing_id, buyer_id) DO NOTHING`,
    [parsed.data.listingId, req.user!.sub]
  );
  res.status(201).json({ ok: true });
});

dealsRouter.post('/chats', requireAuth, requireRole('buyer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = z.object({ listingId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid listingId' });
    return;
  }
  const listing = await pool.query(`SELECT id, farmer_id FROM listings WHERE id = $1`, [parsed.data.listingId]);
  if (!listing.rows[0]) {
    res.status(404).json({ error: 'Listing not found' });
    return;
  }
  const chat = await pool.query(
    `INSERT INTO chats (listing_id, farmer_id, buyer_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (listing_id, farmer_id, buyer_id) DO UPDATE SET listing_id = EXCLUDED.listing_id
     RETURNING *`,
    [parsed.data.listingId, listing.rows[0].farmer_id, req.user!.sub]
  );
  res.status(200).json(chat.rows[0]);
});

dealsRouter.get('/chats', requireAuth, async (req: AuthRequest, res) => {
  const result = await pool.query(
    `SELECT c.*, l.crop, l.district,
            CASE WHEN c.farmer_phone_reveal AND c.buyer_phone_reveal
                 THEN CASE WHEN c.farmer_id = $1 THEN ub.phone ELSE uf.phone END
                 ELSE NULL END AS peer_phone
     FROM chats c
     JOIN listings l ON l.id = c.listing_id
     JOIN users uf ON uf.id = c.farmer_id
     JOIN users ub ON ub.id = c.buyer_id
     WHERE c.farmer_id = $1 OR c.buyer_id = $1
     ORDER BY c.created_at DESC`,
    [req.user!.sub]
  );
  res.status(200).json(result.rows);
});

dealsRouter.get('/chats/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const chat = await pool.query(
    `SELECT id FROM chats WHERE id = $1 AND (farmer_id = $2 OR buyer_id = $2)`,
    [req.params.id, req.user!.sub]
  );
  if (!chat.rows[0]) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const msgs = await pool.query(
    `SELECT id, sender_id, body, created_at FROM messages WHERE chat_id = $1 ORDER BY created_at ASC`,
    [req.params.id]
  );
  res.status(200).json(msgs.rows);
});

dealsRouter.post('/chats/:id/messages', requireAuth, requireApproved, async (req: AuthRequest, res) => {
  const parsed = z.object({ body: z.string().trim().min(1).max(2000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid message' });
    return;
  }
  const chat = await pool.query(
    `SELECT id FROM chats WHERE id = $1 AND (farmer_id = $2 OR buyer_id = $2)`,
    [req.params.id, req.user!.sub]
  );
  if (!chat.rows[0]) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const msg = await pool.query(
    `INSERT INTO messages (chat_id, sender_id, body) VALUES ($1, $2, $3) RETURNING *`,
    [req.params.id, req.user!.sub, parsed.data.body]
  );
  res.status(201).json(msg.rows[0]);
});

dealsRouter.post('/chats/:id/phone-reveal', requireAuth, requireApproved, async (req: AuthRequest, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cRes = await client.query(`SELECT * FROM chats WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const chat = cRes.rows[0];
    if (!chat || (chat.farmer_id !== req.user!.sub && chat.buyer_id !== req.user!.sub)) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const col = chat.farmer_id === req.user!.sub ? 'farmer_phone_reveal' : 'buyer_phone_reveal';
    const updated = await client.query(
      `UPDATE chats SET ${col} = TRUE WHERE id = $1 RETURNING farmer_id, buyer_id, farmer_phone_reveal, buyer_phone_reveal`,
      [req.params.id]
    );
    const u = updated.rows[0];
    let peerPhone: string | null = null;
    if (u.farmer_phone_reveal && u.buyer_phone_reveal) {
      const peerId = u.farmer_id === req.user!.sub ? u.buyer_id : u.farmer_id;
      const peer = await client.query(`SELECT phone FROM users WHERE id = $1`, [peerId]);
      peerPhone = peer.rows[0]?.phone ?? null;
    }
    await client.query('COMMIT');
    res.status(200).json({ bothAgreed: u.farmer_phone_reveal && u.buyer_phone_reveal, peerPhone });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

dealsRouter.post('/orders', requireAuth, requireRole('buyer'), requireApproved, async (req: AuthRequest, res) => {
  const parsed = z
    .object({
      listingId: z.string().uuid(),
      quantity: z.number().positive(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid order input' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lRes = await client.query(
      `SELECT id, farmer_id, quantity, unit, price_per_unit, is_pre_harvest, is_active
       FROM listings WHERE id = $1 FOR UPDATE`,
      [parsed.data.listingId]
    );
    const listing = lRes.rows[0];
    if (!listing || !listing.is_active) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Active listing not found' });
      return;
    }
    if (Number(listing.quantity) < parsed.data.quantity) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Insufficient stock' });
      return;
    }

    const totalPrice = Number(listing.price_per_unit) * parsed.data.quantity;
    await client.query(`UPDATE listings SET quantity = quantity - $2, updated_at = now() WHERE id = $1`, [
      listing.id,
      parsed.data.quantity,
    ]);
    const orderRes = await client.query(
      `INSERT INTO orders (listing_id, farmer_id, buyer_id, quantity, unit, unit_price, total_price, is_pre_booking)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        listing.id,
        listing.farmer_id,
        req.user!.sub,
        parsed.data.quantity,
        listing.unit,
        listing.price_per_unit,
        totalPrice,
        listing.is_pre_harvest,
      ]
    );
    const order = orderRes.rows[0];

    // Generate one-time QR handover token for buyer to display
    const qrToken = crypto.randomBytes(24).toString('hex');
    await client.query(`INSERT INTO qr_handovers (order_id, token_hash) VALUES ($1, $2)`, [
      order.id,
      hashToken(qrToken),
    ]);

    await client.query('COMMIT');
    res.status(201).json({ ...order, qrToken });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
});

dealsRouter.get('/orders', requireAuth, async (req: AuthRequest, res) => {
  const result = await pool.query(
    `SELECT o.*, l.crop, l.district, l.upazila
     FROM orders o
     JOIN listings l ON l.id = o.listing_id
     WHERE o.buyer_id = $1 OR o.farmer_id = $1
     ORDER BY o.created_at DESC`,
    [req.user!.sub]
  );
  res.status(200).json(result.rows);
});

dealsRouter.post('/orders/:id/status', requireAuth, requireApproved, async (req: AuthRequest, res) => {
  const parsed = z.object({ status: z.enum(['accepted', 'declined', 'cancelled']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  const nextStatus = parsed.data.status;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const oRes = await client.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const order = oRes.rows[0];
    if (!order || (order.farmer_id !== req.user!.sub && order.buyer_id !== req.user!.sub)) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if ((nextStatus === 'accepted' || nextStatus === 'declined') && order.farmer_id !== req.user!.sub) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Only farmer can accept or decline' });
      return;
    }
    if (order.status !== 'placed' && !(nextStatus === 'cancelled' && order.status === 'accepted')) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Invalid state transition' });
      return;
    }

    if (nextStatus === 'declined' || nextStatus === 'cancelled') {
      await client.query(`UPDATE listings SET quantity = quantity + $2, updated_at = now() WHERE id = $1`, [
        order.listing_id,
        order.quantity,
      ]);
    }

    const updated = await client.query(
      `UPDATE orders SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [order.id, nextStatus]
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

dealsRouter.post('/fcm-token', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z.object({ token: z.string().trim().min(10).max(500) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid token' });
    return;
  }
  await pool.query(
    `INSERT INTO fcm_tokens (user_id, token, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, updated_at = now()`,
    [req.user!.sub, parsed.data.token]
  );
  res.status(200).json({ ok: true });
});
